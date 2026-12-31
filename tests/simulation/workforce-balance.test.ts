// Spec 0023 — workforce-balance module: reference case, the Task4 section 5.4
// table, edge cases and unit consistency.
import { describe, expect, it } from "vitest";
import {
  workforceBalance,
  type WorkforceBalanceInput,
} from "@/lib/simulation/modules/workforce-balance";
import { fractionToPercent, percentToFraction } from "@/lib/simulation/units";

const REFERENCE: WorkforceBalanceInput = {
  population: 1_000_000,
  lifeExpectancy: 70,
  workingStartAge: 16,
  requiredFteShare: 0.1,
  availability: 0.85,
  vocationalEducationYears: 1.5,
  upperWorkingAgeReference: 65,
};

describe("workforceBalance", () => {
  it("reproduces the reference case", () => {
    const r = workforceBalance(REFERENCE);
    expect(r.status).toBe("ok");
    expect(r.requiredFte).toBeCloseTo(100_000, 6);
    expect(r.annualCohort).toBeCloseTo(14_285.714, 3);
    expect(r.peopleRequired).toBeCloseTo(117_647.06, 2);
    expect(r.necessaryWork).toBeCloseTo(9.735, 3);
    expect(r.endAge).toBeCloseTo(25.735, 3);
    expect(r.workFree).toBeCloseTo(44.265, 3);
    expect(r.freeLifeShare).toBeCloseTo(44.265 / 70, 3);
    expect(r.referenceThreshold).toBe(49);
  });

  it.each([
    [576_785, 49],
    [467_500, 40],
    [346_071, 30],
    [224_642, 20],
    [103_214, 10],
    [42_500, 5],
  ])("Task4 table 5.4: W = %i gives T of about %i years", (w, t) => {
    const r = workforceBalance({
      ...REFERENCE,
      requiredFteShare: w / 1_000_000,
    });
    expect(r.status).toBe("ok");
    expect(Math.abs((r.necessaryWork as number) - t)).toBeLessThanOrEqual(0.01);
  });

  it("recomputes the reference threshold from both ages", () => {
    expect(workforceBalance(REFERENCE).referenceThreshold).toBe(49);
    expect(
      workforceBalance({ ...REFERENCE, workingStartAge: 20 })
        .referenceThreshold,
    ).toBe(45);
    expect(
      workforceBalance({ ...REFERENCE, upperWorkingAgeReference: 60 })
        .referenceThreshold,
    ).toBe(44);
  });

  it("works with no vocational education (E = 0)", () => {
    const r = workforceBalance({ ...REFERENCE, vocationalEducationYears: 0 });
    expect(r.necessaryWork).toBeCloseTo(8.235, 3);
  });

  it("is infeasible when availability is 0", () => {
    const r = workforceBalance({ ...REFERENCE, availability: 0 });
    expect(r.status).toBe("infeasible");
    expect(r.infeasibleReason).toBe("no_available_workforce");
    expect(r.necessaryWork).toBeNull();
    expect(r.peopleRequired).toBeNull();
    expect(r.endAge).toBeNull();
    expect(r.workFree).toBeNull();
    expect(r.freeLifeShare).toBeNull();
  });

  it("is infeasible when the population is 0", () => {
    const r = workforceBalance({ ...REFERENCE, population: 0 });
    expect(r.status).toBe("infeasible");
    expect(r.infeasibleReason).toBe("no_available_workforce");
    expect(r.annualCohort).toBe(0);
  });

  it("is infeasible, uncapped, when the work does not fit into a life", () => {
    // 100 % FTE share at 85 % availability needs far more than L - s = 54.
    const r = workforceBalance({ ...REFERENCE, requiredFteShare: 1 });
    expect(r.status).toBe("infeasible");
    expect(r.infeasibleReason).toBe("exceeds_lifespan");
    expect(r.necessaryWork).toBeGreaterThan(54);
    expect(r.necessaryWork).not.toBe(49);
    expect(r.endAge).toBeNull();
    expect(r.workFree).toBeNull();
    expect(r.freeLifeShare).toBeNull();
  });

  it("is feasible with no free period when T is exactly L - s", () => {
    // T = 1.5 + 8.235... is not an exact fit; build one: E = L - s, f = 0.
    const r = workforceBalance({
      ...REFERENCE,
      requiredFteShare: 0,
      vocationalEducationYears: 54,
    });
    expect(r.status).toBe("ok");
    expect(r.workFree).toBe(0);
  });

  it("handles a tiny L - s without NaN or Infinity", () => {
    const r = workforceBalance({ ...REFERENCE, lifeExpectancy: 16.5 });
    expect(r.status).toBe("infeasible");
    expect(r.infeasibleReason).toBe("exceeds_lifespan");
    expect(Number.isFinite(r.necessaryWork)).toBe(true);
  });

  it("never returns Infinity when availability is vanishingly small", () => {
    const r = workforceBalance({ ...REFERENCE, availability: 1e-320 });
    expect(r.status).toBe("infeasible");
    for (const value of Object.values(r)) {
      if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("handles the extremes of f (0.1 % and 100 %) and N", () => {
    for (const population of [1_000, 1_000_000_000]) {
      for (const share of [0.001, 1]) {
        const r = workforceBalance({
          ...REFERENCE,
          population,
          requiredFteShare: share,
        });
        for (const value of Object.values(r)) {
          if (typeof value === "number") {
            expect(Number.isFinite(value)).toBe(true);
          }
        }
      }
    }
  });

  it("does not depend on the population size, only on the shares", () => {
    const small = workforceBalance({ ...REFERENCE, population: 1_000 });
    const large = workforceBalance({ ...REFERENCE, population: 1_000_000_000 });
    expect(small.necessaryWork).toBeCloseTo(large.necessaryWork as number, 9);
  });
});

describe("units", () => {
  it("converts percent to fraction and back", () => {
    expect(percentToFraction(85)).toBe(0.85);
    expect(percentToFraction(0.1)).toBeCloseTo(0.001, 12);
    expect(fractionToPercent(0.85)).toBeCloseTo(85, 12);
  });

  it("a percent value of 10 and a fraction of 0.1 give the same result", () => {
    const viaUnits = workforceBalance({
      ...REFERENCE,
      requiredFteShare: percentToFraction(10),
      availability: percentToFraction(85),
    });
    expect(viaUnits.necessaryWork).toBeCloseTo(9.735, 3);
  });
});
