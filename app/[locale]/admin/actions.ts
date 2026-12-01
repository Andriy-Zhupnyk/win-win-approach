"use server";

import { BodyFormat } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createTranslator, hasLocale } from "next-intl";
import { requireAdmin } from "@/lib/admin-guard";
import { IMAGES_PER_BODY_MAX } from "@/lib/image-limits";
import {
  createDraftFromVersion,
  createVersion,
  DuplicateLabelError,
  PublishConflictError,
  publishVersion,
  updateVersion,
  VersionNotEditableError,
  VersionNotFoundError,
} from "@/lib/information-admin";
import {
  BODY_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  VERSION_LABEL_MAX_LENGTH,
} from "@/lib/information-limits";
import {
  countImages,
  isRichTextEmpty,
  sanitizeRichText,
} from "@/lib/rich-text";
import { REVIEW_NOTE_MAX_LENGTH } from "@/lib/proposal-limits";
import { ProposalNotPendingError, reviewProposal } from "@/lib/proposals";
import { routing, type AppLocale } from "@/i18n/routing";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";

export type CreateVersionState = {
  error?: string;
  // Which button succeeded; the form clears itself on success (not on "saved",
  // which is the edit form: it keeps what was saved).
  success?: "draft" | "published" | "saved";
  // Echoed back on error so the form keeps what was typed.
  values?: {
    versionLabel: string;
    title: string;
    body: string;
    titleUk: string;
    bodyUk: string;
  };
};

export type DraftFromVersionState = { error?: string };

export type PublishVersionState = { error?: string; success?: boolean };

export type ReviewProposalState = { error?: string; success?: boolean };

const MESSAGES: Record<AppLocale, typeof en> = { en, uk };

// Locale handling and `createTranslator` mirror
// app/[locale]/register/actions.ts (see the rationale there).
function localeFor(formData: FormData): AppLocale {
  const localeRaw = String(formData.get("locale") ?? "");
  return hasLocale(routing.locales, localeRaw)
    ? localeRaw
    : routing.defaultLocale;
}

function translatorFor(formData: FormData) {
  const locale = localeFor(formData);
  return createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "admin.errors",
  });
}

type Translate = ReturnType<typeof translatorFor>;

type FormValues = NonNullable<CreateVersionState["values"]>;

type ParsedVersionForm =
  | { error: string; values: FormValues }
  | {
      error?: undefined;
      values: FormValues;
      input: {
        versionLabel: string;
        title: string;
        body: string;
        titleUk: string | null;
        bodyUk: string | null;
      };
    };

function readValues(formData: FormData): FormValues {
  const text = (name: string) => String(formData.get(name) ?? "").trim();
  return {
    versionLabel: text("versionLabel"),
    title: text("title"),
    body: text("body"),
    titleUk: text("titleUk"),
    bodyUk: text("bodyUk"),
  };
}

// Refreshes the admin list (the action's own page) and the public pages.
function revalidateInformation() {
  revalidatePath("/", "layout");
}

/**
 * Validation shared by creating and editing a version (specs 0007, 0017,
 * 0018, 0022): required fields, limits, the rich-text sanitizer and the image
 * count. The sanitizer is the only thing that decides what is stored.
 */
function parseVersionForm(values: FormValues, t: Translate): ParsedVersionForm {
  if (!values.versionLabel) {
    return { error: t("versionLabelRequired"), values };
  }
  if (values.versionLabel.length > VERSION_LABEL_MAX_LENGTH) {
    return {
      error: t("versionLabelTooLong", { max: VERSION_LABEL_MAX_LENGTH }),
      values,
    };
  }
  if (!values.title || !values.body) {
    return { error: t("contentRequired"), values };
  }
  if (
    values.title.length > TITLE_MAX_LENGTH ||
    values.titleUk.length > TITLE_MAX_LENGTH
  ) {
    return { error: t("titleTooLong", { max: TITLE_MAX_LENGTH }), values };
  }
  // Check the raw size first so a huge payload is never run through the
  // sanitizer, then again on the sanitized output that is actually stored.
  if (
    values.body.length > BODY_MAX_LENGTH ||
    values.bodyUk.length > BODY_MAX_LENGTH
  ) {
    return { error: t("bodyTooLong", { max: BODY_MAX_LENGTH }), values };
  }

  // Spec 0017: the stored body is sanitized HTML. The sanitizer is the only
  // thing that decides what is stored; the editor is a convenience.
  const body = sanitizeRichText(values.body);
  const bodyUk = sanitizeRichText(values.bodyUk);
  const clean = { ...values, body, bodyUk };
  if (isRichTextEmpty(body)) {
    return { error: t("contentRequired"), values: clean };
  }
  if (body.length > BODY_MAX_LENGTH || bodyUk.length > BODY_MAX_LENGTH) {
    return {
      error: t("bodyTooLong", { max: BODY_MAX_LENGTH }),
      values: clean,
    };
  }

  // Spec 0018: counted in the sanitized HTML, which is what is stored.
  if (
    countImages(body) > IMAGES_PER_BODY_MAX ||
    countImages(bodyUk) > IMAGES_PER_BODY_MAX
  ) {
    return {
      error: t("tooManyImages", { max: IMAGES_PER_BODY_MAX }),
      values: clean,
    };
  }

  return {
    values: clean,
    input: {
      versionLabel: values.versionLabel,
      title: values.title,
      body,
      titleUk: values.titleUk || null,
      bodyUk: isRichTextEmpty(bodyUk) ? null : bodyUk,
    },
  };
}

