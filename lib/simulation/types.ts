// Shared types for the simulation core. Pure TypeScript: no React, no Prisma,
// no framework imports (enforced by tests/simulation/engine.test.ts).

/** Numeric parameters use a slider or a number input; choices a segmented control or a select. */
export type NumericControl = "slider" | "number";
export type ChoiceControl = "segmented" | "select";
export type ParamControl = NumericControl | ChoiceControl;
export type ParamScale = "linear" | "log";
export type ParamLevel = "basic" | "advanced" | "research";
export type ParamSourceType = "assumption" | "official" | "user";
export type CalibrationStatus = "uncalibrated" | "calibrated";
export type SectionStatus = "active" | "planned";

/** Ids of calculation modules a parameter can feed. */
export type ModuleId = "workforce_balance" | "sector_workforce";

/** The value of one simulation input: a number, or an option id for a choice. */
export type InputValue = number | string;

/** Id of a unit; its label is `simulation.units.<unit>`. */
export type UnitId =
  "people" | "years" | "percent" | "percent_of_population" | "ratio";

/** Shown and used only while the parameter `id` has the value `equals`. */
export type ParameterDependency = { id: string; equals: InputValue };

type ParameterBase = {
  /** Unique, dotted: `<section>.<name>`, e.g. `demography.life_expectancy`. */
  id: string;
  section: SectionId;
  level: ParamLevel;
  sourceType: ParamSourceType;
  calibrationStatus: CalibrationStatus;
  /** Modules that read this parameter. Empty = informational only. */
  affects: readonly ModuleId[];
  active: boolean;
  /** When set, the parameter is hidden and ignored unless the condition holds. */
  dependsOn?: ParameterDependency;
};

/**
 * A numeric parameter. No user-facing text: name, description and help are
 * translation keys derived from `id` (see `paramKeyBase` in registry.ts).
 */
export type NumericParameterDef = ParameterBase & {
  control: NumericControl;
  scale: ParamScale;
  unit: UnitId;
  default: number;
  min: number;
  max: number;
  step: number;
};

/** One option of a choice; its value in the input is `id`. */
export type ChoiceOption = {
  id: string;
  /** English label used when no localized one is available. */
  fallbackLabel?: string;
};

/**
 * A choice among options; the input value is the option id (a string).
 * Option labels are the translation keys `<param key>.options.<id>`, except
 * with `optionLabels: "country"` (ISO alpha-3 ids, names from the locale).
 */
export type ChoiceParameterDef = ParameterBase & {
  control: ChoiceControl;
  default: string;
  options: readonly ChoiceOption[];
  optionLabels: "keys" | "country";
};

export type ParameterDef = NumericParameterDef | ChoiceParameterDef;

export type SectionId =
  | "demography"
  | "natural_resources"
  | "needs"
  | "distribution"
  | "production"
  | "economy"
  | "labor"
  | "governance"
  | "climate"
  | "monetary"
  | "transition";

export type SectionDef = { id: SectionId; status: SectionStatus };

export type ValidationErrorCode =
  | "unknown_parameter"
  | "not_a_number"
  | "invalid_option"
  | "below_min"
  | "above_max"
  | "off_step"
  | "conflict";

/** The cross-field rules checked after the per-parameter ones. */
export type ConflictRule =
  | "population_shares_exceed_100"
  | "working_start_age_not_below_life_expectancy"
  | "upper_working_age_not_above_start_age";

export type ValidationError = {
  code: ValidationErrorCode;
  /** Offending parameter ids (unknown ids are reported as given). */
  ids: string[];
  /** Set only for `conflict`. */
  rule?: ConflictRule;
};

export type RatingBand =
  | "critical"
  | "long"
  | "initial"
  | "intermediate"
  | "high_potential"
  | "target_gs"
  | "beyond_target";

export type WarningCode =
  | "exceeds_reference_period"
  | "target_not_met"
  | "infeasible_exceeds_lifespan"
  | "infeasible_no_available_workforce"
  | "uncalibrated_assumptions"
  | "simplified_model"
  | "reference_based_estimate"
  | "persons_treated_as_fte"
  | "ecology_omitted"
  | "sectors_missing_in_reference"
  | "unallocated_omitted"
  | "reference_year_before_2022";

export type SimulationWarning = {
  code: WarningCode;
  /** ICU message arguments (numbers rounded to 2 decimals). */
  params: Record<string, number>;
};

export type LifeCycleSegment = {
  kind: "childhood" | "working" | "free";
  from: number;
  to: number;
};

export type UnavailableResult = {
  id:
    | "sector_workforce"
    | "resource_shortages"
    | "minimum_population"
    | "minimum_workforce"
    | "initial_infrastructure"
    | "sustainability_indicators"
    | "limiting_factors";
  reasonCode:
    | "no_sector_model"
    | "no_minimum_model"
    | "no_resource_model"
    | "no_demography_model"
    | "no_transition_model"
    | "no_sensitivity_analysis";
};
