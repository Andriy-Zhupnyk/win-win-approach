import { BodyFormat } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminVersionForm } from "@/components/admin-version-form";
import { Link } from "@/i18n/navigation";
import { getEditableVersion } from "@/lib/information-admin";
import { requirePageRole } from "@/lib/rbac";
import { plainTextToHtml } from "@/lib/rich-text";

// Edit a PUBLISHED or DRAFT version (spec 0022). ADMIN only, role re-read from
// the database; an ARCHIVED or unknown id is a 404 (archived versions are
// immutable, the list offers "Create a draft from this version" instead).
export const dynamic = "force-dynamic";

export default async function EditVersionPage({
  params,
}: PageProps<"/[locale]/admin/versions/[id]/edit">) {
  await requirePageRole(["ADMIN"], { fresh: true });
  const { id } = await params;
  const version = await getEditableVersion(id);
  if (!version) {
    notFound();
  }
  const t = await getTranslations("admin");
  // A PLAIN body is shown as simple paragraphs; saving stores it as HTML.
  const toHtml = (text: string | null) =>
    version.bodyFormat === BodyFormat.PLAIN
      ? plainTextToHtml(text ?? "")
      : (text ?? "");

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 sm:px-6 py-10">
      <Link href="/admin" className="text-sm underline">
        {t("edit.back")}
      </Link>
      <h1 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
        {t("edit.heading", { label: version.versionLabel })}
      </h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t(`status.${version.status}`)}
      </p>
      <AdminVersionForm
        version={{
          id: version.id,
          versionLabel: version.versionLabel,
          title: version.title,
          body: toHtml(version.body),
          titleUk: version.titleUk ?? "",
          bodyUk: toHtml(version.bodyUk),
        }}
      />
    </main>
  );
}
