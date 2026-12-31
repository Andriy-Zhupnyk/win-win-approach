// Shared types for the simulation core. Pure TypeScript: no React, no Prisma,
// no framework imports (enforced by tests/simulation/engine.test.ts).

export type ParamControl =
  "slider" | "number" | "radio" | "select" | "checkbox" | "segmented";
export type ParamScale = "linear" | "log";
export type ParamLevel = "basic" | "advanced" | "research";
export type ParamSourceType = "assumption" | "official" | "user";
export type CalibrationStatus = "uncalibrated" | "calibrated";
export type SectionStatus = "active" | "planned";

/** Ids of calculation modules a parameter can feed. */
export type ModuleId = "workforce_balance";

/** Id of a unit; its label is `simulation.units.<unit>`. */
export type UnitId = "people" | "years" | "percent" | "percent_of_population";

/**
 * One configurable parameter. No user-facing text: name, description and help
 * are translation keys derived from `id` (see `paramKeyBase` in registry.ts).
 */
export type ParameterDef = {
  /** Unique, dotted: `<section>.<name>`, e.g. `demography.life_expectancy`. */
  id: string;
  section: SectionId;
  control: ParamControl;
  scale: ParamScale;
  unit: UnitId;
  default: number;
  min: number;
  max: number;
  step: number;
  level: ParamLevel;
  sourceType: ParamSourceType;
  calibrationStatus: CalibrationStatus;
  /** Modules that read this parameter. Empty = informational only. */
  affects: readonly ModuleId[];
  active: boolean;
};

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
  | "simplified_model";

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
    | "no_resource_model"
    | "no_demography_model"
    | "no_transition_model"
    | "no_sensitivity_analysis";
};
