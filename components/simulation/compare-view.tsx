"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  LifeCycleBar,
  LifeCycleLegend,
} from "@/components/simulation/life-cycle-bar";
import { valueText } from "@/components/simulation/param-display";
import {
  compareScenarios,
  type CompareItem,
  type NumericResultId,
} from "@/lib/simulation/compare";
import { sectorTranslationKey } from "@/lib/simulation/datasets/sectors";
import { getParameter, paramNameKey } from "@/lib/simulation/registry";
import type { WarningCode } from "@/lib/simulation/types";

// The comparison (spec 0026): the first item is the baseline, every other
// column shows its signed difference to it. Nothing here ranks or judges a
// scenario, and nothing is recalculated: values come from the stored results.
// Color is never the only signal; the rows that differ say so in text.

const INFEASIBLE_CODES: readonly WarningCode[] = [
  "infeasible_exceeds_lifespan",
  "infeasible_no_available_workforce",
];

type Kind = "years" | "people" | "fte" | "share";

const KINDS: Record<NumericResultId, Kind> = {
  necessaryWork: "years",
  workFree: "years",
  endAge: "years",
  freeLifeShare: "share",
  requiredFte: "fte",
  peopleRequired: "people",
  annualCohort: "people",
};

/** The label key of each numeric result row (reused from the results panel). */
const LABELS: Record<NumericResultId, string> = {
  necessaryWork: "terms.necessaryWork",
  workFree: "terms.workFreePeriod",
  endAge: "page.result.endAge",
  freeLifeShare: "page.result.freeShare",
  requiredFte: "page.result.fte",
  peopleRequired: "page.result.headcount",
  annualCohort: "page.result.cohort",
};

const CELL = "min-w-44 px-3 py-2 align-top";
const ROW = "border-b border-zinc-200 dark:border-zinc-800";
const GROUP =
  "bg-zinc-100 px-3 py-2 text-left text-sm font-semibold dark:bg-zinc-800";

