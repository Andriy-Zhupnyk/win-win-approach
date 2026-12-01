// Write-side data access for the admin content panel (spec 0007). No auth
// here: callers (the Server Actions in app/[locale]/admin/actions.ts) must
// have already passed `requireRole(session, ["ADMIN"])`.
import {
  BodyFormat,
  InformationStatus,
  Prisma,
  type InformationVersion,
} from "@prisma/client";
import { VERSION_LABEL_MAX_LENGTH } from "@/lib/information-limits";
import { prisma } from "@/lib/prisma";

export type NewVersionInput = {
  versionLabel: string;
  title: string;
  body: string;
  titleUk: string | null;
  bodyUk: string | null;
  // Defaults to PLAIN; the admin form creates HTML versions (spec 0017).
  bodyFormat?: BodyFormat;
  authorId: string;
};

export class VersionNotFoundError extends Error {
  constructor() {
    super("Draft version not found.");
    this.name = "VersionNotFoundError";
  }
}

/** Another publish won the race (the DB allows only one PUBLISHED row). */
export class PublishConflictError extends Error {
  constructor() {
    super("Another version was published at the same time.");
    this.name = "PublishConflictError";
  }
}

/** The label (trimmed, case-insensitive) is already used by another version. */
export class DuplicateLabelError extends Error {
  constructor() {
    super("Another version already has this label.");
    this.name = "DuplicateLabelError";
  }
}

/** The version does not exist or is ARCHIVED (archived versions are immutable). */
export class VersionNotEditableError extends Error {
  constructor() {
    super("Version not found or not editable.");
    this.name = "VersionNotEditableError";
  }
}

/** Every version, newest first, including private drafts. */
export function listAllVersions(): Promise<InformationVersion[]> {
  return prisma.informationVersion.findMany({
    orderBy: { createdAt: "desc" },
  });
}

/** Archives the currently published version (if any). Runs inside a tx. */
function archivePublished(tx: Prisma.TransactionClient) {
  return tx.informationVersion.updateMany({
    where: { status: InformationStatus.PUBLISHED },
    data: { status: InformationStatus.ARCHIVED },
  });
}

