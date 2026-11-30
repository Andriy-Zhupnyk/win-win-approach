"use server";

import { createTranslator, hasLocale } from "next-intl";
import { requireAdmin } from "@/lib/admin-guard";
import { IMAGE_MAX_BYTES, IMAGE_MAX_MB } from "@/lib/image-limits";
import { storeImage } from "@/lib/image-storage";
import { sniffImageType } from "@/lib/image-type";
import { routing, type AppLocale } from "@/i18n/routing";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";

export type UploadImageResult = { url: string } | { error: string };

const MESSAGES: Record<AppLocale, typeof en> = { en, uk };

/**
 * Stores one image for the Information editor (spec 0018) and returns its
 * public URL. ADMIN only, role re-read from the database. A Server Action
 * (not a route handler): it gets Next's origin check for free, and the body
 * limit is raised to 4 MB in next.config.ts (Vercel's platform limit is about
 * 4.5 MB, the image limit is 3 MB). The type comes from the file contents.
 */
export async function uploadImageAction(
  formData: FormData,
): Promise<UploadImageResult> {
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
    return { error: t("imageMissing") };
  }
  if (file.size > IMAGE_MAX_BYTES) {
    return { error: t("imageTooLarge", { max: IMAGE_MAX_MB }) };
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) {
    return { error: t("imageType") };
  }

  try {
    return { url: await storeImage(bytes, type) };
  } catch (error) {
    console.error("Image upload failed", error);
    return { error: t("imageUploadFailed") };
  }
}
