"use client";

import { useId, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Placeholder } from "@tiptap/extension-placeholder";
import { NodeSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { importDocxAction } from "@/app/[locale]/admin/docx-actions";
import { uploadImageAction } from "@/app/[locale]/admin/image-actions";
import {
  RichTextBlocks,
  RtImage,
  RtStyle,
} from "@/components/rich-text-extensions";
import { DOCX_MAX_BYTES, DOCX_MAX_MB } from "@/lib/docx-limits";
import {
  IMAGE_ALT_MAX_LENGTH,
  IMAGE_MAX_BYTES,
  IMAGE_MAX_MB,
  IMAGES_PER_BODY_MAX,
} from "@/lib/image-limits";
import { isAllowedImageSrc } from "@/lib/image-url";
import { sanitizeRichText } from "@/lib/rich-text";
import {
  RT_COLORS,
  RT_IMAGE_SIZES,
  RT_SIZES,
  type RtColor,
  type RtImageSize,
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
 * Spec 0019: edit the description (alt) of the selected image, whether it was
 * inserted with the button or imported from Word. Empty is allowed (the image
 * is only flagged in the editor).
 */
function ImageAltPanel({ editor }: { editor: Editor }) {
  const { selection } = editor.state;
  if (
    !(selection instanceof NodeSelection) ||
    selection.node.type.name !== "image"
  ) {
    return null;
  }
  const alt = String(selection.node.attrs.alt ?? "");
  // Remount (fresh draft) when another image is selected or the alt changed.
  return (
    <ImageAltForm key={`${selection.from}:${alt}`} editor={editor} alt={alt} />
  );
}

function ImageAltForm({ editor, alt }: { editor: Editor; alt: string }) {
  const t = useTranslations("admin.editor");
  const [draft, setDraft] = useState(alt);
  const apply = () => {
    editor
      .chain()
      .focus()
      .updateAttributes("image", {
        alt: draft.trim().slice(0, IMAGE_ALT_MAX_LENGTH),
      })
      .run();
  };
  return (
    <div
      role="group"
      aria-label={t("imageEditDialog")}
      className="flex flex-col gap-2 border-b border-zinc-300 p-2 dark:border-zinc-700"
    >
      <label className="flex flex-col gap-1">
        {t("imageEditAlt")}
        <input
          type="text"
          value={draft}
          maxLength={IMAGE_ALT_MAX_LENGTH}
          className="rounded border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-black"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // The editor lives inside the admin form: Enter must not submit it.
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
        />
      </label>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {t("imageEditHint", { max: IMAGE_ALT_MAX_LENGTH })}
      </p>
      <div>
        <button type="button" className={buttonClass} onClick={apply}>
          {t("imageEditApply")}
        </button>
      </div>
    </div>
  );
}

/**
 * Rich-text field (spec 0017). The editor keeps its HTML in a hidden input so
 * it posts with the surrounding form; the server sanitizes it again.
 */
export function RichTextEditor({ name, label, defaultValue, testId }: Props) {
  const t = useTranslations("admin.editor");
  const tErrors = useTranslations("admin.errors");
  const locale = useLocale();
  const labelId = useId();
  const [html, setHtml] = useState(defaultValue ?? "");
  // Spec 0018: the file chosen for insertion, its alt text and upload state.
  const fileInputId = useId();
  const [pending, setPending] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [imageSize, setImageSize] = useState<RtImageSize | "">("");
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Spec 0019: Word import. `docxPending` is a chosen file waiting for the
  // administrator to confirm that the current content is replaced.
  const docxInputId = useId();
  const [docxPending, setDocxPending] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importWarning, setImportWarning] = useState<string | null>(null);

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
      RtImage.configure({ noAltLabel: t("imageNoAlt") }),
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
      transformPastedHTML: (pasted) => {
        const converted = convertPastedHtml(pasted);
        // Word's images arrive as data:/blob:/file: sources and are dropped
        // by the conversion; tell the user how to insert them instead.
        const hadImages = /<img\b/i.test(pasted);
        const keptImages = /<img\b/i.test(converted);
        setNotice(hadImages && !keptImages ? t("imagePasteRemoved") : null);
        return converted;
      },
      // Dropped image files are not inserted either: use the button.
      handleDrop: (_view, event) => {
        if ((event.dataTransfer?.files.length ?? 0) > 0) {
          setNotice(t("imagePasteRemoved"));
          return true;
        }
        return false;
      },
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

  const imageCount = () => {
    let count = 0;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "image") count += 1;
    });
    return count;
  };

  const closeImagePanel = () => {
    setPending(null);
    setAlt("");
    setImageSize("");
    setImageError(null);
  };

  const chooseImage = (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    setImageError(null);
    if (imageCount() >= IMAGES_PER_BODY_MAX) {
      setImageError(t("imageLimit", { max: IMAGES_PER_BODY_MAX }));
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setImageError(tErrors("imageTooLarge", { max: IMAGE_MAX_MB }));
      return;
    }
    setPending(file);
  };

  const insertImage = async () => {
    if (!pending || uploading) return;
    const altText = alt.trim();
    if (!altText) {
      setImageError(t("imageAltRequired"));
      return;
    }
    setUploading(true);
    setImageError(null);
    try {
      const formData = new FormData();
      formData.set("file", pending);
      formData.set("locale", locale);
      const result = await uploadImageAction(formData);
      if ("error" in result) {
        setImageError(result.error);
        return;
      }
      if (!isAllowedImageSrc(result.url)) {
        setImageError(tErrors("imageUploadFailed"));
        return;
      }
      editor
        .chain()
        .focus()
        // A trailing paragraph keeps the cursor after the image, so typing
        // continues below it instead of replacing the selected image.
        .insertContent([
          {
            type: "image",
            attrs: { src: result.url, alt: altText, size: imageSize || null },
          },
          { type: "paragraph" },
        ])
        .run();
      closeImagePanel();
    } catch {
      setImageError(tErrors("imageUploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const runImport = async (file: File) => {
    setDocxPending(null);
    setImporting(true);
    setImportError(null);
    setImportWarning(null);
    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("locale", locale);
      const result = await importDocxAction(formData);
      if ("error" in result) {
        setImportError(result.error);
        return;
      }
      // Into the editor for review only: nothing is saved or published here.
      editor.commands.setContent(result.html, { emitUpdate: true });
      if (result.warnings > 0) setImportWarning(t("importWarning"));
    } catch {
      setImportError(tErrors("docxFailed"));
    } finally {
      setImporting(false);
    }
  };

  const chooseDocx = (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    setImportError(null);
    setImportWarning(null);
    if (file.size > DOCX_MAX_BYTES) {
      setImportError(tErrors("docxTooLarge", { max: DOCX_MAX_MB }));
      return;
    }
    // Replacing existing content needs an explicit confirmation.
    if (editor.isEmpty) void runImport(file);
    else setDocxPending(file);
  };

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
            "insertImage",
            () => document.getElementById(fileInputId)?.click(),
            "🖼",
            undefined,
            uploading,
          )}
          {btn(
            "importDocx",
            () => document.getElementById(docxInputId)?.click(),
            "W",
            undefined,
            importing,
          )}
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
        <input
          id={fileInputId}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("imageFile")}
          data-testid={`${testId}-image-file`}
          onChange={(e) => {
            chooseImage(e.target.files?.[0]);
            // Allow choosing the same file again.
            e.target.value = "";
          }}
        />
        <input
          id={docxInputId}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("importDocxFile")}
          data-testid={`${testId}-docx-file`}
          onChange={(e) => {
            chooseDocx(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="px-2 pt-1 text-xs text-zinc-500 dark:text-zinc-400">
          {t("importDocxHint", { mb: DOCX_MAX_MB })}
        </p>
        {docxPending ? (
          <div
            role="group"
            aria-label={t("importConfirmTitle")}
            className="flex flex-col gap-2 border-b border-zinc-300 p-2 dark:border-zinc-700"
          >
            <p>{t("importConfirm", { name: docxPending.name })}</p>
            <div className="flex gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => void runImport(docxPending)}
              >
                {t("importConfirmYes")}
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDocxPending(null)}
              >
                {t("importCancel")}
              </button>
            </div>
          </div>
        ) : null}
        {importing ? (
          <p role="status" className="px-2 py-1 text-sm">
            {t("importing")}
          </p>
        ) : null}
        {importError ? (
          <p role="alert" className="px-2 py-1 text-sm text-red-600">
            {importError}
          </p>
        ) : null}
        {importWarning ? (
          <p
            role="status"
            className="px-2 py-1 text-sm text-amber-700 dark:text-amber-400"
          >
            {importWarning}
          </p>
        ) : null}
        {pending ? (
          <div
            role="group"
            aria-label={t("imageDialog")}
            className="flex flex-col gap-2 border-b border-zinc-300 p-2 dark:border-zinc-700"
          >
            <p className="break-all text-xs text-zinc-600 dark:text-zinc-400">
              {pending.name}
            </p>
            <label className="flex flex-col gap-1">
              {t("imageAlt")}
              <input
                type="text"
                value={alt}
                maxLength={IMAGE_ALT_MAX_LENGTH}
                required
                className="rounded border border-zinc-300 px-2 py-1 dark:border-zinc-700 dark:bg-black"
                onChange={(e) => setAlt(e.target.value)}
                onKeyDown={(e) => {
                  // The editor lives inside the admin form: Enter must not
                  // submit it.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void insertImage();
                  }
                }}
              />
            </label>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t("imageAltHint", {
                max: IMAGE_ALT_MAX_LENGTH,
                mb: IMAGE_MAX_MB,
              })}
            </p>
            <label className="flex flex-col gap-1">
              {t("imageSize")}
              <select
                className={selectClass}
                value={imageSize}
                onChange={(e) =>
                  setImageSize(e.target.value as RtImageSize | "")
                }
              >
                <option value="">{t("imageSizeFull")}</option>
                {RT_IMAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {t(size === "md" ? "imageSizeMedium" : "imageSizeSmall")}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                className={buttonClass}
                disabled={uploading}
                onClick={() => void insertImage()}
              >
                {uploading ? t("imageUploading") : t("imageInsert")}
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={uploading}
                onClick={closeImagePanel}
              >
                {t("imageCancel")}
              </button>
            </div>
          </div>
        ) : null}
        <ImageAltPanel editor={editor} />
        {imageError ? (
          <p role="alert" className="px-2 py-1 text-sm text-red-600">
            {imageError}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="px-2 py-1 text-sm text-amber-700 dark:text-amber-400"
          >
            {notice}
          </p>
        ) : null}
        <EditorContent
          editor={editor}
          className="rich-content min-h-48 max-h-[60vh] overflow-y-auto"
        />
      </div>
      <input type="hidden" name={name} value={html} readOnly />
    </div>
  );
}
