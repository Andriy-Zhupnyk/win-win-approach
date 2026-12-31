// Workforce-balance module: the only calculation module in model v0.1.
//
// Inputs are in model units: people, years and FRACTIONS (0-1), never percent
// (the engine converts once, through units.ts).
//
//   N = population          L = life expectancy        s = working start age
//   f = required FTE share  a = availability           E = vocational education years
//
//   B = N / L                 annual cohort (stable-population simplification)
//   W = N * f                 required workforce, full-time equivalents (FTE)
//   W / a                     people needed to supply that FTE (head-count)
//   T = E + W / (B * a)       period of necessary work, years
//   end age   = s + T
//   work-free = L - s - T
//   free-life share = (L - s - T) / L
//   reference threshold = upper working age reference - s   (49 for 65 and 16)
//
// Infeasible, not clamped: if T > L - s (the work does not fit into a life),
// or a = 0, or N = 0 (division by zero), no end age or free period is
// produced and nothing is capped to the threshold. Feasible only means the
// arithmetic closes; it does not prove the scenario is realizable.

export type WorkforceBalanceInput = {
  /** N, people. */
  population: number;
  /** L, years. */
  lifeExpectancy: number;
  /** s, years. */
  workingStartAge: number;
  /** f, fraction of the population (0-1). */
  requiredFteShare: number;
  /** a, fraction (0-1). */
  availability: number;
  /** E, years. */
  vocationalEducationYears: number;
  /** Upper working-age reference, years (65 by default). */
  upperWorkingAgeReference: number;
};

export type InfeasibleReason = "exceeds_lifespan" | "no_available_workforce";

export type WorkforceBalance = {
  status: "ok" | "infeasible";
  infeasibleReason: InfeasibleReason | null;
  /** W, FTE. */
  requiredFte: number;
  /** W / a, head-count; null when a = 0. */
  peopleRequired: number | null;
  /** B, people per year; 0 when it cannot be derived. */
  annualCohort: number;
  /**
   * T, years. Uncapped (may exceed the lifespan when infeasible); null only
   * when it cannot be computed at all.
   */
  necessaryWork: number | null;
  /** s + T; null when infeasible. */
  endAge: number | null;
  /** L - s - T; null when infeasible. */
  workFree: number | null;
  /** (L - s - T) / L; null when infeasible. */
  freeLifeShare: number | null;
  /** Upper working-age reference minus s. */
  referenceThreshold: number;
};

export function workforceBalance(
  input: WorkforceBalanceInput,
): WorkforceBalance {
  const {
    population: n,
    lifeExpectancy: l,
    workingStartAge: s,
    requiredFteShare: f,
    availability: a,
    vocationalEducationYears: e,
  } = input;

  const referenceThreshold = input.upperWorkingAgeReference - s;
  const requiredFte = n * f;

  const base = { referenceThreshold, requiredFte };
  const infeasible = (
    infeasibleReason: InfeasibleReason,
    rest: Pick<WorkforceBalance, "peopleRequired" | "annualCohort"> &
      Pick<WorkforceBalance, "necessaryWork">,
  ): WorkforceBalance => ({
    ...base,
    ...rest,
    status: "infeasible",
    infeasibleReason,
    endAge: null,
    workFree: null,
    freeLifeShare: null,
  });

  // L <= 0: no life to work in, and B = N / L cannot be formed.
  if (!(l > 0)) {
    return infeasible("exceeds_lifespan", {
      peopleRequired: a > 0 ? requiredFte / a : null,
      annualCohort: 0,
      necessaryWork: null,
    });
  }

  const annualCohort = n / l;

  // a = 0 or N = 0 (B = 0): nobody can supply the required work.
  if (!(a > 0) || !(annualCohort > 0)) {
    return infeasible("no_available_workforce", {
      peopleRequired: a > 0 ? requiredFte / a : null,
      annualCohort,
      necessaryWork: null,
    });
  }

  const peopleRequired = requiredFte / a;
  const necessaryWork = e + peopleRequired / annualCohort;

  // An availability so close to 0 that the arithmetic overflows is the same
  // situation as a = 0: report it, never return Infinity.
  if (!Number.isFinite(necessaryWork)) {
    return infeasible("no_available_workforce", {
      peopleRequired: null,
      annualCohort,
      necessaryWork: null,
    });
  }

  if (necessaryWork > l - s) {
    return infeasible("exceeds_lifespan", {
      peopleRequired,
      annualCohort,
      necessaryWork,
    });
  }

  return {
    ...base,
    status: "ok",
    infeasibleReason: null,
    peopleRequired,
    annualCohort,
    necessaryWork,
    endAge: s + necessaryWork,
    workFree: l - s - necessaryWork,
    freeLifeShare: (l - s - necessaryWork) / l,
  };
}
