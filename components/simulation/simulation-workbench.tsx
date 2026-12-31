"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useRef, useState, type ReactNode } from "react";
import { AgeStructure } from "@/components/simulation/age-structure";
import {
  MODES,
  modeShowing,
  type SimulationMode,
} from "@/components/simulation/modes";
import { ComparisonView } from "@/components/simulation/compare-view";
import { ParameterSections } from "@/components/simulation/parameter-sections";
import { downloadText } from "@/components/simulation/download";
import { ResultsPanel } from "@/components/simulation/results-panel";
import { ScenariosPanel } from "@/components/simulation/scenarios-panel";
import type {
  ScenarioSummary,
  SharedScenario,
  StoredScenario,
} from "@/lib/simulation-scenarios";
import type { CompareItem } from "@/lib/simulation/compare";
import { runSimulation, type SimulationResult } from "@/lib/simulation/engine";
import {
  datasetVersionOf,
  outdatedDatasets,
} from "@/lib/simulation/dataset-version";
import { exportFileName, toCsv, toJson } from "@/lib/simulation/export";
import {
  PARAMETERS,
  SECTIONS,
  defaultInput,
  getParameter,
  isChoice,
  isParameterActive,
  paramNameKey,
  type SimulationInput,
} from "@/lib/simulation/registry";
import {
  TEMPLATES,
  matchTemplate,
  templateInput,
} from "@/lib/simulation/templates";
import type { InputValue, ValidationError } from "@/lib/simulation/types";
import { resolveInput } from "@/lib/simulation/validation";
import { MODEL_VERSION, REGISTRY_VERSION } from "@/lib/simulation/version";

// The whole Simulation page state (spec 0024), in the browser: current values,
// the last result together with the exact input it was computed from, and the
// validation errors of the last failed run. The engine functions are pure, so
// they run right here; the template id never reaches them. Saving (spec 0025)
// is optional: for a logged-in viewer the scenarios panel stores scenarios
// through Server Actions, and a loaded scenario shows its stored result.

type LastRun = {
  input: SimulationInput;
  result: SimulationResult;
  /** The dataset version the displayed result was calculated with. */
  datasetVersion: string;
};

export type SimulationWorkbenchProps = {
  loggedIn?: boolean;
  scenarios?: ScenarioSummary[];
  /** A scenario opened from a share link; never tied to the viewer's own. */
  sharedScenario?: SharedScenario | null;
  /** The viewer's scenarios could not be read: no panel, a notice instead. */
  scenariosUnavailable?: boolean;
  /** `?shared=` was given but the database could not be read right now. */
  sharedUnavailable?: boolean;
  /** Shown to visitors instead of the scenarios panel. */
  loginPrompt?: ReactNode;
};

const BUTTON =
  "inline-flex min-h-10 items-center justify-center rounded px-4 py-2 text-sm font-medium sm:min-h-0";
const FIELD =
  "min-h-10 w-full rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-900 sm:min-h-0 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