/**
 * Creates an InformationVersion (spec 0007) either as a private DRAFT or, when
 * the form's `intent` is "publish", directly as the new PUBLISHED version
 * (archiving the previous one atomically). ADMIN only.
 */
export async function createVersionAction(
  _prevState: CreateVersionState,
  formData: FormData,
): Promise<CreateVersionState> {
  const t = translatorFor(formData);
  const publish = formData.get("intent") === "publish";

  const values = readValues(formData);

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error, values };
  }
  // Only an administrator's payload is ever run through the sanitizer.
  const parsed = parseVersionForm(values, t);
  if (parsed.error !== undefined) {
    return { error: parsed.error, values: parsed.values };
  }

  try {
    await createVersion(
      { ...parsed.input, bodyFormat: BodyFormat.HTML, authorId: admin.id },
      publish,
    );
  } catch (error) {
    if (error instanceof DuplicateLabelError) {
      return { error: t("duplicateLabel"), values: parsed.values };
    }
    if (error instanceof PublishConflictError) {
      return { error: t("publishConflict"), values: parsed.values };
    }
    throw error;
  }

  revalidateInformation();
  return { success: publish ? "published" : "draft" };
}

/**
 * Edits a PUBLISHED or DRAFT version in place (spec 0022). ADMIN only (role
 * re-read from the database; the actor is the session, never a form field).
 * An ARCHIVED or unknown id is refused and nothing changes.
 */
export async function updateVersionAction(
  _prevState: CreateVersionState,
  formData: FormData,
): Promise<CreateVersionState> {
  const t = translatorFor(formData);
  const id = String(formData.get("id") ?? "");

  const values = readValues(formData);

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error, values };
  }
  // Only an administrator's payload is ever run through the sanitizer.
  const parsed = parseVersionForm(values, t);
  if (parsed.error !== undefined) {
    return { error: parsed.error, values: parsed.values };
  }

  try {
    await updateVersion(id, parsed.input);
  } catch (error) {
    if (error instanceof VersionNotEditableError) {
      return { error: t("versionNotEditable"), values: parsed.values };
    }
    if (error instanceof DuplicateLabelError) {
      return { error: t("duplicateLabel"), values: parsed.values };
    }
    if (error instanceof PublishConflictError) {
      return { error: t("publishConflict"), values: parsed.values };
    }
    throw error;
  }

  revalidateInformation();
  return { success: "saved", values: parsed.values };
}

/**
 * "Create a draft from this version" (spec 0022): copies any version into a
 * new DRAFT and opens its edit form. Never changes the source. ADMIN only.
 */
export async function createDraftFromVersionAction(
  _prevState: DraftFromVersionState,
  formData: FormData,
): Promise<DraftFromVersionState> {
  const t = translatorFor(formData);

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error };
  }

  let draftId: string;
  try {
    draftId = (
      await createDraftFromVersion(String(formData.get("id") ?? ""), admin.id)
    ).id;
  } catch (error) {
    if (error instanceof VersionNotFoundError) {
      return { error: t("versionNotFound") };
    }
    if (error instanceof DuplicateLabelError) {
      return { error: t("duplicateLabel") };
    }
    throw error;
  }

  revalidateInformation();
  // redirect() throws, so it stays outside the try block.
  redirect(`/${localeFor(formData)}/admin/versions/${draftId}/edit`);
}

/** Publishes an existing DRAFT, archiving the current one. ADMIN only. */
export async function publishVersionAction(
  _prevState: PublishVersionState,
  formData: FormData,
): Promise<PublishVersionState> {
  const t = translatorFor(formData);

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error };
  }

  try {
    await publishVersion(String(formData.get("id") ?? ""));
  } catch (error) {
    if (error instanceof VersionNotFoundError) {
      return { error: t("draftNotFound") };
    }
    if (error instanceof DuplicateLabelError) {
      return { error: t("duplicateLabel") };
    }
    if (error instanceof PublishConflictError) {
      return { error: t("publishConflict") };
    }
    throw error;
  }

  revalidateInformation();
  return { success: true };
}

/**
 * Accepts or rejects a PENDING proposal with an optional note (spec 0009).
 * Accepting creates a private DRAFT version; it never publishes anything.
 * ADMIN only.
 */
export async function reviewProposalAction(
  _prevState: ReviewProposalState,
  formData: FormData,
): Promise<ReviewProposalState> {
  const t = translatorFor(formData);
  const id = String(formData.get("id") ?? "");
  const reviewNote = String(formData.get("reviewNote") ?? "").trim();
  const intent = formData.get("intent");

  const admin = await requireAdmin(t);
  if ("error" in admin) {
    return { error: admin.error };
  }

  if (intent !== "accept" && intent !== "reject") {
    return { error: t("proposalNotPending") };
  }
  if (reviewNote.length > REVIEW_NOTE_MAX_LENGTH) {
    return { error: t("noteTooLong", { max: REVIEW_NOTE_MAX_LENGTH }) };
  }

  try {
    await reviewProposal({
      id,
      reviewerId: admin.id,
      accept: intent === "accept",
      reviewNote: reviewNote || null,
    });
  } catch (error) {
    if (error instanceof ProposalNotPendingError) {
      return { error: t("proposalNotPending") };
    }
    throw error;
  }

  revalidateInformation();
  return { success: true };
}
