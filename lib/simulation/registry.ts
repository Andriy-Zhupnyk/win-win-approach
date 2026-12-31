// Central registry of simulation sections and parameters. The UI (spec 0024)
// renders its controls from here; nothing else hard-codes a slider.
//
// No user-facing text lives here. Names and descriptions are translation keys
// derived by convention (see `paramKeyBase`). Order = display order.
//
// A control that changes nothing must not exist: a parameter is added only
// together with a module that reads it, or flagged informational (`affects: []`)
// on purpose. Sections without a calculation are `planned` and stay empty.
import { referenceCountries } from "./datasets/employment-rate";
import type {
  ChoiceParameterDef,
  InputValue,
  ParameterDef,
  SectionDef,
  SectionId,
} from "./types";

/** The 11 configuration sections from the task, in display order. */
export const SECTIONS: readonly SectionDef[] = [
  { id: "demography", status: "active" },
  { id: "natural_resources", status: "planned" },
  { id: "needs", status: "active" },
  { id: "distribution", status: "planned" },
  { id: "production", status: "active" },
  { id: "economy", status: "active" },
  { id: "labor", status: "active" },
  { id: "governance", status: "planned" },
  { id: "climate", status: "planned" },
  { id: "monetary", status: "planned" },
  { id: "transition", status: "planned" },
];

// Shared by every v0.1 parameter: owner's example values, not statistics.
const V01 = {
  scale: "linear",
  sourceType: "assumption",
  calibrationStatus: "uncalibrated",
  active: true,
} as const;

// Shared by the v0.2 parameters: assumptions of this model version.
const V02 = {
  sourceType: "assumption",
  calibrationStatus: "uncalibrated",
  active: true,
  level: "basic",
} as const;

/** The countries present in both ILOSTAT snapshots, as choice options. */
const COUNTRY_OPTIONS = referenceCountries().map((c) => ({
  id: c.code,
  fallbackLabel: c.name,
}));

const DEFINITIONS = [
  {
    ...V01,
    id: "demography.population_total",
    section: "demography",
    control: "number",
    scale: "log",
    unit: "people",
    default: 10_000_000,
    min: 1_000,
    max: 1_000_000_000,
    step: 1,
    level: "basic",
    affects: ["workforce_balance", "sector_workforce"],
  },
  {
    ...V01,
    id: "demography.life_expectancy",
    section: "demography",
    control: "slider",
    unit: "years",
    default: 70,
    min: 50,
    max: 100,
    step: 1,
    level: "basic",
    affects: ["workforce_balance"],
  },
  {
    ...V01,
    id: "demography.working_start_age",
    section: "demography",
    control: "slider",
    unit: "years",
    default: 16,
    min: 16,
    max: 25,
    step: 1,
    level: "basic",
    affects: ["workforce_balance"],
  },
  {
    ...V01,
    id: "demography.children_share",
    section: "demography",
    control: "slider",
    unit: "percent",
    default: 20,
    min: 0,
    max: 50,
    step: 1,
    level: "advanced",
    affects: ["sector_workforce"],
  },
  {
    ...V01,
    id: "demography.elderly_share",
    section: "demography",
    control: "slider",
    unit: "percent",
    default: 15,
    min: 0,
    max: 50,
    step: 1,
    level: "advanced",
    affects: [],
  },
  {
    ...V02,
    id: "labor.fte_source",
    section: "labor",
    control: "segmented",
    default: "auto",
    options: [{ id: "auto" }, { id: "manual" }],
    optionLabels: "keys",
    affects: ["workforce_balance", "sector_workforce"],
  },
  {
    ...V01,
    id: "labor.required_fte_share",
    section: "labor",
    control: "slider",
    unit: "percent_of_population",
    default: 10,
    min: 0.1,
    max: 100,
    step: 0.1,
    level: "basic",
    affects: ["workforce_balance"],
    dependsOn: { id: "labor.fte_source", equals: "manual" },
  },
  {
    ...V01,
    id: "labor.availability",
    section: "labor",
    control: "slider",
    unit: "percent",
    default: 85,
    min: 0,
    max: 100,
    step: 1,
    level: "basic",
    affects: ["workforce_balance", "sector_workforce"],
  },
  {
    ...V01,
    id: "labor.vocational_education_years",
    section: "labor",
    control: "slider",
    unit: "years",
    default: 1.5,
    min: 0,
    max: 5,
    step: 0.1,
    level: "basic",
    affects: ["workforce_balance", "sector_workforce"],
  },
  {
    ...V01,
    id: "labor.target_period_years",
    section: "labor",
    control: "slider",
    unit: "years",
    default: 10,
    min: 5,
    max: 49,
    step: 1,
    level: "basic",
    affects: ["workforce_balance", "sector_workforce"],
  },
  {
    ...V01,
    id: "labor.upper_working_age_reference",
    section: "labor",
    control: "slider",
    unit: "years",
    default: 65,
    min: 50,
    max: 80,
    step: 1,
    level: "advanced",
    affects: ["workforce_balance"],
  },
  {
    ...V02,
    // The data are official (ILOSTAT); choosing the country is an assumption.
    sourceType: "official",
    calibrationStatus: "calibrated",
    id: "economy.reference_country",
    section: "economy",
    control: "select",
    default: "UKR",
    options: COUNTRY_OPTIONS,
    optionLabels: "country",
    affects: ["sector_workforce"],
    dependsOn: { id: "labor.fte_source", equals: "auto" },
  },
  {
    ...V02,
    id: "needs.relative_to_reference",
    section: "needs",
    control: "slider",
    scale: "linear",
    unit: "ratio",
    default: 1,
    min: 0.25,
    max: 2,
    step: 0.05,
    affects: ["sector_workforce"],
    dependsOn: { id: "labor.fte_source", equals: "auto" },
  },
  {
    ...V02,
    // One combined factor for productivity, automation and AI, so their
    // effects are never counted twice (spec 0031).
    id: "production.productivity_relative_to_reference",
    section: "production",
    control: "slider",
    scale: "log",
    unit: "ratio",
    default: 1,
    min: 0.5,
    max: 10,
    step: 0.05,
    affects: ["sector_workforce"],
    dependsOn: { id: "labor.fte_source", equals: "auto" },
  },
] as const satisfies readonly ParameterDef[];

