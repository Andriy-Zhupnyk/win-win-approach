// Maps pasted Microsoft Word (or other rich) HTML onto the restricted
// vocabulary of spec 0017. Word's clipboard HTML carries arbitrary fonts,
// absolute sizes and colors, `mso-*` styles and Word classes; none of that may
// survive. This module turns the meaningful parts (headings, emphasis, lists,
// colors, sizes, indent, alignment) into the fixed class names of
// lib/rich-text-constants.ts and drops everything else. It only uses DOM APIs,
// so it runs in the browser (editor paste handler) and in jsdom (tests). It is
// a convenience for the admin; the server-side sanitizer (lib/rich-text.ts)
// remains the authority on what is stored and rendered.
import { isAllowedImageSrc } from "@/lib/image-url";
import {
  RT_COLORS,
  RT_IMAGE_SIZES,
  rtImageClass,
  RT_MAX_INDENT,
  rtAlignClass,
  rtColorClass,
  rtIndentClass,
  rtSizeClass,
  type RtAlign,
  type RtColor,
  type RtSize,
} from "@/lib/rich-text-constants";

type Rgb = { r: number; g: number; b: number };

const NAMED_COLORS: Record<string, string> = {
  red: "#ff0000",
  orange: "#ffa500",
  yellow: "#ffff00",
  green: "#008000",
  lime: "#00ff00",
  teal: "#008080",
  aqua: "#00ffff",
  cyan: "#00ffff",
  blue: "#0000ff",
  navy: "#000080",
  purple: "#800080",
  fuchsia: "#ff00ff",
  magenta: "#ff00ff",
  maroon: "#800000",
  olive: "#808000",
  gray: "#808080",
  grey: "#808080",
  silver: "#c0c0c0",
  black: "#000000",
  white: "#ffffff",
};

function parseColor(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  const hex = (NAMED_COLORS[v] ?? v).match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const digits =
      hex[1].length === 3
        ? hex[1]
            .split("")
            .map((c) => c + c)
            .join("")
        : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
    };
  }
  const fn = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);
  if (fn) {
    return { r: Number(fn[1]), g: Number(fn[2]), b: Number(fn[3]) };
  }
  return null;
}

function toHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

// Reference hues of the chromatic palette entries (gray is chosen by low
// saturation, not by hue).
const PALETTE_HUES: Record<Exclude<RtColor, "gray">, number> = {
  red: 0,
  orange: 30,
  green: 130,
  teal: 175,
  blue: 220,
  purple: 280,
};

/**
 * Maps a CSS color to the nearest palette color, or `null` for "default":
 * near-black, near-white, "automatic" / `windowtext` and anything unparsable.
 * Unsaturated mid tones map to gray; yellow maps to orange (nearest hue).
 */
