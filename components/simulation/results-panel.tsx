"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { LifeCycleBar } from "@/components/simulation/life-cycle-bar";
import { PopulationSplitBar } from "@/components/simulation/age-structure";
import { SectorWorkforceBlock } from "@/components/simulation/sector-workforce";
import type { SimulationResult } from "@/lib/simulation/engine";
import type { RatingBand, WarningCode } from "@/lib/simulation/types";

// The right column (spec 0024): shows a result exactly as the engine returned
// it. Numbers are only formatted for display, never recomputed or rounded
// differently. Color is used for the rating tone, chart segments, warnings and
// shortages, and every one of them also has text.

const INFEASIBLE_CODES: readonly WarningCode[] = [
  "infeasible_exceeds_lifespan",
  "infeasible_no_available_workforce",
];

const TONES: Record<"warning" | "positive" | "neutral", string> = {
  warning:
    "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100",
  positive:
    "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100",
  neutral:
    "border-zinc-300 bg-zinc-50 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50",
};

function toneOf(band: RatingBand): keyof typeof TONES {
  if (band === "critical") return "warning";
  if (band === "target_gs" || band === "beyond_target") return "positive";
  return "neutral";
}

function Metric({
  label,
  testId,
  note,
  children,
}: {
  label: string;
  testId: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-zinc-600 dark:text-zinc-400">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold" data-testid={testId}>
        {children}
      </dd>
      {note ? (
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          {note}
        </p>
      ) : null}
    </div>
  );
}