/** Every parameter id, as a union (drives the typed simulation input). */
export type ParamId = (typeof DEFINITIONS)[number]["id"];

/**
 * A complete, validated input: one value per registered parameter, a number
 * for numeric parameters and an option id (string) for choices.
 */
export type SimulationInput = {
  [I in ParamId]: Extract<
    (typeof DEFINITIONS)[number],
    { id: I }
  >["default"] extends string
    ? string
    : number;
};

export const PARAMETERS: readonly ParameterDef[] = DEFINITIONS;

export function isChoice(def: ParameterDef): def is ChoiceParameterDef {
  return def.control === "segmented" || def.control === "select";
}

/**
 * False when the parameter depends on another one that currently has a
 * different value: it is then hidden and does not affect the result.
 */
export function isParameterActive(
  def: ParameterDef,
  values: Readonly<Record<string, InputValue | undefined>>,
): boolean {
  if (!def.dependsOn) return true;
  const other =
    values[def.dependsOn.id] ?? getParameter(def.dependsOn.id)?.default;
  return other === def.dependsOn.equals;
}

export function getParameter(id: string): ParameterDef | undefined {
  return PARAMETERS.find((p) => p.id === id);
}

export function parametersOfSection(section: SectionId): ParameterDef[] {
  return PARAMETERS.filter((p) => p.section === section);
}

/** Registry defaults as a complete input. */
export function defaultInput(): SimulationInput {
  return Object.fromEntries(
    PARAMETERS.map((p) => [p.id, p.default]),
  ) as SimulationInput;
}

// --- Translation keys (by convention, never stored in the registry) ---------

/** `demography.life_expectancy` -> `simulation.params.demography_life_expectancy`. */
export function paramKeyBase(id: string): string {
  return `simulation.params.${id.replaceAll(".", "_")}`;
}
export const paramNameKey = (id: string) => `${paramKeyBase(id)}.name`;
export const paramDescriptionKey = (id: string) =>
  `${paramKeyBase(id)}.description`;

/** Key of one option of a choice parameter. */
export const optionKey = (id: string, optionId: string) =>
  `${paramKeyBase(id)}.options.${optionId}`;

export const sectionKeyBase = (id: SectionId) => `simulation.sections.${id}`;
export const unitKey = (unit: string) => `simulation.units.${unit}`;
