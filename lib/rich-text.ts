// The one HTML sanitizer for Information bodies (spec 0017). It runs when a
// version is saved and again when it is rendered, so a row written by any
// other path can never inject markup. Allowlist only: anything not named here
// is removed.
import sanitizeHtml from "sanitize-html";
import { IMAGE_ALT_MAX_LENGTH } from "@/lib/image-limits";
import { isAllowedImageSrc } from "@/lib/image-url";
import {
  RT_ALIGN_CLASSES,
  RT_COLOR_CLASSES,
  RT_IMAGE_CLASSES,
  RT_INDENT_CLASSES,
  RT_SIZE_CLASSES,
} from "@/lib/rich-text-constants";

const BLOCK_CLASSES = [...RT_ALIGN_CLASSES, ...RT_INDENT_CLASSES];

// `span` is not in the spec's tag list but is the only carrier for the color
// and size classes; it is only meaningful with one of those classes.
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "h2",
    "h3",
    "strong",
    "em",
    "u",
    "ul",
    "ol",
    "li",
    "blockquote",
    "a",
    "br",
    "span",
    "img",
  ],
  allowedAttributes: {
    img: ["src", "alt", "class", "loading", "decoding"],
    a: ["href", "rel"],
    p: ["class"],
    h2: ["class"],
    h3: ["class"],
    span: ["class"],
  },
  allowedClasses: {
    p: BLOCK_CLASSES,
    h2: BLOCK_CLASSES,
    h3: BLOCK_CLASSES,
    span: [...RT_COLOR_CLASSES, ...RT_SIZE_CLASSES],
    img: RT_IMAGE_CLASSES,
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {},
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  // Spec 0018: an image is kept only when its source is on this project's
  // image host (data:, blob:, javascript: and external sources have already
  // lost their src to the scheme filter or fail the host check below).
  exclusiveFilter: (frame) =>
    frame.tag === "img" && !isAllowedImageSrc(frame.attribs.src),
  transformTags: {
    img: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        alt: (attribs.alt ?? "").slice(0, IMAGE_ALT_MAX_LENGTH),
        loading: "lazy",
        decoding: "async",
      },
    }),
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, rel: "noopener noreferrer" },
    }),
  },
};

/** Returns `html` reduced to the allowlisted tags, attributes and classes. */
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, OPTIONS);
}

/** Number of images in already sanitized HTML. */
export function countImages(sanitizedHtml: string): number {
  return (sanitizedHtml.match(/<img[ >/]/g) ?? []).length;
}

/** True when `html` has no visible text once sanitized (e.g. `<p></p>`). */
export function isRichTextEmpty(html: string): boolean {
  const text = sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} });
  return text.replace(/&nbsp;| /g, " ").trim() === "";
}

/**
 * Spec 0022: shows a PLAIN body (text paragraphs split on blank lines, as the
 * public page renders it) to the rich-text editor as simple HTML paragraphs.
 * Everything is escaped; saving then stores it as HTML.
 */
export function plainTextToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p>${paragraph
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}