export function mapColor(value: string | null | undefined): RtColor | null {
  if (!value) return null;
  const rgb = parseColor(value);
  if (!rgb) return null;
  const { h, s, l } = toHsl(rgb);
  if (l < 0.22 || l > 0.9) return null;
  if (s < 0.15) return "gray";
  let best: RtColor = "red";
  let bestDistance = Infinity;
  for (const color of RT_COLORS) {
    if (color === "gray") continue;
    const diff = Math.abs(h - PALETTE_HUES[color]);
    const distance = Math.min(diff, 360 - diff);
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

/** Converts a CSS length to points (em/rem/% are relative to 12 pt). */
function toPoints(value: string): number | null {
  const m = value
    .trim()
    .toLowerCase()
    .match(/^(\d*\.?\d+)(pt|px|in|cm|em|rem|%)$/);
  if (!m) return null;
  const n = Number(m[1]);
  switch (m[2]) {
    case "pt":
      return n;
    case "px":
      return n * 0.75;
    case "in":
      return n * 72;
    case "cm":
      return n * 28.35;
    case "%":
      return (n / 100) * 12;
    default:
      return n * 12;
  }
}

// Reference sizes (pt) of the scale; "normal" (null) is the absence of a
// size class. Word's default body size (11 pt) lands on normal.
const SIZE_STEPS: { size: RtSize | null; pt: number }[] = [
  { size: "sm", pt: 9 },
  { size: null, pt: 12 },
  { size: "lg", pt: 16 },
  { size: "xl", pt: 22 },
];

/** Maps a CSS font-size to the nearest size step; `null` means normal. */
export function mapSize(value: string | null | undefined): RtSize | null {
  if (!value) return null;
  const pt = toPoints(value);
  if (pt === null) return null;
  let best = SIZE_STEPS[1];
  for (const step of SIZE_STEPS) {
    if (Math.abs(step.pt - pt) < Math.abs(best.pt - pt)) best = step;
  }
  return best.size;
}

/** Maps a CSS margin-left / padding-left to an indent level 0..3 (36 pt each). */
export function mapIndent(value: string | null | undefined): number {
  const pt = value ? toPoints(value) : null;
  if (pt === null || pt <= 0) return 0;
  return Math.min(RT_MAX_INDENT, Math.round(pt / 36));
}

/** Maps a CSS text-align to one of the non-default alignments. */
export function mapAlign(value: string | null | undefined): RtAlign | null {
  const v = value?.trim().toLowerCase();
  return v === "center" || v === "right" || v === "justify" ? v : null;
}

function parseStyle(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  for (const declaration of (el.getAttribute("style") ?? "").split(";")) {
    const index = declaration.indexOf(":");
    if (index < 0) continue;
    const name = declaration.slice(0, index).trim().toLowerCase();
    const value = declaration
      .slice(index + 1)
      .replace(/!important/i, "")
      .trim();
    if (name) out[name] = value;
  }
  return out;
}

const DROP_WITH_CONTENT = new Set([
  "SCRIPT",
  "STYLE",
  "HEAD",
  "TITLE",
  "META",
  "LINK",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "NOSCRIPT",
  "TEMPLATE",
]);

type Ctx = { doc: Document; inLink: boolean; inHeading: boolean };

function wrap(doc: Document, tag: string, children: Node[]): HTMLElement {
  const el = doc.createElement(tag);
  for (const child of children) el.appendChild(child);
  return el;
}

function withClass(el: HTMLElement, className: string): HTMLElement {
  el.className = className;
  return el;
}

/** Wraps `children` in the emphasis/color/size elements implied by `style`. */
function applyInline(
  ctx: Ctx,
  style: Record<string, string>,
  children: Node[],
): Node[] {
  let nodes = children;
  const weight = style["font-weight"];
  if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) {
    nodes = [wrap(ctx.doc, "strong", nodes)];
  }
  if (style["font-style"] === "italic") {
    nodes = [wrap(ctx.doc, "em", nodes)];
  }
  const decoration = style["text-decoration"] ?? style["text-decoration-line"];
  if (decoration?.includes("underline") && !ctx.inLink) {
    nodes = [wrap(ctx.doc, "u", nodes)];
  }
  // Headings and links keep their own look: no size or color inside them.
  if (!ctx.inHeading && !ctx.inLink) {
    const size = mapSize(style["font-size"]);
    if (size) {
      nodes = [withClass(wrap(ctx.doc, "span", nodes), rtSizeClass(size))];
    }
    const color = mapColor(style["color"]);
    if (color) {
      nodes = [withClass(wrap(ctx.doc, "span", nodes), rtColorClass(color))];
    }
  }
  return nodes;
}

function convertChildren(node: Node, ctx: Ctx): Node[] {
  return Array.from(node.childNodes).flatMap((child) =>
    convertNode(child, ctx),
  );
}

function convertNode(node: Node, ctx: Ctx): Node[] {
  if (node.nodeType === 3) {
    return [ctx.doc.createTextNode(node.textContent ?? "")];
  }
  if (node.nodeType !== 1) return [];
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (DROP_WITH_CONTENT.has(tag)) return [];
  const style = parseStyle(el);

  switch (tag) {
    case "BR":
      return [ctx.doc.createElement("br")];
    case "IMG": {
      // Spec 0018: only images already on this project's image host survive
      // (moving an image by cut/paste); Word's data:/blob:/file: images are
      // dropped, the editor tells the user to use the Insert image button.
      const src = el.getAttribute("src");
      if (!isAllowedImageSrc(src)) return [];
      const img = ctx.doc.createElement("img");
      img.setAttribute("src", src!);
      img.setAttribute("alt", el.getAttribute("alt") ?? "");
      const size = RT_IMAGE_SIZES.find((value) =>
        el.classList.contains(rtImageClass(value)),
      );
      if (size) img.className = rtImageClass(size);
      return [img];
    }
    case "A": {
      const href = el.getAttribute("href");
      const children = convertChildren(el, { ...ctx, inLink: true });
      if (!href || !/^(https?:|mailto:)/i.test(href.trim())) return children;
      const a = wrap(ctx.doc, "a", children);
      a.setAttribute("href", href);
      return [a];
    }
    case "B":
    case "STRONG":
      // Google Docs wraps whole pastes in `<b style="font-weight:normal">`.
      return style["font-weight"] === "normal"
        ? convertChildren(el, ctx)
        : [wrap(ctx.doc, "strong", convertChildren(el, ctx))];
    case "I":
    case "EM":
      return [wrap(ctx.doc, "em", convertChildren(el, ctx))];
    case "U":
      return ctx.inLink
        ? convertChildren(el, ctx)
        : [wrap(ctx.doc, "u", convertChildren(el, ctx))];
    case "FONT":
      return applyInline(
        ctx,
        { color: el.getAttribute("color") ?? "" },
        convertChildren(el, ctx),
      );
    case "SPAN":
      return applyInline(ctx, style, convertChildren(el, ctx));
    case "UL":
    case "OL":
    case "LI":
    case "BLOCKQUOTE":
      return [wrap(ctx.doc, tag.toLowerCase(), convertChildren(el, ctx))];
    case "H1":
    case "H2":
    case "H3":
    case "H4":
    case "H5":
    case "H6":
      return [
        convertBlock(el, Number(tag[1]) <= 2 ? "h2" : "h3", style, {
          ...ctx,
          inHeading: true,
        }),
      ];
    case "P":
    case "DIV":
      return [convertBlock(el, "p", style, ctx)];
    case "TD":
    case "TH":
      // Tables are flattened: a cell holding paragraphs contributes them as
      // they are, a bare cell becomes one paragraph.
      return el.querySelector("p, div")
        ? convertChildren(el, ctx)
        : [convertBlock(el, "p", style, ctx)];
    default:
      // Unknown or structural tags (table, tr, o:p, ...): keep their content.
      return convertChildren(el, ctx);
  }
}

function convertBlock(
  el: Element,
  outTag: "p" | "h2" | "h3",
  style: Record<string, string>,
  ctx: Ctx,
): HTMLElement {
  const out = wrap(
    ctx.doc,
    outTag,
    applyInline(ctx, {}, convertChildren(el, ctx)),
  );
  const classes: string[] = [];
  const align = mapAlign(style["text-align"]);
  if (align) classes.push(rtAlignClass(align));
  const indent = mapIndent(style["margin-left"] ?? style["padding-left"]);
  if (indent > 0) classes.push(rtIndentClass(indent));
  if (classes.length > 0) out.className = classes.join(" ");
  return out;
}

/** The visible bullet/number of a Word fake-list paragraph, else `null`. */
function wordListMarker(el: Element): string | null {
  const list = parseStyle(el)["mso-list"];
  if (!list || /^none$/i.test(list)) return null;
  const first = el.firstElementChild;
  return (first?.textContent ?? "").trim().split(/\s/)[0] ?? "";
}

/**
 * Word renders lists as plain paragraphs with an `mso-list` style and a
 * visible marker span. Group consecutive ones into real `ul` / `ol` lists
 * before the styles are dropped.
 */
function groupWordLists(doc: Document) {
  let list: HTMLElement | null = null;
  for (const el of Array.from(doc.body.children)) {
    const marker = el.tagName === "P" ? wordListMarker(el) : null;
    if (marker === null) {
      list = null;
      continue;
    }
    const tag = /^[0-9a-zA-Z]+[.)]$/.test(marker) ? "ol" : "ul";
    if (!list || list.tagName.toLowerCase() !== tag) {
      list = doc.createElement(tag);
      doc.body.insertBefore(list, el);
    }
    el.firstElementChild?.remove();
    const li = doc.createElement("li");
    li.innerHTML = el.innerHTML;
    list.appendChild(li);
    el.remove();
  }
}

/**
 * Converts pasted HTML (typically from Word) into HTML that uses only the
 * allowlisted tags and the fixed rt-* class names. No `style` attribute, font,
 * `mso-*` markup or Word class survives.
 */
export function convertPastedHtml(html: string): string {
  const source = new DOMParser().parseFromString(html, "text/html");
  groupWordLists(source);
  const out = new DOMParser().parseFromString("<body></body>", "text/html");
  const ctx: Ctx = { doc: out, inLink: false, inHeading: false };
  for (const node of convertChildren(source.body, ctx)) {
    out.body.appendChild(node);
  }
  return out.body.innerHTML;
}
