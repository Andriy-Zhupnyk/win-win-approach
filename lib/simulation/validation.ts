// Input validation for the simulation. Bad user input never throws: it is
// reported as a typed list of errors with stable codes. The server calls this
// in spec 0025 before saving or running anything.
import {
  PARAMETERS,
  defaultInput,
  getParameter,
  isChoice,
  isParameterActive,
  type ParamId,
  type SimulationInput,
} from "./registry";
import type {
  ConflictRule,
  InputValue,
  NumericParameterDef,
  ParameterDef,
  ValidationError,
} from "./types";

export type ResolveResult =
  | { ok: true; input: SimulationInput; defaulted: ParamId[] }
  | { ok: false; errors: ValidationError[]; defaulted: ParamId[] };

// How far (in units of `step`) a value may sit from a step multiple. Only
// absorbs floating-point noise such as (0.3 - 0.1) / 0.1 = 2.0000000000000004.
const STEP_TOLERANCE = 1e-6;

function isOnStep(value: number, def: NumericParameterDef): boolean {
  const steps = (value - def.min) / def.step;
  return Math.abs(steps - Math.round(steps)) <= STEP_TOLERANCE;
}

function checkValue(def: ParameterDef, value: unknown): ValidationError | null {
  if (isChoice(def)) {
    // A choice is an option id: a wrong type is as invalid as an unknown id.
    const known =
      typeof value === "string" && def.options.some((o) => o.id === value);
    return known ? null : { code: "invalid_option", ids: [def.id] };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { code: "not_a_number", ids: [def.id] };
  }
  if (value < def.min) return { code: "below_min", ids: [def.id] };
  if (value > def.max) return { code: "above_max", ids: [def.id] };
  if (!isOnStep(value, def)) return { code: "off_step", ids: [def.id] };
  return null;
}

type Conflict = {
  rule: ConflictRule;
  ids: ParamId[];
  /** True when the combination is invalid. */
  violated: (v: SimulationInput) => boolean;
};

const CONFLICTS: readonly Conflict[] = [
  {
    // Working-age share is the remainder, so the three shares sum to 100 %.
    rule: "population_shares_exceed_100",
    ids: ["demography.children_share", "demography.elderly_share"],
    violated: (v) =>
      v["demography.children_share"] + v["demography.elderly_share"] > 100,
  },
  {
    rule: "working_start_age_not_below_life_expectancy",
    ids: ["demography.working_start_age", "demography.life_expectancy"],
    violated: (v) =>
      v["demography.working_start_age"] >= v["demography.life_expectancy"],
  },
  {
    rule: "upper_working_age_not_above_start_age",
    ids: ["labor.upper_working_age_reference", "demography.working_start_age"],
    violated: (v) =>
      v["labor.upper_working_age_reference"] <=
      v["demography.working_start_age"],
  },
];

/**
 * Fills missing ids (`undefined`) with registry defaults, reporting which
 * were defaulted, then validates everything. Errors come in registry order,
 * unknown ids (sorted) after them, cross-field conflicts last.
 */
export function resolveInput(partial: Record<string, unknown>): ResolveResult {
  const defaults = defaultInput();
  const values: Record<string, unknown> = {};
  const defaulted: ParamId[] = [];
  const errors: ValidationError[] = [];

  for (const def of PARAMETERS) {
    const given = partial[def.id];
    if (given === undefined) {
      values[def.id] = def.default;
      defaulted.push(def.id as ParamId);
      continue;
    }
    values[def.id] = given;
  }

  // A parameter whose `dependsOn` condition is false is hidden and ignored:
  // an invalid value in it is replaced by the default instead of reported,
  // because the user cannot see or fix it.
  for (const def of PARAMETERS) {
    if (partial[def.id] === undefined) continue;
    const error = checkValue(def, values[def.id]);
    if (!error) continue;
    if (isParameterActive(def, values as Record<string, InputValue>)) {
      errors.push(error);
    } else {
      values[def.id] = def.default;
    }
  }

  const unknownIds = Object.keys(partial)
    .filter((id) => getParameter(id) === undefined)
    .sort();
  for (const id of unknownIds) {
    errors.push({ code: "unknown_parameter", ids: [id] });
  }

  // Conflicts are only meaningful when every involved value is a real number.
  const numeric = { ...defaults, ...values } as SimulationInput;
  for (const conflict of CONFLICTS) {
    const involvedAreNumbers = conflict.ids.every(
      (id) => typeof values[id] === "number" && Number.isFinite(values[id]),
    );
    if (involvedAreNumbers && conflict.violated(numeric)) {
      errors.push({
        code: "conflict",
        ids: [...conflict.ids],
        rule: conflict.rule,
      });
    }
  }

  if (errors.length > 0) return { ok: false, errors, defaulted };
  return { ok: true, input: numeric, defaulted };
}
