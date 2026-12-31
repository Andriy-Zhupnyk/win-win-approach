// Simulation engine: a pure, deterministic function from a complete valid
// input to a JSON-serializable result. No timestamps (the caller adds the
// date when storing), no randomness, no I/O. Call `resolveInput` first.
import type { DatasetRef } from "./datasets/types";
import { rateNecessaryWork } from "./rating";
import { splitPopulation, type PopulationSplit } from "./population";
import type { SimulationInput } from "./registry";
import { percentToFraction } from "./units";
import { MODEL_VERSION, REGISTRY_VERSION } from "./version";
import {
  loadReference,
  sectorWorkforce,
  withShortage,
  type ReferenceInfo,
  type SectorWorkforceRow,
} from "./modules/sector-workforce";
import { workforceBalance } from "./modules/workforce-balance";
import type {
  LifeCycleSegment,
  RatingBand,
  SimulationWarning,
  UnavailableResult,
} from "./types";

export type SimulationResult = {
  modelVersion: string;
  registryVersion: string;
  /** `ok` = the arithmetic closes; `infeasible` = it cannot (see warnings). */
  status: "ok" | "infeasible";
  /** Always false: a short period is never a claim that GS is realizable. */
  successClaim: false;
  population: PopulationSplit;
  workforce: {
    requiredFte: number;
    peopleRequired: number | null;
    annualCohort: number;
    /** 13 rows in `auto` mode; null in `manual` mode. */
    bySector: SectorWorkforceRow[] | null;
    /** Total gap to the target period, FTE; null in `manual` mode. */
    shortageFte: number | null;
  };
  /** The reference country and data of the `auto` mode; null in `manual`. */
  reference: ReferenceInfo | null;
  /** The dataset versions this result used; empty in `manual` mode. */
  datasets: DatasetRef[];
  periods: {
    necessaryWork: number | null;
    endAge: number | null;
    workFree: number | null;
    freeLifeShare: number | null;
    /** Upper working-age reference minus the working start age. */
    referenceThreshold: number;
    /** Empty when infeasible. */
    lifeCycle: LifeCycleSegment[];
  };
  rating: RatingBand;
  warnings: SimulationWarning[];
  /** Translation-key ids under `simulation.assumptions.*`. */
  assumptions: string[];
  /** Translation-key ids under `simulation.limitations.*`. */
  limitations: string[];
  /** Results the task lists but this model version cannot compute. */
  unavailable: UnavailableResult[];
};

const ASSUMPTIONS_MANUAL: readonly string[] = [
  "scenario_values_not_statistics",
  "stable_population",
  "fte_share_is_input",
  "education_counts_as_necessary_work",
];

const ASSUMPTIONS_AUTO: readonly string[] = [
  "scenario_values_not_statistics",
  "stable_population",
  "fte_from_reference_sectors",
  "education_counts_as_necessary_work",
  "reference_based_not_forecast",
  "persons_treated_as_fte",
  "working_age_approximation",
  "single_productivity_factor",
  "shortage_allocated_proportionally",
];

const LIMITATIONS_MANUAL: readonly string[] = [
  "no_sectors",
  "no_resources",
  "no_finances",
  "no_mortality",
  "no_transition_investment",
  "no_proof_of_feasibility",
];

const LIMITATIONS_AUTO: readonly string[] = [
  "ecology_no_reference_data",
  "uniform_factors_all_sectors",
  "no_resources",
  "no_finances",
  "no_mortality",
  "no_transition_investment",
  "no_proof_of_feasibility",
];

function unavailable(auto: boolean): UnavailableResult[] {
  return [
    // The sector breakdown exists in `auto` mode only.
    ...(auto
      ? []
      : [
          {
            id: "sector_workforce",
            reasonCode: "no_sector_model",
          } satisfies UnavailableResult,
        ]),
    { id: "resource_shortages", reasonCode: "no_resource_model" },
    { id: "minimum_population", reasonCode: "no_demography_model" },
    {
      id: "minimum_workforce",
      reasonCode: auto ? "no_minimum_model" : "no_sector_model",
    },
    { id: "initial_infrastructure", reasonCode: "no_transition_model" },
    { id: "sustainability_indicators", reasonCode: "no_resource_model" },
    { id: "limiting_factors", reasonCode: "no_sensitivity_analysis" },
  ];
}

/** Reference data from before this year may not reflect the present. */
const REFERENCE_YEAR_LIMIT = 2022;

const round2 = (value: number) => Math.round(value * 100) / 100;

