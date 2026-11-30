// The one HTML sanitizer for Information bodies (spec 0017). It runs when a
// version is saved and again when it is rendered, so a row written by any
// other path can never inject markup. Allowlist only: anything not named here
// is removed.
import sanitizeHtml from "sanitize-html";
import {
  RT_ALIGN_CLASSES,
  RT_COLOR_CLASSES,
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
  ],
  allowedAttributes: {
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
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {},
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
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

/** True when `html` has no visible text once sanitized (e.g. `<p></p>`). */
export function isRichTextEmpty(html: string): boolean {
  const text = sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} });
  return text.replace(/&nbsp;| /g, " ").trim() === "";
}