export function ComparisonView({
  items,
  onClose,
}: {
  items: CompareItem[];
  onClose: () => void;
}) {
  const t = useTranslations("simulation");
  // Registry key helpers return full keys, so they need the root translator.
  const root = useTranslations();
  const format = useFormatter();
  const locale = useLocale();
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [onlyDiffering, setOnlyDiffering] = useState(true);
  const outcome = useMemo(() => compareScenarios(items), [items]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const heading = (
    <h2
      id={`${id}-heading`}
      ref={headingRef}
      tabIndex={-1}
      className="text-xl font-semibold outline-none focus-visible:underline"
    >
      {t("page.compare.heading")}
    </h2>
  );
  const closeButton = (
    <button
      type="button"
      onClick={onClose}
      className="inline-flex min-h-10 items-center justify-center rounded border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-900 sm:min-h-0 dark:border-zinc-700 dark:text-zinc-50"
    >
      {t("page.compare.close")}
    </button>
  );
  const frame =
    "mt-8 min-w-0 rounded border border-zinc-300 p-4 dark:border-zinc-700";

  if (!outcome.ok) {
    return (
      <section
        className={frame}
        aria-labelledby={`${id}-heading`}
        data-testid="comparison"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {heading}
          {closeButton}
        </div>
        <p className="mt-3 text-sm font-medium text-red-700 dark:text-red-300">
          {t("page.compare.errors.invalid")}
        </p>
      </section>
    );
  }

  const { comparison } = outcome;
  const count = items.length;
  const num = (n: number, digits: number) => {
    // A difference that is not zero never shows as zero.
    const rounded = Number(n.toFixed(digits));
    return format.number(
      n,
      rounded === 0 && n !== 0
        ? { maximumSignificantDigits: 2 }
        : { maximumFractionDigits: digits },
    );
  };
  const amount = (kind: Kind, n: number, delta: boolean): string => {
    switch (kind) {
      case "years":
        return t("page.values.years", { value: num(n, 1) });
      case "people":
        return t("page.values.people", { value: num(n, 0) });
      case "fte":
        return t("page.compare.values.fte", { value: num(n, 0) });
      case "share":
        return delta
          ? t("page.compare.values.points", { value: num(n * 100, 1) })
          : format.number(n, { style: "percent", maximumFractionDigits: 1 });
    }
  };
  const signed = (kind: Kind, delta: number): string => {
    if (delta === 0) return t("page.compare.noChange");
    return `${delta < 0 ? "−" : "+"}${amount(kind, Math.abs(delta), true)}`;
  };
  const notCalculable = t("page.compare.notCalculable");
  const warningText = (code: WarningCode, params: Record<string, number>) =>
    t(
      `warnings.${code}`,
      Object.fromEntries(
        Object.entries(params).map(([key, value]) => [
          key,
          format.number(value, { maximumFractionDigits: 2 }),
        ]),
      ),
    );

  const rows = comparison.parameters.filter(
    (row) => row.differs || !onlyDiffering,
  );
  const axisMax = Math.max(
    ...items.map((item) => item.input["demography.life_expectancy"]),
  );
  const paramText = (paramId: string, value: number | string) => {
    const def = getParameter(paramId);
    return def
      ? valueText(def, value, root, locale, (n) =>
          format.number(n, { maximumFractionDigits: 2 }),
        )
      : String(value);
  };

  return (
    <section
      className={frame}
      aria-labelledby={`${id}-heading`}
      data-testid="comparison"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {heading}
        {closeButton}
      </div>

      <label className="mt-3 flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
        <input
          type="checkbox"
          className="size-5 sm:size-4"
          checked={onlyDiffering}
          onChange={(e) => setOnlyDiffering(e.target.checked)}
        />
        {t("page.compare.onlyDiffering")}
      </label>

      {comparison.versionsDiffer ? (
        <p
          role="status"
          className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
          data-testid="compare-versions-notice"
        >
          {t("page.compare.versionsDiffer")}
        </p>
      ) : null}

      <div
        role="region"
        tabIndex={0}
        aria-label={t("page.compare.tableLabel")}
        className="mt-3 max-w-full overflow-x-auto rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        data-testid="compare-table-region"
      >
        <table className="w-full min-w-max border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-300 text-left dark:border-zinc-700">
              <th scope="col" className={`${CELL} font-medium`}>
                <span className="sr-only">{t("page.compare.rowHeader")}</span>
              </th>
              {comparison.items.map((item, index) => (
                <th
                  key={item.key}
                  scope="col"
                  className={`${CELL} break-words font-semibold`}
                  data-testid="compare-column"
                >
                  {item.label}
                  {index === 0 ? (
                    <span className="ml-2 rounded border border-zinc-400 px-1.5 py-0.5 text-xs font-medium dark:border-zinc-500">
                      {t("page.compare.baseline")}
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            <tr>
              <th scope="colgroup" colSpan={count + 1} className={GROUP}>
                {t("page.compare.parametersGroup")}
              </th>
            </tr>
            {rows.length === 0 ? (
              <tr className={ROW}>
                <td
                  colSpan={count + 1}
                  className="px-3 py-2"
                  data-testid="compare-no-differences"
                >
                  {t("page.compare.noDifferences")}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                return (
                  <tr key={row.id} className={ROW} data-testid="compare-param">
                    <th scope="row" className={`${CELL} text-left font-normal`}>
                      {root(paramNameKey(row.id))}
                      {row.differs ? (
                        <span className="ml-2 rounded border border-amber-400 px-1.5 py-0.5 text-xs font-medium">
                          {t("page.compare.differs")}
                        </span>
                      ) : null}
                    </th>
                    {row.values.map((value, index) => (
                      <td key={comparison.items[index].key} className={CELL}>
                        {paramText(row.id, value)}
                        {row.used[index] ? null : (
                          <span className="ml-2 text-xs text-zinc-500 dark:text-zinc-400">
                            ({t("page.compare.notUsed")})
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}

            <tr>
              <th scope="colgroup" colSpan={count + 1} className={GROUP}>
                {t("page.compare.resultsGroup")}
              </th>
            </tr>
            {comparison.results.map((row) => {
              if (row.id === "rating") {
                return (
                  <tr key="rating" className={ROW}>
                    <th scope="row" className={`${CELL} text-left font-normal`}>
                      {t("page.result.rating")}
                    </th>
                    {row.values.map((band, index) => (
                      <td
                        key={comparison.items[index].key}
                        className={`${CELL} font-medium`}
                        data-testid="compare-rating"
                      >
                        {t(`ratings.${band}.name`)}
                      </td>
                    ))}
                  </tr>
                );
              }
              const kind = KINDS[row.id];
              return (
                <tr key={row.id} className={ROW}>
                  <th scope="row" className={`${CELL} text-left font-normal`}>
                    {t(LABELS[row.id])}
                  </th>
                  {row.values.map((value, index) => {
                    const delta = comparison.deltas[row.id][index];
                    return (
                      <td key={comparison.items[index].key} className={CELL}>
                        <span
                          className="font-medium"
                          data-testid={`compare-value-${row.id}-${index}`}
                        >
                          {value === null
                            ? notCalculable
                            : amount(kind, value, false)}
                        </span>
                        {index > 0 ? (
                          <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                            {t("page.compare.deltaLabel")}:{" "}
                            <span
                              className="font-medium"
                              data-testid={`compare-delta-${row.id}-${index}`}
                            >
                              {delta === null
                                ? notCalculable
                                : signed(kind, delta)}
                            </span>
                          </p>
                        ) : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {comparison.sectors ? (
              <>
                <tr>
                  <th scope="colgroup" colSpan={count + 1} className={GROUP}>
                    {t("page.compare.sectorsGroup")}
                  </th>
                </tr>
                {comparison.sectors.map((row) => (
                  <tr
                    key={row.id}
                    className={ROW}
                    data-testid="compare-sector"
                    data-sector={row.id}
                  >
                    <th scope="row" className={`${CELL} text-left font-normal`}>
                      {root(sectorTranslationKey(row.id))}
                    </th>
                    {row.values.map((value, index) => {
                      const delta = row.deltas[index];
                      return (
                        <td key={comparison.items[index].key} className={CELL}>
                          <span className="font-medium">
                            {value !== null
                              ? amount("fte", value, false)
                              : items[index].result.workforce.bySector
                                ? t("page.sector.noData")
                                : t("page.compare.manualNoSectors")}
                          </span>
                          {index > 0 && delta !== null ? (
                            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                              {t("page.compare.deltaLabel")}:{" "}
                              <span className="font-medium">
                                {signed("fte", delta)}
                              </span>
                            </p>
                          ) : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </>
            ) : null}

            <tr className={ROW}>
              <th scope="row" className={`${CELL} text-left font-normal`}>
                {t("page.compare.lifeCycleRow")}
              </th>
              {items.map((item, index) => (
                <td
                  key={item.key}
                  className={CELL}
                  data-testid={`compare-life-cycle-${index}`}
                >
                  {item.result.status === "ok" &&
                  item.result.periods.lifeCycle.length > 0 ? (
                    <LifeCycleBar
                      segments={item.result.periods.lifeCycle}
                      axisMax={axisMax}
                      compact
                    />
                  ) : (
                    <div data-testid="compare-infeasible">
                      <p className="font-medium">
                        {t("page.result.infeasibleHeading")}
                      </p>
                      <ul className="mt-1 list-disc pl-4">
                        {item.result.warnings
                          .filter((w) => INFEASIBLE_CODES.includes(w.code))
                          .map((w) => (
                            <li key={w.code}>
                              {warningText(w.code, w.params)}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </td>
              ))}
            </tr>

            <tr className={ROW}>
              <th scope="row" className={`${CELL} text-left font-normal`}>
                {t("page.result.warningsHeading")}
              </th>
              {items.map((item) => (
                <td key={item.key} className={CELL}>
                  <ul className="grid gap-2 text-xs">
                    {item.result.warnings
                      .filter((w) => !INFEASIBLE_CODES.includes(w.code))
                      .map((w) => (
                        <li
                          key={w.code}
                          className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                        >
                          {warningText(w.code, w.params)}
                        </li>
                      ))}
                  </ul>
                </td>
              ))}
            </tr>

            {comparison.versionsDiffer ? (
              <tr className={ROW}>
                <th scope="row" className={`${CELL} text-left font-normal`}>
                  {t("page.compare.versionsRow")}
                </th>
                {items.map((item) => (
                  <td
                    key={item.key}
                    className={`${CELL} text-xs [overflow-wrap:anywhere]`}
                  >
                    {t("page.compare.versions", {
                      model: item.modelVersion,
                      registry: item.registryVersion,
                      dataset: item.datasetVersion,
                    })}
                  </td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-3 grid gap-2 text-sm">
        <LifeCycleLegend />
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          {t("page.compare.axisNote", { max: format.number(axisMax) })}
        </p>
      </div>

      <p
        className="mt-3 rounded border border-zinc-300 p-3 text-sm font-medium dark:border-zinc-700"
        data-testid="compare-no-proof"
      >
        {t("limitations.no_proof_of_feasibility")}
      </p>
    </section>
  );
}