export function runSimulation(input: SimulationInput): SimulationResult {
  const lifeExpectancy = input["demography.life_expectancy"];
  const targetPeriod = input["labor.target_period_years"];
  const population = input["demography.population_total"];
  const auto = input["labor.fte_source"] === "auto";

  // `auto`: the required share comes from the reference country's sectors;
  // `manual`: it is the typed percentage, exactly as in model v0.1.
  const loaded = auto
    ? loadReference(input["economy.reference_country"])
    : null;
  if (auto && loaded === null) {
    // resolveInput only accepts known countries, so this is a caller bug.
    throw new Error(
      `No reference data for "${input["economy.reference_country"]}"`,
    );
  }
  const sectors =
    loaded === null
      ? null
      : sectorWorkforce({
          reference: loaded.data,
          population,
          childrenShare: percentToFraction(input["demography.children_share"]),
          needs: input["needs.relative_to_reference"],
          productivity: input["production.productivity_relative_to_reference"],
        });

  const balance = workforceBalance({
    population,
    lifeExpectancy,
    workingStartAge: input["demography.working_start_age"],
    requiredFteShare:
      sectors === null
        ? percentToFraction(input["labor.required_fte_share"])
        : sectors.requiredShare,
    availability: percentToFraction(input["labor.availability"]),
    vocationalEducationYears: input["labor.vocational_education_years"],
    upperWorkingAgeReference: input["labor.upper_working_age_reference"],
  });

  const { necessaryWork, referenceThreshold } = balance;
  const feasible = balance.status === "ok";

  // Gap to the target period: what the annual cohorts can supply by T*.
  const shortage =
    sectors === null
      ? null
      : withShortage(
          sectors.rows,
          sectors.requiredFte,
          balance.annualCohort *
            percentToFraction(input["labor.availability"]) *
            (targetPeriod - input["labor.vocational_education_years"]),
        );

  const warnings: SimulationWarning[] = [];
  if (
    feasible &&
    necessaryWork !== null &&
    necessaryWork > referenceThreshold
  ) {
    warnings.push({
      code: "exceeds_reference_period",
      params: {
        period: round2(necessaryWork),
        threshold: round2(referenceThreshold),
      },
    });
  }
  if (necessaryWork !== null && necessaryWork > targetPeriod) {
    warnings.push({
      code: "target_not_met",
      params: { period: round2(necessaryWork), target: targetPeriod },
    });
  }
  if (balance.infeasibleReason === "exceeds_lifespan") {
    warnings.push({
      code: "infeasible_exceeds_lifespan",
      params: {
        period: necessaryWork === null ? 0 : round2(necessaryWork),
        available: round2(
          lifeExpectancy - input["demography.working_start_age"],
        ),
      },
    });
  }
  if (balance.infeasibleReason === "no_available_workforce") {
    warnings.push({ code: "infeasible_no_available_workforce", params: {} });
  }
  if (sectors !== null && loaded !== null) {
    warnings.push({ code: "reference_based_estimate", params: {} });
    warnings.push({ code: "persons_treated_as_fte", params: {} });
    warnings.push({ code: "ecology_omitted", params: {} });
    // Sectors other than ecology that this country's data does not report.
    const missing = sectors.omitted.filter((id) => id !== "ecology");
    if (missing.length > 0) {
      warnings.push({
        code: "sectors_missing_in_reference",
        params: { count: missing.length },
      });
    }
    if (sectors.unallocatedShare > 0) {
      warnings.push({
        code: "unallocated_omitted",
        params: { share: round2(sectors.unallocatedShare * 100) },
      });
    }
    if (
      Math.min(loaded.info.employmentYear, loaded.info.rateYear) <
      REFERENCE_YEAR_LIMIT
    ) {
      warnings.push({ code: "reference_year_before_2022", params: {} });
    }
  }
  // Every other parameter is an uncalibrated assumption.
  warnings.push({ code: "uncalibrated_assumptions", params: {} });
  warnings.push({ code: "simplified_model", params: {} });

  const lifeCycle: LifeCycleSegment[] =
    feasible && balance.endAge !== null
      ? [
          {
            kind: "childhood",
            from: 0,
            to: input["demography.working_start_age"],
          },
          {
            kind: "working",
            from: input["demography.working_start_age"],
            to: balance.endAge,
          },
          { kind: "free", from: balance.endAge, to: lifeExpectancy },
        ]
      : [];

  return {
    modelVersion: MODEL_VERSION,
    registryVersion: REGISTRY_VERSION,
    status: balance.status,
    successClaim: false,
    population: splitPopulation(
      population,
      input["demography.children_share"],
      input["demography.elderly_share"],
    ),
    workforce: {
      requiredFte: balance.requiredFte,
      peopleRequired: balance.peopleRequired,
      annualCohort: balance.annualCohort,
      bySector: shortage === null ? null : shortage.rows,
      shortageFte: shortage === null ? null : shortage.shortageFte,
    },
    reference: loaded === null ? null : loaded.info,
    datasets: loaded === null ? [] : loaded.info.datasets,
    periods: {
      necessaryWork,
      endAge: balance.endAge,
      workFree: balance.workFree,
      freeLifeShare: balance.freeLifeShare,
      referenceThreshold,
      lifeCycle,
    },
    // An impossible period is always the worst band, whatever the threshold.
    rating:
      feasible && necessaryWork !== null
        ? rateNecessaryWork(necessaryWork, referenceThreshold)
        : "critical",
    warnings,
    assumptions: [...(auto ? ASSUMPTIONS_AUTO : ASSUMPTIONS_MANUAL)],
    limitations: [...(auto ? LIMITATIONS_AUTO : LIMITATIONS_MANUAL)],
    unavailable: unavailable(auto),
  };
}
