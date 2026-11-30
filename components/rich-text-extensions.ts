// Tiptap extensions for the restricted rich text of spec 0017: alignment and
// indent on paragraphs/headings, and one inline mark carrying the text color
// and size. Everything is stored as the fixed rt-* class names of
// lib/rich-text-constants.ts, never as inline styles.
import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { isAllowedImageSrc } from "@/lib/image-url";
import {
  RT_ALIGNMENTS,
  RT_IMAGE_SIZES,
  rtImageClass,
  type RtImageSize,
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

/**
 * A block image (spec 0018). Only sources on this project's image host are
 * parsed; anything else (data:, blob:, external) is dropped, and the server
 * sanitizer enforces the same rule. The size is a fixed class, never a style.
 */
export const RtImage = Node.create<{ noAltLabel: string }>({
  name: "image",
  group: "block",
  atom: true,
  draggable: true,

  addOptions() {
    return { noAltLabel: "" };
  },

  // Spec 0019: images without a description are flagged while editing. These
  // are ProseMirror decorations (view only): they never reach getHTML() or the
  // stored body.
  addProseMirrorPlugins() {
    const label = this.options.noAltLabel;
    return [
      new Plugin({
        props: {
          decorations: (state) => {
            const decorations: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (node.type.name !== "image") return;
              if (String(node.attrs.alt ?? "").trim() !== "") return;
              decorations.push(
                Decoration.widget(
                  pos,
                  () => {
                    const el = document.createElement("span");
                    el.className = "rt-img-no-alt-label";
                    el.contentEditable = "false";
                    el.textContent = label;
                    return el;
                  },
                  { side: -1, key: "rt-img-no-alt" },
                ),
                Decoration.node(pos, pos + node.nodeSize, {
                  class: "rt-img-no-alt",
                }),
              );
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },

  addAttributes() {
    return {
      src: { default: null },
      alt: { default: "" },
      size: {
        default: null,
        parseHTML: (el) => classOf(el, RT_IMAGE_SIZES, rtImageClass),
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "img[src]",
        getAttrs: (el) =>
          isAllowedImageSrc((el as HTMLElement).getAttribute("src"))
            ? {}
            : false,
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const size = node.attrs.size as RtImageSize | null;
    return [
      "img",
      mergeAttributes(
        HTMLAttributes,
        size ? { class: rtImageClass(size) } : {},
      ),
    ];
  },
});