export function SimulationWorkbench({
  loggedIn = false,
  scenarios = [],
  sharedScenario = null,
  scenariosUnavailable = false,
  sharedUnavailable = false,
  loginPrompt = null,
}: SimulationWorkbenchProps = {}) {
  const t = useTranslations();
  const format = useFormatter();
  const formId = useId();

  const [values, setValues] = useState<Record<string, InputValue>>(() => ({
    ...defaultInput(),
    ...sharedScenario?.input,
  }));
  const [mode, setMode] = useState<SimulationMode>("basic");
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [last, setLast] = useState<LastRun | null>(() =>
    sharedScenario
      ? {
          input: sharedScenario.input,
          result: sharedScenario.result,
          datasetVersion: sharedScenario.datasetVersion,
        }
      : null,
  );
  // The open comparison (spec 0026). Opening it mounts the view, which moves
  // the focus to its heading.
  const [comparison, setComparison] = useState<CompareItem[] | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  // Name of the loaded, saved or shared-link scenario, for the export.
  const [scenarioName, setScenarioName] = useState<string | null>(
    sharedScenario?.name ?? null,
  );

  const num = (n: number) => format.number(n, { maximumFractionDigits: 2 });

  const message = (error: ValidationError): string => {
    const id = error.ids[0];
    const found = getParameter(id);
    // Only numeric parameters have a range and a step to report.
    const def = found && !isChoice(found) ? found : undefined;
    switch (error.code) {
      case "conflict":
        return t(`simulation.page.errors.conflicts.${error.rule}`);
      case "unknown_parameter":
        return t("simulation.page.errors.unknown_parameter", { id });
      case "below_min":
        return t("simulation.page.errors.below_min", {
          min: def ? num(def.min) : "",
        });
      case "above_max":
        return t("simulation.page.errors.above_max", {
          max: def ? num(def.max) : "",
        });
      case "off_step":
        return t("simulation.page.errors.off_step", {
          min: def ? num(def.min) : "",
          step: def ? num(def.step) : "",
        });
      case "invalid_option":
        return t("simulation.page.errors.invalid_option");
      default:
        return t("simulation.page.errors.not_a_number");
    }
  };

  const errorsById: Record<string, string[]> = {};
  for (const error of errors) {
    for (const id of error.ids) {
      (errorsById[id] ??= []).push(message(error));
    }
  }

  function change(id: string, value: InputValue) {
    setValues((current) => ({ ...current, [id]: value }));
    // An edited control no longer has the error it was reported with.
    setErrors((current) => current.filter((e) => !e.ids.includes(id)));
  }

  function showErrors(list: ValidationError[]) {
    setErrors(list);
    // Never leave an error on a control the current mode hides.
    const levels = list
      .flatMap((e) => e.ids)
      .flatMap((id) => {
        const def = getParameter(id);
        return def ? [def.level] : [];
      });
    setMode((current) => {
      const needed = modeShowing(levels);
      return MODES.indexOf(needed) > MODES.indexOf(current) ? needed : current;
    });
  }

  /** Resolves the current values; on failure shows the per-control errors. */
  function validate(): SimulationInput | null {
    const resolved = resolveInput(values);
    if (!resolved.ok) {
      showErrors(resolved.errors);
      return null;
    }
    setErrors([]);
    return resolved.input;
  }

  function run() {
    const input = validate();
    if (!input) return;
    const result = runSimulation(input);
    setLast({
      input,
      result,
      datasetVersion: datasetVersionOf(result.datasets),
    });
  }

  // A saved, updated or loaded scenario: its values and its stored result
  // replace the page state. The stored result is shown as stored.
  function applyStored(scenario: StoredScenario) {
    setValues({ ...defaultInput(), ...scenario.input });
    setErrors([]);
    setLast({
      input: scenario.input,
      result: scenario.result,
      datasetVersion: scenario.datasetVersion,
    });
    setScenarioName(scenario.name);
  }

  function closeComparison() {
    setComparison(null);
    resultsHeading.current?.focus();
  }

  function exportRun(kind: "json" | "csv") {
    if (!last) return;
    const run = { name: scenarioName, ...last };
    if (kind === "json") {
      downloadText(
        exportFileName(scenarioName, "json"),
        "application/json",
        toJson(run),
      );
    } else {
      // The BOM makes spreadsheets read the file as UTF-8.
      downloadText(
        exportFileName(scenarioName, "csv"),
        "text/csv;charset=utf-8",
        `\uFEFF${toCsv(run)}`,
      );
    }
  }

  function reset() {
    setValues({ ...defaultInput() });
    setErrors([]);
  }

  function applyTemplate(id: string) {
    const template = TEMPLATES.find((tpl) => tpl.id === id);
    if (!template) return;
    setValues({ ...templateInput(template) });
    setErrors([]);
  }

  // A parameter that does not apply under the current values cannot make the
  // shown result stale.
  const stale =
    last !== null &&
    !PARAMETERS.filter((p) => isParameterActive(p, values)).every((p) =>
      Object.is(values[p.id], last.input[p.id as keyof SimulationInput]),
    );
  const templateId = matchTemplate(values);
  const otherModel =
    last !== null && last.result.modelVersion !== MODEL_VERSION;
  // A stored result that used an older dataset version (spec 0031).
  const otherDatasets =
    last === null ? null : outdatedDatasets(last.result.datasets);

  return (
    <>
      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">
            {t("simulation.page.settingsHeading")}
          </h2>

          <fieldset className="mt-4 min-w-0">
            <legend className="text-sm font-medium">
              {t("simulation.page.modes.legend")}
            </legend>
            <div className="mt-1 flex w-full overflow-hidden rounded border border-zinc-300 dark:border-zinc-700">
              {MODES.map((m) => (
                <label key={m} className="relative min-w-0 flex-1">
                  <input
                    type="radio"
                    name={`${formId}-mode`}
                    value={m}
                    checked={mode === m}
                    onChange={() => setMode(m)}
                    className="peer sr-only"
                  />
                  <span className="flex min-h-10 cursor-pointer items-center justify-center px-2 text-center text-sm peer-checked:bg-zinc-900 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-blue-600 sm:min-h-0 sm:py-1.5 dark:peer-checked:bg-zinc-100 dark:peer-checked:text-zinc-900">
                    {t(`simulation.page.modes.${m}.name`)}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              {t(`simulation.page.modes.${mode}.description`)}
            </p>
          </fieldset>

          {mode === "research" ? (
            <p
              className="mt-2 text-xs text-zinc-500 dark:text-zinc-400"
              data-testid="research-versions"
            >
              {t("simulation.page.versions", {
                model: MODEL_VERSION,
                registry: REGISTRY_VERSION,
              })}
            </p>
          ) : null}

          <div className="mt-4">
            <label
              htmlFor={`${formId}-template`}
              className="text-sm font-medium"
            >
              {t("simulation.page.templates.label")}
            </label>
            <select
              id={`${formId}-template`}
              className={`${FIELD} mt-1`}
              value={templateId ?? "custom"}
              aria-describedby={`${formId}-template-hint`}
              onChange={(e) => applyTemplate(e.target.value)}
            >
              {TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {t(`simulation.page.templates.${tpl.id}.name`)}
                </option>
              ))}
              {templateId === null ? (
                <option value="custom">
                  {t("simulation.page.templates.custom")}
                </option>
              ) : null}
            </select>
            <p
              id={`${formId}-template-hint`}
              className="mt-1 text-sm text-zinc-600 dark:text-zinc-400"
            >
              {templateId === null
                ? t("simulation.page.templates.hint")
                : `${t(`simulation.page.templates.${templateId}.description`)} ${t("simulation.page.templates.hint")}`}
            </p>
          </div>

          <div className="mt-6">
            <ParameterSections
              sections={SECTIONS}
              parameters={PARAMETERS}
              mode={mode}
              values={values}
              errorsById={errorsById}
              onChange={change}
              extras={{ demography: <AgeStructure values={values} /> }}
            />
          </div>

          <div className="mt-4 grid gap-3 bg-background py-3 lg:sticky lg:bottom-0 lg:max-h-[50vh] lg:overflow-y-auto">
            {errors.length > 0 ? (
              <div
                role="alert"
                className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100"
              >
                <p className="font-medium">
                  {t("simulation.page.errors.summary")}
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {errors.map((error, index) => {
                    const def = getParameter(error.ids[0]);
                    return (
                      <li key={index}>
                        {def && error.code !== "conflict"
                          ? `${t(paramNameKey(def.id))}: `
                          : null}
                        {message(error)}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={run}
                className={`${BUTTON} bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900`}
              >
                {t("simulation.page.actions.run")}
              </button>
              <button
                type="button"
                onClick={reset}
                className={`${BUTTON} border border-zinc-300 text-zinc-900 dark:border-zinc-700 dark:text-zinc-50`}
              >
                {t("simulation.page.actions.reset")}
              </button>
            </div>
          </div>
          {loggedIn && scenariosUnavailable ? (
            <p
              role="status"
              className="mt-6 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
              data-testid="scenarios-unavailable"
            >
              {t("simulation.page.scenarios.unavailableNotice")}
            </p>
          ) : loggedIn ? (
            <ScenariosPanel
              values={values}
              initialScenarios={scenarios}
              initialName={sharedScenario?.name ?? ""}
              validate={() => validate() !== null}
              showErrors={showErrors}
              onStored={applyStored}
              current={last}
              onCompare={setComparison}
            />
          ) : (
            <div className="mt-6">{loginPrompt}</div>
          )}
        </div>

        <section className="min-w-0" aria-labelledby={`${formId}-results`}>
          <h2
            id={`${formId}-results`}
            ref={resultsHeading}
            tabIndex={-1}
            className="text-xl font-semibold outline-none"
          >
            {t("simulation.page.resultsHeading")}
          </h2>
          {loggedIn && last ? (
            <div
              role="group"
              aria-label={t("simulation.page.scenarios.exportHeading")}
              className="mt-3 flex flex-wrap gap-3"
            >
              <button
                type="button"
                onClick={() => exportRun("json")}
                className={`${BUTTON} border border-zinc-300 text-zinc-900 dark:border-zinc-700 dark:text-zinc-50`}
              >
                {t("simulation.page.scenarios.exportJson")}
              </button>
              <button
                type="button"
                onClick={() => exportRun("csv")}
                className={`${BUTTON} border border-zinc-300 text-zinc-900 dark:border-zinc-700 dark:text-zinc-50`}
              >
                {t("simulation.page.scenarios.exportCsv")}
              </button>
            </div>
          ) : null}
          <div role="status" className="mt-3 grid gap-3 empty:hidden">
            {sharedUnavailable ? (
              <p
                className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                data-testid="shared-unavailable-notice"
              >
                {t("simulation.page.scenarios.sharedUnavailable")}
              </p>
            ) : null}
            {sharedScenario ? (
              <p
                className="rounded border border-zinc-300 p-3 text-sm dark:border-zinc-700"
                data-testid="shared-notice"
              >
                {t("simulation.page.scenarios.openedFromLink", {
                  name: sharedScenario.name,
                })}
              </p>
            ) : null}
            {last && (otherModel || otherDatasets) ? (
              <p
                className="rounded border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                data-testid="model-mismatch-notice"
              >
                {otherModel
                  ? t("simulation.page.scenarios.versionMismatch", {
                      stored: last.result.modelVersion,
                      current: MODEL_VERSION,
                    })
                  : null}
                {otherModel && otherDatasets ? " " : null}
                {otherDatasets
                  ? t(
                      "simulation.page.scenarios.datasetMismatch",
                      otherDatasets,
                    )
                  : null}
              </p>
            ) : null}
            {stale ? (
              <p
                className="rounded border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                data-testid="stale-notice"
              >
                {t("simulation.page.stale")}
              </p>
            ) : null}
          </div>
          <div className="mt-4">
            {last ? (
              <ResultsPanel
                result={last.result}
                research={mode === "research"}
              />
            ) : (
              <p
                className="text-zinc-600 dark:text-zinc-400"
                data-testid="empty"
              >
                {t("simulation.page.empty")}
              </p>
            )}
          </div>
        </section>
      </div>
      {comparison ? (
        <ComparisonView items={comparison} onClose={closeComparison} />
      ) : null}
    </>
  );
}
