// Converts an uploaded Word (.docx) file into sanitized Information HTML
// (spec 0019). mammoth's output is never trusted: it always ends up in the
// shared sanitizer (lib/rich-text.ts), and images go through the 0018 storage
// module, never as data: URLs.
//
// GO/NO-GO SPIKE VERDICT (spec 0019, scope 1): GO. mammoth 1.13.0 (BSD-2-Clause)
// on two generated documents (one clean, one deliberately messy: fake title,
// split runs, colors/sizes/fonts, nested lists, text box, footnote, hostile
// link, inline images) produced, after the style map below, the pre-pass and
// the shared sanitizer, only allowlisted tags and classes, with headings,
// paragraphs, bold/italic/underline, nested lists, links and inline images in
// order, and no style/mso-*/class noise. The residual problems (empty
// paragraphs, footnote artifacts, anchors without href) are fixed by the small
// documented steps in `cleanBeforeSanitize` / `cleanAfterSanitize`. Not
// verified against a real Word file; the Ukrainian style names below are
// untested against real Word files.
import { inflateRawSync } from "node:zlib";
import mammoth from "mammoth";
import { BODY_MAX_LENGTH } from "@/lib/information-limits";
import { DOCX_MAX_BYTES } from "@/lib/docx-limits";
import { IMAGE_MAX_BYTES, IMAGES_PER_BODY_MAX } from "@/lib/image-limits";
import { storeImage } from "@/lib/image-storage";
import { sniffImageType, type ImageType } from "@/lib/image-type";
import { sanitizeRichText } from "@/lib/rich-text";
import {
  RT_ALIGNMENTS,
  rtAlignClass,
  type RtAlign,
} from "@/lib/rich-text-constants";

export type DocxImportErrorCode =
  | "missing"
  | "tooLarge"
  | "notDocx"
  | "tooManyImages"
  | "imageTooLarge"
  | "imageType"
  | "uploadFailed"
  | "bodyTooLong"
  | "empty"
  | "failed";

export class DocxImportError extends Error {
  constructor(readonly code: DocxImportErrorCode) {
    super(code);
    this.name = "DocxImportError";
  }
}

export type DocxImportResult = { html: string; warnings: number };

// Structure only: headings become the editor's H2/H3, the rest is the default
// mammoth map (paragraphs, bold, italic, lists, links, images). `u => u` keeps
// underline, which the default map drops. Word's Title/Heading 1 -> H2,
// Heading 2-4 -> H3 (H1 is reserved for the page title). `:fresh` stops
// consecutive headings from being merged into one element.
//
// Paragraph alignment (spec 0021): mammoth reads `<w:jc>` onto the paragraph
// (`alignment`) but never writes it out, and its style map cannot match on it.
// So `alignParagraphs` (a transformDocument hook) appends a marker such as
// "::justify" to the paragraph's style name, and every rule below that maps a
// style we know also exists in a variant for the marked name, adding the
// alignment class. Lists are not touched (their rules match on numbering).
// Alignment on a paragraph with a style that is not listed here (e.g. Heading
// 5) is not carried over. Alignment inherited from a style definition is only
// carried over when mammoth reports it on the paragraph, which it does not.
type StyleRule = { name: string; element: string; suffix?: string };

const STYLE_RULES: StyleRule[] = [
  { name: "Title", element: "h2" },
  { name: "Heading 1", element: "h2" },
  { name: "Heading 2", element: "h3" },
  { name: "Heading 3", element: "h3" },
  { name: "Heading 4", element: "h3" },
  // Ukrainian Word style names: UNTESTED against real Word files.
  { name: "Назва", element: "h2" },
  { name: "Заголовок 1", element: "h2" },
  { name: "Заголовок 2", element: "h3" },
  { name: "Заголовок 3", element: "h3" },
  { name: "Заголовок 4", element: "h3" },
  // Custom bold style "Question" (same name in the English and Ukrainian real
  // Word files): bold comes from the style definition, not from run formatting.
  { name: "Question", element: "p", suffix: " > strong" },
];

/** Word `<w:jc>` value -> the existing editor alignment (left = no class). */
const WORD_ALIGNMENT: Record<string, RtAlign> = {
  both: "justify",
  distribute: "justify",
  center: "center",
  right: "right",
  end: "right",
};

const ALIGN_MARK = "::";
const RT_ALIGN_NON_DEFAULT = RT_ALIGNMENTS.filter((a) => a !== "left");

const markedName = (name: string, align: RtAlign) =>
  `${name}${ALIGN_MARK}${align}`;