function Fold({
  title,
  open,
  children,
}: {
  title: string;
  open: boolean;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      className="border-t border-zinc-200 dark:border-zinc-800"
    >
      <summary className="flex min-h-10 cursor-pointer items-center font-medium sm:min-h-0 sm:py-2">
        {title}
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}

export function ResultsPanel({
  result,
  research,
}: {
  result: SimulationResult;
  research: boolean;
}) {
  const t = useTranslations("simulation");
  const format = useFormatter();
  const num = (n: number, digits = 1) =>
    format.number(n, { maximumFractionDigits: digits });
  const years = (n: number) => t("page.values.years", { value: num(n) });
  const people = (n: number) => t("page.values.people", { value: num(n, 0) });

  const { periods, workforce } = result;
  const feasible = result.status === "ok";
  const tone = TONES[toneOf(result.rating)];

  const warningText = (code: WarningCode, params: Record<string, number>) =>
    t(
      `warnings.${code}`,
      Object.fromEntries(
        Object.entries(params).map(([key, value]) => [key, num(value, 2)]),
      ),
    );
  const infeasible = result.warnings.filter((w) =>
    INFEASIBLE_CODES.includes(w.code),
  );
  const warnings = result.warnings.filter(
    (w) => !INFEASIBLE_CODES.includes(w.code),
  );

  return (
    <div className="grid gap-6" data-testid="results">
      {feasible && periods.necessaryWork !== null ? (
        <section className="grid gap-4">
          <div>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {t("terms.necessaryWork")}
            </p>
            <p
              className="text-4xl font-semibold tracking-tight"
              data-testid="necessary-work"
            >
              {years(periods.necessaryWork)}
            </p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-3">
            {periods.workFree !== null ? (
              <Metric label={t("terms.workFreePeriod")} testId="work-free">
                {years(periods.workFree)}
              </Metric>
            ) : null}
            {periods.endAge !== null ? (
              <Metric label={t("page.result.endAge")} testId="end-age">
                {num(periods.endAge)}
              </Metric>
            ) : null}
            {periods.freeLifeShare !== null ? (
              <Metric label={t("page.result.freeShare")} testId="free-share">
                {format.number(periods.freeLifeShare, {
                  style: "percent",
                  maximumFractionDigits: 1,
                })}
              </Metric>
            ) : null}
          </dl>
        </section>
      ) : (
        <section
          className="rounded border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
          data-testid="infeasible"
        >
          <h3 className="text-lg font-semibold">
            {t("page.result.infeasibleHeading")}
          </h3>
          <p className="mt-1 text-sm">{t("page.result.infeasibleIntro")}</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {infeasible.map((w) => (
              <li key={w.code}>{warningText(w.code, w.params)}</li>
            ))}
          </ul>
        </section>
      )}

      <section className={`rounded border p-3 ${tone}`} data-testid="rating">
        <p className="text-sm">{t("page.result.rating")}</p>
        <p className="font-semibold">{t(`ratings.${result.rating}.name`)}</p>
        <p className="text-sm">{t(`ratings.${result.rating}.description`)}</p>
      </section>

      <section>
        <h3 className="font-semibold">{t("page.result.workforceHeading")}</h3>
        <dl className="mt-2 grid gap-4 sm:grid-cols-3">
          <Metric
            label={t("page.result.fte")}
            testId="fte"
            note={t("page.result.fteNote")}
          >
            {num(workforce.requiredFte, 0)}
          </Metric>
          <Metric
            label={t("page.result.headcount")}
            testId="people-required"
            note={
              workforce.peopleRequired === null
                ? undefined
                : t("page.result.headcountNote")
            }
          >
            {workforce.peopleRequired === null
              ? t("page.result.headcountUnavailable")
              : people(workforce.peopleRequired)}
          </Metric>
          <Metric
            label={t("page.result.cohort")}
            testId="annual-cohort"
            note={t("page.result.cohortNote")}
          >
            {people(workforce.annualCohort)}
          </Metric>
        </dl>
      </section>

      <SectorWorkforceBlock result={result} />

      {feasible && periods.lifeCycle.length > 0 ? (
        <section data-testid="life-cycle">
          <h3 className="mb-2 font-semibold">
            {t("page.result.lifeCycleHeading")}
          </h3>
          <LifeCycleBar segments={periods.lifeCycle} />
        </section>
      ) : null}

      <section>
        <h3 className="mb-2 font-semibold">
          {t("page.result.populationHeading")}
        </h3>
        <PopulationSplitBar split={result.population} />
      </section>

      <section data-testid="warnings">
        <h3 className="mb-2 font-semibold">
          {t("page.result.warningsHeading")}
        </h3>
        <ul className="grid gap-2 text-sm">
          {warnings.map((w) => (
            <li
              key={w.code}
              className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
            >
              {warningText(w.code, w.params)}
            </li>
          ))}
        </ul>
      </section>

      <p
        className="rounded border border-zinc-300 p-3 text-sm font-medium dark:border-zinc-700"
        data-testid="no-proof"
      >
        {t("limitations.no_proof_of_feasibility")}
      </p>

      <section data-testid="unavailable">
        <h3 className="font-semibold">{t("page.result.unavailableHeading")}</h3>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {t("page.result.unavailableNote")}
        </p>
        <ul className="mt-2 grid gap-2 text-sm">
          {result.unavailable.map((item) => (
            <li
              key={item.id}
              className="rounded border border-dashed border-zinc-300 p-2 dark:border-zinc-700"
            >
              <span className="font-medium">{t(`unavailable.${item.id}`)}</span>
              {" — "}
              <span className="text-zinc-600 dark:text-zinc-400">
                {t(`unavailableReasons.${item.reasonCode}`)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div>
        <Fold
          key={`assumptions-${research}`}
          title={t("page.result.assumptionsHeading")}
          open={research}
        >
          <ul className="list-disc pl-5 text-sm">
            {result.assumptions.map((id) => (
              <li key={id}>{t(`assumptions.${id}`)}</li>
            ))}
          </ul>
        </Fold>
        <Fold title={t("page.result.limitationsHeading")} open={false}>
          <ul className="list-disc pl-5 text-sm">
            {result.limitations.map((id) => (
              <li key={id}>{t(`limitations.${id}`)}</li>
            ))}
          </ul>
        </Fold>
      </div>

      <p
        className="text-xs text-zinc-500 dark:text-zinc-400"
        data-testid="versions"
      >
        {t("page.versions", {
          model: result.modelVersion,
          registry: result.registryVersion,
        })}
      </p>
    </div>
  );
}
