// Admin-only guard shared by the admin Server Actions (specs 0007, 0015,
// 0018). The role decision itself stays in lib/rbac.ts.
import { requireFreshRole, UnauthorizedError } from "@/lib/rbac";

type Translate = (key: "unauthorized" | "forbidden") => string;

/** Returns the admin's id or a translated error; the role is re-read from the DB. */
export async function requireAdmin(
  t: Translate,
): Promise<{ id: string } | { error: string }> {
  // Deferred import, same rationale as requirePageRole in lib/rbac.ts.
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  try {
    // Spec 0015: re-read the role from the database, so a demoted admin's
    // still-valid JWT cannot keep using admin actions.
    return await requireFreshRole(session, ["ADMIN"]);
  } catch (error) {
    return {
      error:
        error instanceof UnauthorizedError ? t("unauthorized") : t("forbidden"),
    };
  }
}