// The unnamed entry covers plain paragraphs (no style, or "Normal").
const alignedRules = [{ name: "", element: "p" }, ...STYLE_RULES].flatMap(
  (rule: StyleRule) =>
    RT_ALIGN_NON_DEFAULT.map(
      (align) =>
        `p[style-name='${markedName(rule.name, align)}'] => ` +
        `${rule.element}.${rtAlignClass(align)}:fresh${rule.suffix ?? ""}`,
    ),
);

const KNOWN_STYLE_NAMES = new Set(
  ["", "Normal", ...STYLE_RULES.map((rule) => rule.name)].map((name) =>
    name.toLowerCase(),
  ),
);

// mammoth's document elements are untyped (`any` in its typings; its
// `transforms` helpers are not typed either), so the shape used here is local.
type DocxElement = {
  type?: string;
  children?: DocxElement[];
  styleName?: string;
  alignment?: string;
  numbering?: unknown;
};

function markAlignedParagraph(paragraph: DocxElement): DocxElement {
  const align = WORD_ALIGNMENT[paragraph.alignment ?? ""];
  if (!align || paragraph.numbering) return paragraph;
  const name = paragraph.styleName ?? "";
  if (!KNOWN_STYLE_NAMES.has(name.toLowerCase())) return paragraph;
  // "Normal" has its own default rule; its aligned variant is the unnamed one.
  const base = name.toLowerCase() === "normal" ? "" : name;
  return { ...paragraph, styleName: markedName(base, align) };
}

// The transformDocument hook: walks the whole document (tables, text boxes
// and all) and marks every aligned paragraph.
function alignParagraphs(element: DocxElement): DocxElement {
  const children = element.children?.map(alignParagraphs);
  const next = children ? { ...element, children } : element;
  return next.type === "paragraph" ? markAlignedParagraph(next) : next;
}

export const DOCX_STYLE_MAP = [
  ...STYLE_RULES.map(
    (rule) =>
      `p[style-name='${rule.name}'] => ${rule.element}:fresh${rule.suffix ?? ""}`,
  ),
  ...alignedRules,
  "u => u",
];

// --- ZIP inspection -------------------------------------------------------
// A .docx is a ZIP. Before handing it to mammoth (and its unzipper) we check
// the contents ourselves: ZIP magic, the required parts, and a bound on the
// decompressed size (zip bombs). Each entry is really inflated here with
// `maxOutputLength` set to its declared size, so a header that understates the
// size cannot make the later extraction allocate more.

const MAX_ENTRIES = 1000;
const MAX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
const REQUIRED_PARTS = ["[Content_Types].xml", "word/document.xml"];

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

type ZipEntry = {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
};

function readCentralDirectory(buf: Buffer): ZipEntry[] | null {
  // End of central directory record: the last 22 bytes plus an optional comment.
  let eocd = -1;
  const lowest = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= lowest; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  const directoryOffset = buf.readUInt32LE(eocd + 16);
  // ZIP64 markers: far beyond a 4 MB document.
  if (count === 0xffff || directoryOffset === 0xffffffff) return null;
  if (count === 0 || count > MAX_ENTRIES) return null;

  const entries: ZipEntry[] = [];
  let pos = directoryOffset;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== CENTRAL_SIGNATURE) {
      return null;
    }
    const flags = buf.readUInt16LE(pos + 8);
    const nameLength = buf.readUInt16LE(pos + 28);
    const extraLength = buf.readUInt16LE(pos + 30);
    const commentLength = buf.readUInt16LE(pos + 32);
    const end = pos + 46 + nameLength;
    if (end > buf.length || (flags & 1) !== 0) return null; // truncated / encrypted
    const entry: ZipEntry = {
      name: buf.toString("utf8", pos + 46, end),
      method: buf.readUInt16LE(pos + 10),
      compressedSize: buf.readUInt32LE(pos + 20),
      size: buf.readUInt32LE(pos + 24),
      localOffset: buf.readUInt32LE(pos + 42),
    };
    if (entry.compressedSize === 0xffffffff || entry.size === 0xffffffff) {
      return null;
    }
    entries.push(entry);
    pos = end + extraLength + commentLength;
  }
  return entries;
}

function entryIsSound(buf: Buffer, entry: ZipEntry): boolean {
  if (entry.size === 0) return true;
  const header = entry.localOffset;
  if (
    header + 30 > buf.length ||
    buf.readUInt32LE(header) !== LOCAL_SIGNATURE
  ) {
    return false;
  }
  const start =
    header + 30 + buf.readUInt16LE(header + 26) + buf.readUInt16LE(header + 28);
  const end = start + entry.compressedSize;
  if (end > buf.length) return false;
  const data = buf.subarray(start, end);
  if (entry.method === 0) return data.length === entry.size;
  if (entry.method !== 8) return false;
  try {
    return (
      inflateRawSync(data, { maxOutputLength: entry.size }).length ===
      entry.size
    );
  } catch {
    // Corrupt data, or more output than the header declares.
    return false;
  }
}

