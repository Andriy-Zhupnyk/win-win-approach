"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { countryName } from "@/lib/simulation/datasets/countries";
import { sectorTranslationKey } from "@/lib/simulation/datasets/sectors";
import type { SimulationResult } from "@/lib/simulation/engine";

// "Workforce by sector" (spec 0031): the 13 sectors of an `auto` result, the
// reference country and years, the data attribution and the statement that it
// is a reference-based estimate, not a forecast. A sector without reference
// data shows that fact, never 0. Rows stack instead of forming a wide table so
// nothing scrolls sideways on a phone.

export function SectorWorkforceBlock({ result }: { result: SimulationResult }) {
  const t = useTranslations("simulation");
  // Registry-style helpers return full keys, so they need the root translator.
  const root = useTranslations();
  const format = useFormatter();
  const locale = useLocale();
  // Results stored by model 0.1 have neither field.
  const rows = result.workforce.bySector ?? null;
  const reference = result.reference ?? null;
  if (!rows || !reference) return null;

  const num = (n: number) => format.number(n, { maximumFractionDigits: 0 });
  const percent = (n: number) =>
    format.number(n, { style: "percent", maximumFractionDigits: 1 });
  const { workforce } = result;

  return (
    <section data-testid="sector-workforce">
      <h3 className="font-semibold">{t("page.sector.heading")}</h3>
      <p
        className="mt-1 rounded border border-zinc-300 p-2 text-sm font-medium dark:border-zinc-700"
        data-testid="sector-estimate-note"
      >
        {t("page.sector.estimateNote")}
      </p>
      <p
        className="mt-2 text-sm text-zinc-600 dark:text-zinc-400"
        data-testid="sector-reference"
      >
        {t("page.sector.reference", {
          country: countryName(
            reference.country,
            locale,
            reference.countryName,
          ),
          employmentYear: String(reference.employmentYear),
          rateYear: String(reference.rateYear),
          datasets: reference.datasets
            .map((d) => `${d.id} ${d.version}`)
            .join(", "),
        })}
      </p>

      <dl className="mt-3 grid gap-3 sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("page.sector.totalFte")}
          </dt>
          <dd className="text-xl font-semibold" data-testid="sector-total-fte">
            {t("page.sector.fte", { value: num(workforce.requiredFte) })}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("page.sector.totalHeadcount")}
          </dt>
          <dd
            className="text-xl font-semibold"
            data-testid="sector-total-headcount"
          >
            {workforce.peopleRequired === null
              ? t("page.result.headcountUnavailable")
              : t("page.values.people", {
                  value: num(workforce.peopleRequired),
                })}
          </dd>
        </div>
        {workforce.shortageFte !== null ? (
          <div className="min-w-0">
            <dt className="text-sm text-zinc-600 dark:text-zinc-400">
              {t("page.sector.totalGap")}
            </dt>
            <dd
              className="text-xl font-semibold"
              data-testid="sector-total-gap"
            >
              {t("page.sector.fte", { value: num(workforce.shortageFte) })}
            </dd>
          </div>
        ) : null}
      </dl>

      <ul className="mt-3 divide-y divide-zinc-200 dark:divide-zinc-800">
        {rows.map((row) => (
          <li
            key={row.id}
            className="min-w-0 py-2"
            data-testid="sector-row"
            data-sector={row.id}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">
                {root(sectorTranslationKey(row.id))}
              </span>
              <span data-testid="sector-fte">
                {row.requiredFte === null
                  ? t("page.sector.noData")
                  : t("page.sector.fte", { value: num(row.requiredFte) })}
              </span>
            </div>
            {row.requiredFte !== null && row.shareOfTotal !== null ? (
              <>
                <div
                  className="mt-1 flex items-center gap-2"
                  data-testid="sector-share"
                >
                  <div
                    aria-hidden="true"
                    className="h-2 min-w-0 flex-1 overflow-hidden rounded bg-zinc-200 dark:bg-zinc-800"
                  >
                    <div
                      className="h-full bg-indigo-500"
                      style={{ width: `${row.shareOfTotal * 100}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-xs text-zinc-600 dark:text-zinc-400">
                    {t("page.sector.share", {
                      value: percent(row.shareOfTotal),
                    })}
                  </span>
                </div>
                {row.shortageFte !== null ? (
                  <p
                    className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400"
                    data-testid="sector-gap"
                  >
                    {t("page.sector.gap", { value: num(row.shortageFte) })}
                  </p>
                ) : null}
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
        {t("page.sector.gapNote")}
      </p>

      <div className="mt-3" data-testid="sector-attribution">
        <h4 className="text-sm font-medium">
          {t("page.sector.attributionHeading")}
        </h4>
        {reference.attribution.map((text) => (
          <p
            key={text}
            className="mt-1 text-xs text-zinc-600 [overflow-wrap:anywhere] dark:text-zinc-400"
          >
            {text}
          </p>
        ))}
      </div>
    </section>
  );
}
