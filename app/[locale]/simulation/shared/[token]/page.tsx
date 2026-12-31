import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { valueText } from "@/components/simulation/param-display";
import { ResultsPanel } from "@/components/simulation/results-panel";
import { Link } from "@/i18n/navigation";
import { getSharedScenario } from "@/lib/simulation-scenarios";
import {
  PARAMETERS,
  isParameterActive,
  paramNameKey,
  type SimulationInput,
} from "@/lib/simulation/registry";

// Public, read-only view of a link-shared scenario (spec 0025). An unknown,
// unshared or revoked token is a normal 404. Only the author's display name
// is shown, never an email or an id.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/simulation/shared/[token]">): Promise<Metadata> {
  const { token } = await params;
  const scenario = await getSharedScenario(token);
  const t = await getTranslations("simulation.page.shared");
  return {
    title: scenario?.name ?? t("title"),
    robots: { index: false, follow: false },
  };
}

export default async function SharedScenarioPage({
  params,
}: PageProps<"/[locale]/simulation/shared/[token]">) {
  const { token } = await params;
  const scenario = await getSharedScenario(token);
  if (!scenario) {
    notFound();
  }

  const t = await getTranslations();
  const format = await getFormatter();
  const locale = await getLocale();

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {t("simulation.page.shared.title")}
      </p>
      <h1 className="mt-1 break-words text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        {scenario.name}
      </h1>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        {t("simulation.page.shared.sharedBy", { author: scenario.authorName })}
        {" · "}
        {t("simulation.page.shared.saved", {
          date: format.dateTime(new Date(scenario.savedAt), {
            dateStyle: "long",
            timeZone: "UTC",
          }),
        })}
      </p>
      <p className="mt-3 max-w-3xl text-zinc-600 dark:text-zinc-400">
        {t("simulation.page.shared.readOnly")}
      </p>
      <p className="mt-4">
        <Link
          href={{ pathname: "/simulation", query: { shared: token } }}
          className="inline-flex min-h-10 items-center rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white sm:min-h-0 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {t("simulation.page.shared.openInSimulator")}
        </Link>
      </p>

      <section className="mt-8" data-testid="shared-versions">
        <h2 className="text-xl font-semibold">
          {t("simulation.page.shared.versionsHeading")}
        </h2>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
          {(
            [
              ["modelVersion", scenario.modelVersion],
              ["registryVersion", scenario.registryVersion],
              ["datasetVersion", scenario.datasetVersion],
            ] as const
          ).map(([key, value]) => (
            <div key={key}>
              <dt className="text-zinc-600 dark:text-zinc-400">
                {t(`simulation.page.shared.${key}`)}
              </dt>
              <dd
                className="font-medium [overflow-wrap:anywhere]"
                data-testid={`shared-${key}`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="mt-8" data-testid="shared-inputs">
        <h2 className="text-xl font-semibold">
          {t("simulation.page.shared.inputsHeading")}
        </h2>
        <table className="mt-2 w-full table-fixed text-sm">
          <thead>
            <tr className="border-b border-zinc-300 text-left dark:border-zinc-700">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t("simulation.page.shared.parameter")}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t("simulation.page.shared.value")}
              </th>
            </tr>
          </thead>
          <tbody>
            {PARAMETERS.filter((p) => isParameterActive(p, scenario.input)).map(
              (p) => (
                <tr
                  key={p.id}
                  className="border-b border-zinc-200 dark:border-zinc-800"
                >
                  <th scope="row" className="break-words py-2 pr-3 font-normal">
                    {t(paramNameKey(p.id))}
                  </th>
                  <td className="break-words py-2">
                    {valueText(
                      p,
                      scenario.input[p.id as keyof SimulationInput] ??
                        p.default,
                      t,
                      locale,
                      (n) => format.number(n, { maximumFractionDigits: 2 }),
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">
          {t("simulation.page.shared.resultHeading")}
        </h2>
        <div className="mt-4">
          <ResultsPanel result={scenario.result} research={false} />
        </div>
      </section>
    </main>
  );
}