function isUniqueViolation(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/**
 * Maps a unique violation to the right domain error. Two partial indexes can
 * fire: the live-label index (spec 0022, its target is the label expression)
 * and the single-PUBLISHED index (spec 0007, target "(true)").
 */
function uniqueViolationError(
  error: Prisma.PrismaClientKnownRequestError,
): DuplicateLabelError | PublishConflictError {
  return String(error.meta?.target ?? "").includes("versionLabel")
    ? new DuplicateLabelError()
    : new PublishConflictError();
}

/** How labels are compared: trimmed and case-insensitive (spec 0022). */
export function normalizeLabel(label: string): string {
  return label.trim().toLowerCase();
}

/**
 * Throws `DuplicateLabelError` when another version (ARCHIVED included, the
 * one being edited excluded) already has this label. The table is small, so
 * the comparison is done here rather than with raw SQL; the partial unique
 * index is the race-proof backstop for PUBLISHED and DRAFT rows.
 */
async function assertLabelFree(
  tx: Prisma.TransactionClient,
  label: string,
  excludeId?: string,
) {
  const wanted = normalizeLabel(label);
  const rows = await tx.informationVersion.findMany({
    select: { id: true, versionLabel: true },
  });
  if (
    rows.some(
      (row) =>
        row.id !== excludeId && normalizeLabel(row.versionLabel) === wanted,
    )
  ) {
    throw new DuplicateLabelError();
  }
}

/**
 * Creates a version. `publish: false` saves a private DRAFT. `publish: true`
 * atomically archives the previously published version and creates the new
 * one as PUBLISHED.
 */
export async function createVersion(
  input: NewVersionInput,
  publish: boolean,
): Promise<InformationVersion> {
  try {
    return await prisma.$transaction(async (tx) => {
      await assertLabelFree(tx, input.versionLabel);
      if (publish) {
        await archivePublished(tx);
      }
      return tx.informationVersion.create({
        data: {
          ...input,
          status: publish
            ? InformationStatus.PUBLISHED
            : InformationStatus.DRAFT,
          publishedAt: publish ? new Date() : null,
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw uniqueViolationError(error);
    }
    throw error;
  }
}

/**
 * Publishes an existing DRAFT: archives the previously published version and
 * makes this one the current content, in one transaction. Throws
 * `VersionNotFoundError` if `id` doesn't exist or isn't a draft.
 */
export async function publishVersion(id: string): Promise<InformationVersion> {
  try {
    return await prisma.$transaction(async (tx) => {
      const draft = await tx.informationVersion.findFirst({
        where: { id, status: InformationStatus.DRAFT },
      });
      if (!draft) {
        throw new VersionNotFoundError();
      }
      // The draft keeps its own label; it must still differ from every other.
      await assertLabelFree(tx, draft.versionLabel, draft.id);
      await archivePublished(tx);
      return tx.informationVersion.update({
        where: { id },
        data: {
          status: InformationStatus.PUBLISHED,
          publishedAt: new Date(),
        },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw uniqueViolationError(error);
    }
    throw error;
  }
}

export type EditVersionInput = {
  versionLabel: string;
  title: string;
  body: string;
  titleUk: string | null;
  bodyUk: string | null;
};

/** Versions an administrator may edit: everything except ARCHIVED history. */
const EDITABLE_STATUSES = [
  InformationStatus.PUBLISHED,
  InformationStatus.DRAFT,
];

/** The version `id` if it is PUBLISHED or DRAFT, otherwise null. */
export function getEditableVersion(
  id: string,
): Promise<InformationVersion | null> {
  return prisma.informationVersion.findFirst({
    where: { id, status: { in: EDITABLE_STATUSES } },
  });
}

/**
 * Edits a PUBLISHED or DRAFT version in place (spec 0022). Status,
 * `publishedAt`, author and id are untouched; the stored body is always HTML
 * afterwards (a PLAIN version is converted by saving). The status test is part
 * of the UPDATE's WHERE clause, so an archive that wins a race (or a forged
 * id of an ARCHIVED row) changes nothing and throws `VersionNotEditableError`.
 */
export async function updateVersion(
  id: string,
  input: EditVersionInput,
): Promise<InformationVersion> {
  try {
    return await prisma.$transaction(async (tx) => {
      await assertLabelFree(tx, input.versionLabel, id);
      const result = await tx.informationVersion.updateMany({
        where: { id, status: { in: EDITABLE_STATUSES } },
        data: { ...input, bodyFormat: BodyFormat.HTML },
      });
      if (result.count === 0) {
        throw new VersionNotEditableError();
      }
      return tx.informationVersion.findUniqueOrThrow({ where: { id } });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw uniqueViolationError(error);
    }
    throw error;
  }
}

/**
 * "Create a draft from this version" (spec 0022): copies any version (also an
 * ARCHIVED or the PUBLISHED one) into a new DRAFT. The label must be unique,
 * so it gets a " (copy)" suffix, with a counter when that is taken too; the
 * administrator is expected to rename it. The source is never modified.
 */
export async function createDraftFromVersion(
  sourceId: string,
  authorId: string,
): Promise<InformationVersion> {
  const source = await prisma.informationVersion.findUnique({
    where: { id: sourceId },
  });
  if (!source) {
    throw new VersionNotFoundError();
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const taken = new Set(
      (
        await prisma.informationVersion.findMany({
          select: { versionLabel: true },
        })
      ).map((row) => normalizeLabel(row.versionLabel)),
    );
    let label = "";
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? " (copy)" : ` (copy ${n})`;
      label =
        source.versionLabel
          .trim()
          .slice(0, VERSION_LABEL_MAX_LENGTH - suffix.length) + suffix;
      if (!taken.has(normalizeLabel(label))) break;
    }
    try {
      return await prisma.informationVersion.create({
        data: {
          versionLabel: label,
          title: source.title,
          body: source.body,
          titleUk: source.titleUk,
          bodyUk: source.bodyUk,
          bodyFormat: source.bodyFormat,
          status: InformationStatus.DRAFT,
          publishedAt: null,
          authorId,
        },
      });
    } catch (error) {
      // Someone took that label meanwhile: look again.
      if (
        isUniqueViolation(error) &&
        uniqueViolationError(error) instanceof DuplicateLabelError
      ) {
        continue;
      }
      throw error;
    }
  }
  throw new DuplicateLabelError();
}