/** True for a real .docx: ZIP by content, required parts, bounded size. */
export function isSafeDocx(bytes: Buffer): boolean {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== LOCAL_SIGNATURE) {
    return false;
  }
  const entries = readCentralDirectory(bytes);
  if (!entries) return false;
  const names = new Set(entries.map((e) => e.name));
  if (!REQUIRED_PARTS.every((part) => names.has(part))) return false;
  let total = 0;
  for (const entry of entries) {
    total += entry.size;
    if (total > MAX_UNCOMPRESSED_BYTES) return false;
  }
  return entries.every((entry) => entryIsSound(bytes, entry));
}

// --- Conversion -----------------------------------------------------------

type CollectedImage = { bytes: Buffer; type: ImageType };

const PLACEHOLDER = /src="docx-image-(\d+)"/g;

/** Removes mammoth artifacts that would otherwise remain as visible noise. */
function cleanBeforeSanitize(html: string): string {
  return (
    html
      // Footnote reference links "[1]" and the trailing footnote list: footnotes
      // are a non-goal and would otherwise show up as a stray numbered list.
      .replace(
        /<sup><a href="#footnote-\d+" id="footnote-ref-\d+">\[\d+\]<\/a><\/sup>/g,
        "",
      )
      .replace(/<ol><li id="footnote-\d+">[\s\S]*?<\/li><\/ol>/g, "")
      // Whitespace-only paragraphs (Word uses them as spacing).
      .replace(/<p(?: class="[^"]*")?>(\s|&nbsp;| )*<\/p>/g, "")
  );
}

/** The sanitizer drops unsafe hrefs but leaves the bare <a>; unwrap those. */
function cleanAfterSanitize(html: string): string {
  return html.replace(/<a rel="noopener noreferrer">([\s\S]*?)<\/a>/g, "$1");
}

const escapeAttribute = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/**
 * Converts a .docx to sanitized editor HTML. All image limits are checked
 * before anything is uploaded. If storage fails midway, the images already
 * stored stay in storage as unreferenced orphans (same as an image inserted
 * into a body that is never saved).
 */
export async function importDocx(bytes: Buffer): Promise<DocxImportResult> {
  if (bytes.length === 0) throw new DocxImportError("missing");
  if (bytes.length > DOCX_MAX_BYTES) throw new DocxImportError("tooLarge");
  if (!isSafeDocx(bytes)) throw new DocxImportError("notDocx");

  const images: CollectedImage[] = [];
  const failures: DocxImportError[] = [];

  let result: Awaited<ReturnType<typeof mammoth.convertToHtml>>;
  try {
    result = await mammoth.convertToHtml(
      { buffer: bytes },
      {
        styleMap: DOCX_STYLE_MAP,
        transformDocument: alignParagraphs,
        includeDefaultStyleMap: true,
        convertImage: mammoth.images.imgElement(async (image) => {
          // Failures are recorded rather than thrown: mammoth may swallow a
          // rejected callback into a message. The placeholder is never kept.
          if (failures.length > 0) return { src: "" };
          if (images.length >= IMAGES_PER_BODY_MAX) {
            failures.push(new DocxImportError("tooManyImages"));
            return { src: "" };
          }
          const data = await image.readAsBuffer();
          if (data.length > IMAGE_MAX_BYTES) {
            failures.push(new DocxImportError("imageTooLarge"));
            return { src: "" };
          }
          const type = sniffImageType(data);
          if (!type) {
            failures.push(new DocxImportError("imageType"));
            return { src: "" };
          }
          images.push({ bytes: data, type });
          return { src: `docx-image-${images.length - 1}` };
        }),
      },
    );
  } catch (error) {
    console.error("Word conversion failed", error);
    throw new DocxImportError("failed");
  }
  if (failures.length > 0) throw failures[0];

  // Only now, with every limit satisfied, upload the images.
  const urls: string[] = [];
  try {
    for (const image of images) {
      urls.push(await storeImage(image.bytes, image.type));
    }
  } catch (error) {
    console.error("Word import image upload failed", error);
    throw new DocxImportError("uploadFailed");
  }

  const withImages = cleanBeforeSanitize(result.value).replace(
    PLACEHOLDER,
    (_match, index: string) =>
      `src="${escapeAttribute(urls[Number(index)] ?? "")}"`,
  );
  const html = cleanAfterSanitize(sanitizeRichText(withImages));
  if (html.length > BODY_MAX_LENGTH) throw new DocxImportError("bodyTooLong");
  if (html.trim() === "") throw new DocxImportError("empty");
  return { html, warnings: result.messages.length };
}
