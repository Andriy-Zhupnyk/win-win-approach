// Pure export of a displayed simulation run (spec 0025): JSON and CSV text
// built in the browser. No UI strings: keys and ids are stable English
// identifiers, so no translation is involved.
import type { SimulationResult } from "./engine";
import { SECTOR_IDS } from "./datasets/sectors";
import { PARAMETERS, type SimulationInput } from "./registry";

export type ExportRun = {
  /** Name of the loaded scenario, if one is loaded. */
  name: string | null;
  input: SimulationInput;
  result: SimulationResult;
  datasetVersion: string;
};

/** The common shape of both formats; versions come from the result itself. */
function toDocument(run: ExportRun) {
  return {
    name: run.name,
    modelVersion: run.result.modelVersion,
    registryVersion: run.result.registryVersion,
    datasetVersion: run.datasetVersion,
    // Registry order, so the key order never depends on how it was built.
    input: Object.fromEntries(
      PARAMETERS.map((p) => [p.id, run.input[p.id as keyof SimulationInput]]),
    ),
    result: run.result,
  };
}

export function toJson(run: ExportRun): string {
  return JSON.stringify(toDocument(run), null, 2);
}

/** Characters that make a spreadsheet read a cell as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** Prefixes a risky free-text cell with `'` so it stays text. */
export function neutralizeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function cell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const text = (value: number | string | null): string =>
  value === null ? "" : String(value);

/**
 * The workforce-by-sector rows of an `auto` result: the reference country and
 * the FTE and gap to the target period of every sector. Empty in `manual`
 * mode. A sector without reference data has an empty value, never 0.
 */
function sectorRows(
  result: SimulationResult,
): [string, string, number | string | null][] {
  const { bySector, shortageFte } = result.workforce;
  if (!bySector || !result.reference) return [];
  return [
    ["result", "reference_country", result.reference.country],
    ["result", "shortage_fte", shortageFte],
    ...SECTOR_IDS.flatMap((id): [string, string, number | null][] => {
      const row = bySector.find((r) => r.id === id);
      return [
        ["result", `sector_fte.${id}`, row?.requiredFte ?? null],
        ["result", `sector_shortage_fte.${id}`, row?.shortageFte ?? null],
      ];
    }),
  ];
}

/**
 * CSV with header `section,id,value`: metadata, one row per registry
 * parameter, then the headline results. Numbers are written unrounded.
 */
export function toCsv(run: ExportRun): string {
  const { result } = run;
  const rows: [string, string, number | string | null][] = [
    [
      "meta",
      "scenario_name",
      run.name === null ? "" : neutralizeFormula(run.name),
    ],
    ["meta", "model_version", result.modelVersion],
    ["meta", "registry_version", result.registryVersion],
    ["meta", "dataset_version", run.datasetVersion],
    ...PARAMETERS.map((p): [string, string, number | string] => [
      "input",
      p.id,
      run.input[p.id as keyof SimulationInput],
    ]),
    ["result", "status", result.status],
    ["result", "rating", result.rating],
    ["result", "necessary_work_years", result.periods.necessaryWork],
    ["result", "end_age", result.periods.endAge],
    ["result", "work_free_years", result.periods.workFree],
    ["result", "free_life_share", result.periods.freeLifeShare],
    ["result", "required_fte", result.workforce.requiredFte],
    ["result", "people_required", result.workforce.peopleRequired],
    ["result", "annual_cohort", result.workforce.annualCohort],
    ...sectorRows(result),
  ];
  const lines = [
    "section,id,value",
    ...rows.map(([section, id, value]) =>
      [section, id, cell(text(value))].join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}

/** File name from a scenario name: lower-case letters and digits, dashes. */
export function exportFileName(name: string | null, extension: string): string {
  const slug = (name ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return `${slug || "simulation"}.${extension}`;
}
