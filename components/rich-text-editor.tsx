"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Placeholder } from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { RichTextBlocks, RtStyle } from "@/components/rich-text-extensions";
import { sanitizeRichText } from "@/lib/rich-text";
import {
  RT_COLORS,
  RT_SIZES,
  type RtColor,
  type RtSize,
} from "@/lib/rich-text-constants";
import { convertPastedHtml } from "@/lib/word-paste";

const buttonClass =
  "rounded border border-zinc-300 px-2 py-1 text-sm hover:bg-zinc-100 aria-pressed:bg-zinc-200 dark:border-zinc-700 dark:hover:bg-zinc-800 dark:aria-pressed:bg-zinc-700";
const selectClass =
  "rounded border border-zinc-300 bg-white px-1 py-1 text-sm dark:border-zinc-700 dark:bg-black";

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

type Props = {
  name: string;
  label: string;
  defaultValue?: string;
  testId: string;
};

/**
 * Rich-text field (spec 0017). The editor keeps its HTML in a hidden input so
 * it posts with the surrounding form; the server sanitizes it again.
 */
export function RichTextEditor({ name, label, defaultValue, testId }: Props) {
  const t = useTranslations("admin.editor");
  const labelId = useId();
  const [html, setHtml] = useState(defaultValue ?? "");

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        // Not part of the allowlist.
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        link: {
          openOnClick: false,
          autolink: false,
          HTMLAttributes: { rel: "noopener noreferrer" },
        },
      }),
      Placeholder.configure({ placeholder: t("empty") }),
      RichTextBlocks,
      RtStyle,
    ],
    content: defaultValue ? sanitizeRichText(defaultValue) : "",
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": labelId,
        "data-testid": testId,
        class: "px-3 py-2",
      },
      // Word and friends: reduce the pasted HTML to the allowed vocabulary
      // before Tiptap parses it.
      transformPastedHTML: (pasted) => convertPastedHtml(pasted),
    },
    onUpdate: ({ editor: e }) => setHtml(e.isEmpty ? "" : e.getHTML()),
  });

  // Re-rendered on every transaction (shouldRerenderOnTransaction), so the
  // toolbar state can simply be read from the editor.
  const state = editor
    ? {
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        underline: editor.isActive("underline"),
        bullet: editor.isActive("bulletList"),
        ordered: editor.isActive("orderedList"),
        quote: editor.isActive("blockquote"),
        link: editor.isActive("link"),
        block: editor.isActive("heading", { level: 2 })
          ? "h2"
          : editor.isActive("heading", { level: 3 })
            ? "h3"
            : "p",
        size: (editor.getAttributes("rtStyle").size as RtSize | null) ?? "",
        color: (editor.getAttributes("rtStyle").color as RtColor | null) ?? "",
        canUndo: editor.can().undo(),
        canRedo: editor.can().redo(),
      }
    : null;

  if (!editor || !state) {
    return (
      <div className="flex flex-col gap-1 text-sm">
        <span id={labelId}>{label}</span>
        <input type="hidden" name={name} value={html} readOnly />
      </div>
    );
  }

  // A fresh chain per command: it is bound to the editor state at creation.
  const run = () => editor.chain().focus();
  const btn = (
    labelKey: string,
    onClick: () => void,
    content: ReactNode,
    pressed?: boolean,
    disabled?: boolean,
  ) => (
    <button
      type="button"
      className={buttonClass}
      aria-label={t(labelKey)}
      title={t(labelKey)}
      aria-pressed={pressed}
      disabled={disabled}
      // Keep the selection and focus in the editor while clicking a button.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {content}
    </button>
  );

  const setLink = () => {
    const previous = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt(t("linkPrompt"), previous ?? "https://");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else if (SAFE_LINK.test(url.trim())) {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href: url.trim() })
        .run();
    }
  };

  return (
    <div className="flex flex-col gap-1 text-sm">
      <span id={labelId}>{label}</span>
      <div className="rounded border border-zinc-300 dark:border-zinc-700">
        <div
          role="toolbar"
          aria-label={t("toolbar")}
          className="flex flex-wrap items-center gap-1 border-b border-zinc-300 p-1 dark:border-zinc-700"
        >
          <select
            aria-label={t("blockType")}
            className={selectClass}
            value={state.block}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "p") run().setParagraph().run();
              else
                run()
                  .setHeading({ level: v === "h2" ? 2 : 3 })
                  .run();
            }}
          >
            <option value="p">{t("paragraph")}</option>
            <option value="h2">{t("heading2")}</option>
            <option value="h3">{t("heading3")}</option>
          </select>
          {btn("bold", () => run().toggleBold().run(), <b>B</b>, state.bold)}
          {btn(
            "italic",
            () => run().toggleItalic().run(),
            <i>I</i>,
            state.italic,
          )}
          {btn(
            "underline",
            () => run().toggleUnderline().run(),
            <u>U</u>,
            state.underline,
          )}
          {btn(
            "bulletList",
            () => run().toggleBulletList().run(),
            "•",
            state.bullet,
          )}
          {btn(
            "orderedList",
            () => run().toggleOrderedList().run(),
            "1.",
            state.ordered,
          )}
          {btn(
            "blockquote",
            () => run().toggleBlockquote().run(),
            "❝",
            state.quote,
          )}
          {btn("link", setLink, "🔗", state.link)}
          {btn("alignLeft", () => run().setRtAlign(null).run(), "⇤")}
          {btn("alignCenter", () => run().setRtAlign("center").run(), "↔")}
          {btn("alignRight", () => run().setRtAlign("right").run(), "⇥")}
          {btn("alignJustify", () => run().setRtAlign("justify").run(), "☰")}
          {btn("outdent", () => run().changeRtIndent(-1).run(), "⇠")}
          {btn("indent", () => run().changeRtIndent(1).run(), "⇢")}
          <select
            aria-label={t("size")}
            className={selectClass}
            value={state.size}
            onChange={(e) =>
              run()
                .setRtSize((e.target.value || null) as RtSize | null)
                .run()
            }
          >
            <option value="">{t("sizeNormal")}</option>
            {RT_SIZES.map((size) => (
              <option key={size} value={size}>
                {t(`size${size[0].toUpperCase()}${size.slice(1)}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("color")}
            className={selectClass}
            value={state.color}
            onChange={(e) =>
              run()
                .setRtColor((e.target.value || null) as RtColor | null)
                .run()
            }
          >
            <option value="">{t("colorDefault")}</option>
            {RT_COLORS.map((color) => (
              <option key={color} value={color}>
                {t(`color${color[0].toUpperCase()}${color.slice(1)}`)}
              </option>
            ))}
          </select>
          {btn(
            "clearFormatting",
            () => run().unsetAllMarks().clearNodes().setRtAlign(null).run(),
            "Tx",
          )}
          {btn(
            "undo",
            () => run().undo().run(),
            "↶",
            undefined,
            !state.canUndo,
          )}
          {btn(
            "redo",
            () => run().redo().run(),
            "↷",
            undefined,
            !state.canRedo,
          )}
        </div>
        <EditorContent
          editor={editor}
          className="rich-content min-h-48 max-h-[60vh] overflow-y-auto"
        />
      </div>
      <input type="hidden" name={name} value={html} readOnly />
    </div>
  );
}
