"use client";

import { useFormatter, useTranslations } from "next-intl";
import {
  splitPopulation,
  type PopulationSplit,
} from "@/lib/simulation/population";
import type { InputValue } from "@/lib/simulation/types";

// Age-structure diagram (spec 0024): a stacked bar of children / working age /
// 65+ with percentages and head-counts. Informational only in v0.1.

const GROUPS = [
  { key: "children", swatch: "bg-sky-400" },
  { key: "workingAge", swatch: "bg-indigo-500" },
  { key: "elderly", swatch: "bg-amber-400" },
] as const;

/** The diagram for an already computed split (also used in the results). */
export function PopulationSplitBar({ split }: { split: PopulationSplit }) {
  const t = useTranslations("simulation.page.age");
  const format = useFormatter();
  const percent = (value: number) =>
    format.number(value / 100, {
      style: "percent",
      maximumFractionDigits: 1,
    });
  const people = (count: number) => t("item", { count: format.number(count) });

  const summary = t("summary", {
    children: `${percent(split.sharesPercent.children)}, ${people(split.children)}`,
    workingAge: `${percent(split.sharesPercent.workingAge)}, ${people(split.workingAge)}`,
    elderly: `${percent(split.sharesPercent.elderly)}, ${people(split.elderly)}`,
  });

  return (
    <div>
      <div
        role="img"
        aria-label={summary}
        className="flex h-6 w-full overflow-hidden rounded border border-zinc-300 dark:border-zinc-700"
      >
        {GROUPS.map(({ key, swatch }) => (
          <div
            key={key}
            className={swatch}
            style={{ width: `${split.sharesPercent[key]}%` }}
          />
        ))}
      </div>
      <ul className="mt-2 grid gap-1 text-sm">
        {GROUPS.map(({ key, swatch }) => (
          <li key={key} className="flex items-start gap-2">
            <span
              aria-hidden="true"
              className={`mt-1 inline-block h-3 w-3 shrink-0 rounded-sm ${swatch}`}
            />
            <span className="min-w-0">
              <span className="font-medium">{t(key)}</span>
              {": "}
              {percent(split.sharesPercent[key])}
              {", "}
              {people(split[key])}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Split = { total: number; children: number; elderly: number };

/** The three inputs of the diagram, or null when any is not a valid number. */
function splitInputs(values: Record<string, InputValue>): Split | null {
  const total = values["demography.population_total"];
  const children = values["demography.children_share"];
  const elderly = values["demography.elderly_share"];
  if (
    typeof total === "number" &&
    typeof children === "number" &&
    typeof elderly === "number" &&
    Number.isInteger(total) &&
    total > 0 &&
    Number.isFinite(children) &&
    Number.isFinite(elderly) &&
    children >= 0 &&
    elderly >= 0 &&
    children + elderly <= 100
  ) {
    return { total, children, elderly };
  }
  return null;
}

/** The diagram inside the Population section, from the current form values. */
export function AgeStructure({
  values,
}: {
  values: Record<string, InputValue>;
}) {
  const t = useTranslations("simulation.page.age");
  const split = splitInputs(values);
  return (
    <div className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-800">
      <h4 className="font-medium text-zinc-900 dark:text-zinc-50">
        {t("heading")}
      </h4>
      <p className="mt-1 mb-2 text-sm text-zinc-600 dark:text-zinc-400">
        {t("note")}
      </p>
      {split ? (
        <PopulationSplitBar
          split={splitPopulation(split.total, split.children, split.elderly)}
        />
      ) : (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {t("invalid")}
        </p>
      )}
    </div>
  );
}
