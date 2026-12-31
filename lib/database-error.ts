import { Prisma } from "@prisma/client";

// Telling a database failure (outage, missing table, unreachable host) apart
// from a programming mistake (spec 0028). Used where a failing database must
// degrade a feature instead of taking a whole page or action down.

const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
]);

/** True for Prisma request/initialization/validation errors and refused connections. */
export function isDatabaseError(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientValidationError ||
    error instanceof Prisma.PrismaClientUnknownRequestError ||
    error instanceof Prisma.PrismaClientRustPanicError
  ) {
    return true;
  }
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_CODES.has(code);
}

/**
 * Logs a database failure with its error name and code only. The message, the
 * connection string and the stack can contain secrets, so they are never
 * written.
 */
export function logDatabaseError(context: string, error: unknown): void {
  const e = error as {
    name?: unknown;
    code?: unknown;
    errorCode?: unknown;
  } | null;
  const name = typeof e?.name === "string" ? e.name : "UnknownError";
  const code =
    typeof e?.code === "string"
      ? e.code
      : typeof e?.errorCode === "string"
        ? e.errorCode
        : "none";
  console.error(`[${context}] database unavailable: ${name} (code ${code})`);
}
