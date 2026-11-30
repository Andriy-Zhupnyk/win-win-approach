// Tiptap extensions for the restricted rich text of spec 0017: alignment and
// indent on paragraphs/headings, and one inline mark carrying the text color
// and size. Everything is stored as the fixed rt-* class names of
// lib/rich-text-constants.ts, never as inline styles.
import { Extension, Mark, mergeAttributes } from "@tiptap/core";
import {
  RT_ALIGNMENTS,
  RT_COLORS,
  RT_MAX_INDENT,
  RT_SIZES,
  rtAlignClass,
  rtColorClass,
  rtIndentClass,
  rtSizeClass,
  type RtAlign,
  type RtColor,
  type RtSize,
} from "@/lib/rich-text-constants";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    richText: {
      setRtAlign: (align: RtAlign | null) => ReturnType;
      changeRtIndent: (delta: 1 | -1) => ReturnType;
      setRtColor: (color: RtColor | null) => ReturnType;
      setRtSize: (size: RtSize | null) => ReturnType;
    };
  }
}

const BLOCK_TYPES = ["paragraph", "heading"];

function classOf<T extends string | number>(
  el: HTMLElement,
  values: readonly T[],
  toClass: (value: T) => string,
): T | null {
  return values.find((value) => el.classList.contains(toClass(value))) ?? null;
}

export const RichTextBlocks = Extension.create({
  name: "richTextBlocks",

  addGlobalAttributes() {
    return [
      {
        types: BLOCK_TYPES,
        attributes: {
          align: {
            default: null,
            parseHTML: (el) => classOf(el, RT_ALIGNMENTS, rtAlignClass),
            renderHTML: (attrs) =>
              attrs.align ? { class: rtAlignClass(attrs.align) } : {},
          },
          indent: {
            default: 0,
            parseHTML: (el) =>
              classOf(el, [1, 2, 3] as const, rtIndentClass) ?? 0,
            renderHTML: (attrs) =>
              attrs.indent > 0 ? { class: rtIndentClass(attrs.indent) } : {},
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setRtAlign:
        (align) =>
        ({ chain }) =>
          chain()
            .updateAttributes("paragraph", { align })
            .updateAttributes("heading", { align })
            .run(),
      changeRtIndent:
        (delta) =>
        ({ chain, editor }) => {
          const current =
            editor.getAttributes("paragraph").indent ||
            editor.getAttributes("heading").indent ||
            0;
          const indent = Math.min(RT_MAX_INDENT, Math.max(0, current + delta));
          return chain()
            .updateAttributes("paragraph", { indent })
            .updateAttributes("heading", { indent })
            .run();
        },
    };
  },
});

/** Text color and size share one span, as `<span class="rt-color-red rt-size-lg">`. */
export const RtStyle = Mark.create({
  name: "rtStyle",

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => classOf(el, RT_COLORS, rtColorClass),
        renderHTML: () => ({}),
      },
      size: {
        default: null,
        parseHTML: (el) => classOf(el, RT_SIZES, rtSizeClass),
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span",
        getAttrs: (el) => {
          const color = classOf(el, RT_COLORS, rtColorClass);
          const size = classOf(el, RT_SIZES, rtSizeClass);
          return color || size ? { color, size } : false;
        },
      },
    ];
  },

  renderHTML({ mark, HTMLAttributes }) {
    const classes = [
      mark.attrs.color ? rtColorClass(mark.attrs.color) : null,
      mark.attrs.size ? rtSizeClass(mark.attrs.size) : null,
    ].filter(Boolean);
    return [
      "span",
      mergeAttributes(HTMLAttributes, { class: classes.join(" ") }),
      0,
    ];
  },

  addCommands() {
    const apply =
      (patch: { color?: RtColor | null; size?: RtSize | null }) =>
      ({
        chain,
        editor,
      }: {
        chain: () => ReturnType<
          typeof import("@tiptap/core").Editor.prototype.chain
        >;
        editor: import("@tiptap/core").Editor;
      }) => {
        const current = editor.getAttributes("rtStyle");
        const next = {
          color: current.color ?? null,
          size: current.size ?? null,
          ...patch,
        };
        if (!next.color && !next.size) {
          return chain().unsetMark("rtStyle").run();
        }
        return chain().setMark("rtStyle", next).run();
      };
    return {
      setRtColor: (color) => apply({ color }),
      setRtSize: (size) => apply({ size }),
    };
  },
});
