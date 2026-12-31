// Simulation engine: a pure, deterministic function from a complete valid
// input to a JSON-serializable result. No timestamps (the caller adds the
// date when storing), no randomness, no I/O. Call `resolveInput` first.
import { rateNecessaryWork } from "./rating";
import { splitPopulation, type PopulationSplit } from "./population";
import type { SimulationInput } from "./registry";
import { percentToFraction } from "./units";
import { MODEL_VERSION, REGISTRY_VERSION } from "./version";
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
  };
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

const ASSUMPTIONS: readonly string[] = [
  "scenario_values_not_statistics",
  "stable_population",
  "fte_share_is_input",
  "education_counts_as_necessary_work",
];

const LIMITATIONS: readonly string[] = [
  "no_sectors",
  "no_resources",
  "no_finances",
  "no_mortality",
  "no_transition_investment",
  "no_proof_of_feasibility",
];

const UNAVAILABLE: readonly UnavailableResult[] = [
  { id: "sector_workforce", reasonCode: "no_sector_model" },
  { id: "resource_shortages", reasonCode: "no_resource_model" },
  { id: "minimum_population", reasonCode: "no_demography_model" },
  { id: "minimum_workforce", reasonCode: "no_sector_model" },
  { id: "initial_infrastructure", reasonCode: "no_transition_model" },
  { id: "sustainability_indicators", reasonCode: "no_resource_model" },
  { id: "limiting_factors", reasonCode: "no_sensitivity_analysis" },
];

const round2 = (value: number) => Math.round(value * 100) / 100;

export function runSimulation(input: SimulationInput): SimulationResult {
  const lifeExpectancy = input["demography.life_expectancy"];
  const targetPeriod = input["labor.target_period_years"];

  const balance = workforceBalance({
    population: input["demography.population_total"],
    lifeExpectancy,
    workingStartAge: input["demography.working_start_age"],
    requiredFteShare: percentToFraction(input["labor.required_fte_share"]),
    availability: percentToFraction(input["labor.availability"]),
    vocationalEducationYears: input["labor.vocational_education_years"],
    upperWorkingAgeReference: input["labor.upper_working_age_reference"],
  });

  const { necessaryWork, referenceThreshold } = balance;
  const feasible = balance.status === "ok";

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
  // Every v0.1 parameter is an uncalibrated assumption.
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
      input["demography.population_total"],
      input["demography.children_share"],
      input["demography.elderly_share"],
    ),
    workforce: {
      requiredFte: balance.requiredFte,
      peopleRequired: balance.peopleRequired,
      annualCohort: balance.annualCohort,
    },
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
    assumptions: [...ASSUMPTIONS],
    limitations: [...LIMITATIONS],
    unavailable: UNAVAILABLE.map((item) => ({ ...item })),
  };
}
