"use server";

import { createTranslator, hasLocale } from "next-intl";
import { requireAdmin } from "@/lib/admin-guard";
import { DocxImportError, importDocx } from "@/lib/docx-import";
import { DOCX_MAX_BYTES, DOCX_MAX_MB } from "@/lib/docx-limits";
import { IMAGE_MAX_MB, IMAGES_PER_BODY_MAX } from "@/lib/image-limits";
import { BODY_MAX_LENGTH } from "@/lib/information-limits";
import { routing, type AppLocale } from "@/i18n/routing";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";

export type ImportDocxResult =
  { html: string; warnings: number } | { error: string };

const MESSAGES: Record<AppLocale, typeof en> = { en, uk };

/**
 * Converts an uploaded Word file to sanitized HTML for the Information editor
 * (spec 0019). ADMIN only, role re-read from the database. It stores the
 * document's images (0018 storage) but saves and publishes nothing: the
 * result goes into the editor for review. The file type is decided by content,
 * never by name.
 */
export async function importDocxAction(
  formData: FormData,
): Promise<ImportDocxResult> {
  const localeRaw = String(formData.get("locale") ?? "");
  const locale = hasLocale(routing.locales, localeRaw)
    ? localeRaw
    : routing.defaultLocale;
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "admin.errors",
  });

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: t("docxMissing") };
  }
  // Refuse before reading the whole body into memory.
  if (file.size > DOCX_MAX_BYTES) {
    return { error: t("docxTooLarge", { max: DOCX_MAX_MB }) };
  }

  try {
    return await importDocx(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof DocxImportError)) {
      console.error("Word import failed", error);
      return { error: t("docxFailed") };
    }
    switch (error.code) {
      case "missing":
        return { error: t("docxMissing") };
      case "tooLarge":
        return { error: t("docxTooLarge", { max: DOCX_MAX_MB }) };
      case "notDocx":
        return { error: t("docxInvalid") };
      case "tooManyImages":
        return { error: t("tooManyImages", { max: IMAGES_PER_BODY_MAX }) };
      case "imageTooLarge":
        return { error: t("docxImageTooLarge", { max: IMAGE_MAX_MB }) };
      case "imageType":
        return { error: t("docxImageType") };
      case "uploadFailed":
        return { error: t("imageUploadFailed") };
      case "bodyTooLong":
        return { error: t("bodyTooLong", { max: BODY_MAX_LENGTH }) };
      case "empty":
        return { error: t("docxEmpty") };
      default:
        return { error: t("docxFailed") };
    }
  }
}
