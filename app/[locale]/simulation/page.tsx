import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LoginPrompt } from "@/components/login-prompt";
import { SimulationWorkbench } from "@/components/simulation/simulation-workbench";
import { auth } from "@/lib/auth";
import { can, ROLES } from "@/lib/rbac";
import { loadSimulationPageData } from "@/lib/simulation-page-data";

// Simulation page. The model still runs in the browser (spec 0024), but the
// page reads the session and the database (spec 0025): a logged-in viewer
// gets their saved scenarios, and `?shared=<token>` opens a link-shared one.
// A database failure there only disables saving (spec 0028).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("simulation.page");
  return { title: t("title") };
}

export default async function SimulationPage({
  searchParams,
}: PageProps<"/[locale]/simulation">) {
  const t = await getTranslations("simulation.page");
  const session = await auth();
  const loggedIn = can(session, ROLES);
  const { shared } = await searchParams;
  const token = typeof shared === "string" ? shared : "";

  const data = await loadSimulationPageData({
    userId: loggedIn ? session!.user!.id : null,
    sharedToken: token,
  });

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        {t("heading")}
      </h1>
      <p className="mt-3 max-w-3xl text-zinc-600 dark:text-zinc-400">
        {t("intro")}
      </p>
      <SimulationWorkbench
        loggedIn={loggedIn}
        scenarios={data.scenarios}
        sharedScenario={data.sharedScenario}
        scenariosUnavailable={data.scenariosUnavailable}
        sharedUnavailable={data.sharedUnavailable}
        loginPrompt={<LoginPrompt message={t("scenarios.loginPrompt")} />}
      />
    </main>
  );
}
