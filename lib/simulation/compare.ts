// Scenario comparison (spec 0026): a pure presentation of results that were
// already calculated. Nothing is recalculated, ranked or scored, and there is
// no "best" scenario: the function only lines the items up and subtracts the
// first one (the baseline) from the others. Pure TypeScript: no React, no
// database, no clock, no randomness.
import type { SimulationResult } from "./engine";
import { SECTOR_IDS, type SectorId } from "./datasets/sectors";
import {
  PARAMETERS,
  isParameterActive,
  type SimulationInput,
} from "./registry";
import type { InputValue, RatingBand, SimulationWarning } from "./types";

/** The most scenarios one comparison can hold; the UI shares this limit. */
export const MAX_COMPARED_SCENARIOS = 4;
export const MIN_COMPARED_SCENARIOS = 2;

export type CompareItem = {
  /** Unique within one comparison. */
  key: string;
  label: string;
  input: SimulationInput;
  result: SimulationResult;
  modelVersion: string;
  registryVersion: string;
  datasetVersion: string;
};

/** The numeric headline results, in display order. */
export const NUMERIC_RESULT_IDS = [
  "necessaryWork",
  "workFree",
  "endAge",
  "freeLifeShare",
  "requiredFte",
  "peopleRequired",
  "annualCohort",
] as const;

export type NumericResultId = (typeof NUMERIC_RESULT_IDS)[number];

export type ParameterRow = {
  /** Registry parameter id. */
  id: string;
  /** One value per item, in item order (a number, or an option id). */
  values: InputValue[];
  /**
   * Per item: false when the parameter does not apply to it (for example the
   * manual percentage of an `auto` scenario). Such a value is shown but is
   * not counted when deciding whether the row differs.
   */
  used: boolean[];
  /** True when the values that are used are not all equal. */
  differs: boolean;
};

/** Required FTE of one sector per item, `null` where there is no value. */
export type SectorRow = {
  id: SectorId;
  values: (number | null)[];
  /** Item value minus the baseline value; null when either side is null. */
  deltas: (number | null)[];
};

export type ResultRow =
  | {
      id: NumericResultId;
      /** `null` = the model could not calculate it; never turned into 0. */
      values: (number | null)[];
    }
  | { id: "rating"; values: RatingBand[] };

export type Comparison = {
  items: {
    key: string;
    label: string;
    status: SimulationResult["status"];
  }[];
  /** Active registry parameters, in registry order. */
  parameters: ParameterRow[];
  results: ResultRow[];
  /**
   * The workforce by sector (spec 0031): present only when at least one item
   * was calculated in `auto` mode; items without it show `null`.
   */
  sectors: SectorRow[] | null;
  /**
   * Per numeric result: item value minus the baseline (first item) value, in
   * item order. `null` when either side is `null`. A shorter period is
   * negative.
   */
  deltas: Record<NumericResultId, (number | null)[]>;
  /** True when model, registry or dataset versions are not all the same. */
  versionsDiffer: boolean;
  /** The warnings of each item, passed through. */
  warnings: SimulationWarning[][];
};

export type CompareError =
  | { code: "too_few_items" }
  | { code: "too_many_items" }
  | { code: "duplicate_keys"; keys: string[] };

export type CompareOutcome =
  { ok: true; comparison: Comparison } | { ok: false; error: CompareError };

/**
 * The value of one headline result for one item. A scenario that is
 * infeasible has no necessary-work period to show: the results panel hides it
 * too, so it is `null` here, not the uncapped number the engine keeps.
 */
function numericValue(item: CompareItem, id: NumericResultId): number | null {
  const { result } = item;
  switch (id) {
    case "necessaryWork":
      return result.status === "ok" ? result.periods.necessaryWork : null;
    case "workFree":
      return result.periods.workFree;
    case "endAge":
      return result.periods.endAge;
    case "freeLifeShare":
      return result.periods.freeLifeShare;
    case "requiredFte":
      return result.workforce.requiredFte;
    case "peopleRequired":
      return result.workforce.peopleRequired;
    case "annualCohort":
      return result.workforce.annualCohort;
  }
}

function duplicates(keys: string[]): string[] {
  return keys.filter((key, index) => keys.indexOf(key) !== index);
}

export function compareScenarios(
  items: readonly CompareItem[],
): CompareOutcome {
  if (items.length < MIN_COMPARED_SCENARIOS) {
    return { ok: false, error: { code: "too_few_items" } };
  }
  if (items.length > MAX_COMPARED_SCENARIOS) {
    return { ok: false, error: { code: "too_many_items" } };
  }
  const repeated = duplicates(items.map((item) => item.key));
  if (repeated.length > 0) {
    return { ok: false, error: { code: "duplicate_keys", keys: repeated } };
  }

  const parameters: ParameterRow[] = PARAMETERS.filter((p) => p.active).map(
    (p) => {
      const values = items.map(
        (item) => item.input[p.id as keyof SimulationInput],
      );
      const used = items.map((item) => isParameterActive(p, item.input));
      // An unused value counts as "no value" so it never makes a row differ.
      const effective = values.map((value, i) => (used[i] ? value : null));
      return {
        id: p.id,
        values,
        used,
        differs: effective.some((value) => value !== effective[0]),
      };
    },
  );

  const numeric = NUMERIC_RESULT_IDS.map((id) => ({
    id,
    values: items.map((item) => numericValue(item, id)),
  }));
  const deltas = Object.fromEntries(
    numeric.map(({ id, values }) => [
      id,
      values.map((value) =>
        value === null || values[0] === null ? null : value - values[0],
      ),
    ]),
  ) as Record<NumericResultId, (number | null)[]>;

  const withSectors = items.some((item) => item.result.workforce.bySector);
  const sectors: SectorRow[] | null = withSectors
    ? SECTOR_IDS.map((id) => {
        const values = items.map(
          (item) =>
            item.result.workforce.bySector?.find((row) => row.id === id)
              ?.requiredFte ?? null,
        );
        return {
          id,
          values,
          deltas: values.map((value) =>
            value === null || values[0] === null ? null : value - values[0],
          ),
        };
      })
    : null;

  const same = (pick: (item: CompareItem) => string) =>
    items.every((item) => pick(item) === pick(items[0]));

  return {
    ok: true,
    comparison: {
      items: items.map((item) => ({
        key: item.key,
        label: item.label,
        status: item.result.status,
      })),
      parameters,
      results: [
        ...numeric,
        { id: "rating", values: items.map((item) => item.result.rating) },
      ],
      sectors,
      deltas,
      versionsDiffer: !(
        same((item) => item.modelVersion) &&
        same((item) => item.registryVersion) &&
        same((item) => item.datasetVersion)
      ),
      warnings: items.map((item) => item.result.warnings),
    },
  };
}
