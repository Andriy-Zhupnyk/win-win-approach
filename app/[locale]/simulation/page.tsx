import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SimulationWorkbench } from "@/components/simulation/simulation-workbench";

// Public Simulation page (spec 0024): no login, no database, no server
// action. The model runs in the browser, so this page is static.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("simulation.page");
  return { title: t("title") };
}

export default async function SimulationPage() {
  const t = await getTranslations("simulation.page");

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        {t("heading")}
      </h1>
      <p className="mt-3 max-w-3xl text-zinc-600 dark:text-zinc-400">
        {t("intro")}
      </p>
      <SimulationWorkbench />
    </main>
  );
}
