"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { loadScenario } from "@/app/[locale]/simulation/actions";
import type { ScenarioSummary } from "@/lib/simulation-scenarios";
import type { SimulationResult } from "@/lib/simulation/engine";
import {
  MAX_COMPARED_SCENARIOS,
  MIN_COMPARED_SCENARIOS,
  type CompareItem,
} from "@/lib/simulation/compare";
import type { SimulationInput } from "@/lib/simulation/registry";

// Choosing what to compare (spec 0026): a checkbox per saved scenario, an
// option for the result on screen, and the "Compare selected" button. The
// stored input and result of every selected scenario are fetched with the
// existing `loadScenario` action (it only returns the caller's own); if any
// fetch fails nothing is compared. Nothing is recalculated or written.

/** The result on screen, with the input it was calculated from. */
export type CurrentRun = {
  input: SimulationInput;
  result: SimulationResult;
  datasetVersion: string;
};

const CURRENT_KEY = "current-result";

export function useCompareSelection({
  scenarios,
  current,
  onCompare,
}: {
  scenarios: ScenarioSummary[];
  current: CurrentRun | null;
  /** The loaded items; `null` closes a comparison that is open. */
  onCompare: (items: CompareItem[] | null) => void;
}) {
  const t = useTranslations("simulation.page.compare");
  const [selected, setSelected] = useState<string[]>([]);
  const [includeCurrent, setIncludeCurrent] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // A scenario deleted since it was ticked drops out of the selection.
  const chosen = selected.filter((id) => scenarios.some((s) => s.id === id));
  const useCurrent = includeCurrent && current !== null;
  const count = chosen.length + (useCurrent ? 1 : 0);

  const limit = () => setMessage(t("limit", { max: MAX_COMPARED_SCENARIOS }));

  function toggle(id: string, checked: boolean) {
    setMessage(null);
    if (!checked) {
      setSelected(chosen.filter((item) => item !== id));
    } else if (count >= MAX_COMPARED_SCENARIOS) {
      limit();
    } else {
      setSelected([...chosen, id]);
    }
  }

  function toggleCurrent(checked: boolean) {
    setMessage(null);
    if (checked && count >= MAX_COMPARED_SCENARIOS) limit();
    else setIncludeCurrent(checked);
  }

  async function compare() {
    onCompare(null);
    setMessage(null);
    setComparing(true);
    try {
      const items: CompareItem[] = [];
      const loaded = await Promise.all(
        chosen.map((id) => loadScenario({ id })),
      );
      for (const result of loaded) {
        if (!result.ok) {
          setMessage(
            t(
              result.error === "not_found"
                ? "errors.not_found"
                : "errors.failed",
            ),
          );
          return;
        }
        const { scenario } = result;
        items.push({
          key: scenario.id,
          label: scenario.name,
          input: scenario.input,
          result: scenario.result,
          modelVersion: scenario.modelVersion,
          registryVersion: scenario.registryVersion,
          datasetVersion: scenario.datasetVersion,
        });
      }
      if (useCurrent && current) {
        items.push({
          key: CURRENT_KEY,
          label: t("currentLabel"),
          input: current.input,
          result: current.result,
          modelVersion: current.result.modelVersion,
          registryVersion: current.result.registryVersion,
          datasetVersion: current.datasetVersion,
        });
      }
      onCompare(items);
    } catch {
      setMessage(t("errors.failed"));
    } finally {
      setComparing(false);
    }
  }

  return {
    chosen,
    count,
    includeCurrent: useCurrent,
    hasCurrent: current !== null,
    comparing,
    message,
    toggle,
    toggleCurrent,
    compare,
  };
}

export type CompareSelection = ReturnType<typeof useCompareSelection>;

const SECONDARY =
  "inline-flex min-h-10 items-center justify-center rounded border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-900 disabled:opacity-60 sm:min-h-0 dark:border-zinc-700 dark:text-zinc-50";

/** The "Compare" checkbox of one saved scenario. */
export function CompareCheckbox({
  selection,
  scenario,
  disabled,
}: {
  selection: CompareSelection;
  scenario: ScenarioSummary;
  disabled: boolean;
}) {
  const t = useTranslations("simulation.page");
  return (
    <label className="mt-2 flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
      <input
        type="checkbox"
        className="size-5 sm:size-4"
        checked={selection.chosen.includes(scenario.id)}
        disabled={disabled}
        aria-label={t("scenarios.rowLabel", {
          action: t("compare.select"),
          name: scenario.name,
        })}
        onChange={(e) => selection.toggle(scenario.id, e.target.checked)}
      />
      {t("compare.select")}
    </label>
  );
}

export function CompareControls({
  selection,
}: {
  selection: CompareSelection;
}) {
  const t = useTranslations("simulation.page.compare");
  const id = useId();
  const ready =
    selection.count >= MIN_COMPARED_SCENARIOS &&
    selection.count <= MAX_COMPARED_SCENARIOS;

  return (
    <div
      className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800"
      data-testid="compare-controls"
    >
      <p id={`${id}-hint`} className="text-sm text-zinc-600 dark:text-zinc-400">
        {t("hint", {
          min: MIN_COMPARED_SCENARIOS,
          max: MAX_COMPARED_SCENARIOS,
        })}
      </p>
      {selection.hasCurrent ? (
        <label className="mt-2 flex min-h-10 items-center gap-2 text-sm sm:min-h-0">
          <input
            type="checkbox"
            className="size-5 sm:size-4"
            checked={selection.includeCurrent}
            onChange={(e) => selection.toggleCurrent(e.target.checked)}
          />
          {t("includeCurrent")}
        </label>
      ) : null}
      <div className="mt-2">
        <button
          type="button"
          className={SECONDARY}
          disabled={!ready || selection.comparing}
          aria-describedby={`${id}-hint`}
          onClick={() => void selection.compare()}
        >
          {t("button")}
        </button>
      </div>
      <div
        role="status"
        className="mt-2 text-sm empty:hidden"
        data-testid="compare-status"
      >
        {selection.message ? (
          <p className="font-medium text-red-700 dark:text-red-300">
            {selection.message}
          </p>
        ) : null}
      </div>
    </div>
  );
}
