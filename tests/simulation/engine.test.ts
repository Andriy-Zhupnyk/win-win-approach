// Specs 0023, 0031 — engine (manual mode = the v0.1 behavior): determinism, population sums, infeasible results,
// warnings, unavailable results, rating bands, regression fixture and a purity
// scan of lib/simulation/.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runSimulation, type SimulationResult } from "@/lib/simulation/engine";
import { splitPopulation } from "@/lib/simulation/population";
import { RATING_BANDS, rateNecessaryWork } from "@/lib/simulation/rating";
import { defaultInput, type SimulationInput } from "@/lib/simulation/registry";
import type { RatingBand } from "@/lib/simulation/types";
import { resolveInput } from "@/lib/simulation/validation";
import { MODEL_VERSION, REGISTRY_VERSION } from "@/lib/simulation/version";
import regression from "./fixtures/regression.json";
import regressionV01 from "./fixtures/regression-v0.1.json";

// Most cases check the v0.1 arithmetic, so they run in `manual` mode (the
// default of the registry is `auto`; see sector-workforce.test.ts).
function run(overrides: Partial<SimulationInput> = {}): SimulationResult {
  return runSimulation({
    ...defaultInput(),
    "labor.fte_source": "manual",
    ...overrides,
  });
}

const REFERENCE: Partial<SimulationInput> = {
  "labor.fte_source": "manual",
  "demography.population_total": 1_000_000,
  "demography.life_expectancy": 70,
  "demography.working_start_age": 16,
  "labor.required_fte_share": 10,
  "labor.availability": 85,
  "labor.vocational_education_years": 1.5,
};

function collectNumbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === "number") out.push(value);
  else if (value !== null && typeof value === "object") {
    Object.values(value).forEach((child) => collectNumbers(child, out));
  }
  return out;
}

function expectAllFinite(result: SimulationResult) {
  for (const n of collectNumbers(result)) expect(Number.isFinite(n)).toBe(true);
}

describe("runSimulation", () => {
  it("computes the reference case", () => {
    const r = run(REFERENCE);
    expect(r.status).toBe("ok");
    expect(r.workforce.requiredFte).toBeCloseTo(100_000, 6);
    expect(r.workforce.annualCohort).toBeCloseTo(14_286, 0);
    expect(r.periods.necessaryWork).toBeCloseTo(9.7, 1);
    expect(r.periods.workFree).toBeCloseTo(44.3, 1);
    expect(r.periods.referenceThreshold).toBe(49);
    expect(r.rating).toBe("target_gs");
    expect(r.periods.lifeCycle.map((s) => s.kind)).toEqual([
      "childhood",
      "working",
      "free",
    ]);
    expect(r.periods.lifeCycle[0]).toEqual({
      kind: "childhood",
      from: 0,
      to: 16,
    });
    expect(r.periods.lifeCycle[2].to).toBe(70);
    expect(r.periods.lifeCycle[1].to).toBe(r.periods.lifeCycle[2].from);
  });

  it("carries both versions", () => {
    const r = run();
    expect(r.modelVersion).toBe(MODEL_VERSION);
    expect(r.registryVersion).toBe(REGISTRY_VERSION);
  });

  it("is deterministic: identical input gives byte-identical JSON", () => {
    const input = { ...defaultInput(), ...REFERENCE };
    const first = JSON.stringify(runSimulation(input));
    const second = JSON.stringify(runSimulation({ ...input }));
    expect(second).toBe(first);
    // JSON round trip loses nothing (no NaN, Infinity, undefined or Date).
    expect(JSON.stringify(JSON.parse(first))).toBe(first);
  });

  it("does not mutate its input", () => {
    const input = { ...defaultInput(), ...REFERENCE };
    const copy = structuredClone(input);
    runSimulation(input);
    expect(input).toEqual(copy);
  });

  it("never claims success and always warns about the simplified model", () => {
    const inputs: Partial<SimulationInput>[] = [
      {},
      REFERENCE,
      { "labor.availability": 0 },
      { "labor.required_fte_share": 100, "labor.availability": 1 },
      {
        "labor.required_fte_share": 0.1,
        "labor.vocational_education_years": 0,
      },
    ];
    for (const overrides of inputs) {
      const r = run(overrides);
      expect(r.successClaim).toBe(false);
      const codes = r.warnings.map((w) => w.code);
      expect(codes).toContain("simplified_model");
      expect(codes).toContain("uncalibrated_assumptions");
    }
  });

  it("warns when the target is not met and when the reference is exceeded", () => {
    // T = 1.5 + 0.40 * 1e6 / (1e6/70 * 0.85) = about 34.4 years.
    const r = run({ ...REFERENCE, "labor.required_fte_share": 40 });
    const codes = r.warnings.map((w) => w.code);
    expect(codes).toContain("target_not_met");
    expect(codes).not.toContain("exceeds_reference_period");
    // Lower the upper reference age: the threshold becomes 50 - 16 = 34 < T.
    const tight = run({
      ...REFERENCE,
      "labor.required_fte_share": 40,
      "labor.upper_working_age_reference": 50,
    });
    const exceeds = tight.warnings.find(
      (w) => w.code === "exceeds_reference_period",
    );
    expect(exceeds?.params.threshold).toBe(34);
    expect(tight.rating).toBe("critical");
  });

  it("does not warn about the target when it is met", () => {
    const r = run({ ...REFERENCE, "labor.target_period_years": 10 });
    expect(r.warnings.map((w) => w.code)).not.toContain("target_not_met");
  });

  it("lists every task result the model cannot compute, with no numbers", () => {
    const r = run();
    expect(r.unavailable.map((u) => u.id)).toEqual([
      "sector_workforce",
      "resource_shortages",
      "minimum_population",
      "minimum_workforce",
      "initial_infrastructure",
      "sustainability_indicators",
      "limiting_factors",
    ]);
    for (const item of r.unavailable) {
      expect(Object.keys(item).sort()).toEqual(["id", "reasonCode"]);
    }
    const keys = Object.keys(r);
    for (const id of r.unavailable.map((u) => u.id)) {
      expect(keys).not.toContain(id);
    }
    expect(r.assumptions.length).toBeGreaterThan(0);
    expect(r.limitations).toEqual(
      expect.arrayContaining(["no_resources", "no_finances", "no_sectors"]),
    );
  });

  describe("infeasible results", () => {
    it("a = 0 is infeasible, with no free period and no clamped 49", () => {
      const r = run({ ...REFERENCE, "labor.availability": 0 });
      expect(r.status).toBe("infeasible");
      expect(r.periods.necessaryWork).toBeNull();
      expect(r.periods.endAge).toBeNull();
      expect(r.periods.workFree).toBeNull();
      expect(r.periods.freeLifeShare).toBeNull();
      expect(r.periods.lifeCycle).toEqual([]);
      expect(r.workforce.peopleRequired).toBeNull();
      expect(r.rating).toBe("critical");
      expect(r.warnings.map((w) => w.code)).toContain(
        "infeasible_no_available_workforce",
      );
      expectAllFinite(r);
    });

    it("work longer than a life is infeasible and not capped", () => {
      const r = run({
        ...REFERENCE,
        "demography.life_expectancy": 50,
        "demography.working_start_age": 25,
        "labor.required_fte_share": 60,
        "labor.availability": 50,
      });
      expect(r.status).toBe("infeasible");
      expect(r.periods.necessaryWork).toBeGreaterThan(25);
      expect(r.periods.necessaryWork).not.toBe(49);
      expect(r.periods.workFree).toBeNull();
      expect(r.periods.endAge).toBeNull();
      expect(r.periods.lifeCycle).toEqual([]);
      expect(r.rating).toBe("critical");
      const warning = r.warnings.find(
        (w) => w.code === "infeasible_exceeds_lifespan",
      );
      expect(warning?.params.available).toBe(25);
      expect(r.successClaim).toBe(false);
      expectAllFinite(r);
    });

    it("a tiny L - s is infeasible without NaN", () => {
      const r = run({
        "demography.life_expectancy": 17,
        "demography.working_start_age": 16,
      });
      expect(r.status).toBe("infeasible");
      expectAllFinite(r);
    });

    it("N = 0 does not divide by zero", () => {
      const r = run({
        "demography.population_total": 0,
        "demography.children_share": 0,
        "demography.elderly_share": 0,
      });
      expect(r.status).toBe("infeasible");
      expect(r.population.workingAge).toBe(0);
      expectAllFinite(r);
    });
  });

  it("handles the extremes of every module input without NaN or Infinity", () => {
    for (const population of [1_000, 1_000_000_000]) {
      for (const fte of [0.1, 100]) {
        for (const availability of [0, 1, 100]) {
          for (const education of [0, 5]) {
            const r = run({
              "demography.population_total": population,
              "labor.required_fte_share": fte,
              "labor.availability": availability,
              "labor.vocational_education_years": education,
            });
            expectAllFinite(r);
            expect(r.successClaim).toBe(false);
            if (r.status === "infeasible") {
              expect(r.periods.workFree).toBeNull();
              expect(r.periods.endAge).toBeNull();
            }
          }
        }
      }
    }
  });

  it("follows the two age parameters for the reference threshold", () => {
    expect(run().periods.referenceThreshold).toBe(49);
    expect(
      run({ "demography.working_start_age": 20 }).periods.referenceThreshold,
    ).toBe(45);
    expect(
      run({ "labor.upper_working_age_reference": 60 }).periods
        .referenceThreshold,
    ).toBe(44);
  });
});

describe("population split", () => {
  it("sums exactly to the total for a range of inputs", () => {
    const totals = [0, 1, 7, 999, 1_000, 1_001, 12_345_679, 1_000_000_000];
    for (const total of totals) {
      for (let children = 0; children <= 50; children += 1) {
        for (let elderly = 0; elderly <= 50; elderly += 7) {
          const p = splitPopulation(total, children, elderly);
          expect(p.children + p.workingAge + p.elderly).toBe(total);
          expect(p.children).toBeGreaterThanOrEqual(0);
          expect(p.workingAge).toBeGreaterThanOrEqual(0);
          expect(p.elderly).toBeGreaterThanOrEqual(0);
          const { sharesPercent: s } = p;
          expect(s.children + s.workingAge + s.elderly).toBe(100);
        }
      }
    }
  });

  it("handles the extremes", () => {
    const max = splitPopulation(1_000, 50, 50);
    expect(max).toMatchObject({ children: 500, workingAge: 0, elderly: 500 });
    const none = splitPopulation(1_000, 0, 0);
    expect(none).toMatchObject({ children: 0, workingAge: 1_000, elderly: 0 });
  });

  it("uses largest-remainder rounding", () => {
    // 1001 * 33 % = 330.33, 1001 * 52 % = 520.52, 1001 * 15 % = 150.15:
    // floors sum to 1000, the extra person goes to the largest remainder.
    const p = splitPopulation(1_001, 33, 15);
    expect(p).toMatchObject({ children: 330, workingAge: 521, elderly: 150 });
  });

  it("is what the engine reports", () => {
    const r = run({ "demography.population_total": 1_001 });
    expect(r.population.total).toBe(1_001);
    expect(
      r.population.children + r.population.workingAge + r.population.elderly,
    ).toBe(1_001);
  });
});

describe("rating bands", () => {
  const interval: Record<
    RatingBand,
    (t: number, threshold: number) => boolean
  > = {
    critical: (t, th) => t > th,
    long: (t, th) => t > 40 && t <= th,
    initial: (t, th) => t > 30 && t <= 40 && t <= th,
    intermediate: (t, th) => t > 20 && t <= 30 && t <= th,
    high_potential: (t, th) => t > 10 && t <= 20 && t <= th,
    target_gs: (t, th) => t >= 5 && t <= 10 && t <= th,
    beyond_target: (t, th) => t < 5 && t <= th,
  };

  it("puts every T >= 0 in exactly one band, boundaries included", () => {
    const thresholds = [25, 34, 39, 40, 44, 49, 64];
    const boundaries = [0, 5, 10, 20, 30, 40, ...thresholds];
    for (const threshold of thresholds) {
      const samples = new Set<number>();
      for (let t = 0; t <= 100; t += 0.05)
        samples.add(Math.round(t * 100) / 100);
      for (const b of boundaries) {
        samples.add(b);
        samples.add(b - 1e-9);
        samples.add(b + 1e-9);
      }
      for (const t of samples) {
        if (t < 0) continue;
        const matching = RATING_BANDS.filter((band) =>
          interval[band](t, threshold),
        );
        expect(matching, `T=${t} threshold=${threshold}`).toHaveLength(1);
        expect(rateNecessaryWork(t, threshold)).toBe(matching[0]);
      }
    }
  });

  it("uses half-open boundaries as documented", () => {
    expect(rateNecessaryWork(49, 49)).toBe("long");
    expect(rateNecessaryWork(49.01, 49)).toBe("critical");
    expect(rateNecessaryWork(40, 49)).toBe("initial");
    expect(rateNecessaryWork(30, 49)).toBe("intermediate");
    expect(rateNecessaryWork(20, 49)).toBe("high_potential");
    expect(rateNecessaryWork(10, 49)).toBe("target_gs");
    expect(rateNecessaryWork(5, 49)).toBe("target_gs");
    expect(rateNecessaryWork(4.99, 49)).toBe("beyond_target");
    expect(rateNecessaryWork(0, 49)).toBe("beyond_target");
  });

  it("makes the long band empty when the threshold is 40 or less", () => {
    for (const t of [40.01, 45, 80]) {
      expect(rateNecessaryWork(t, 40)).toBe("critical");
    }
    expect(rateNecessaryWork(40, 40)).toBe("initial");
  });

  it("follows the two age parameters in the engine", () => {
    // About 44 years of necessary work: below a threshold of 49, above 39.
    const base = { ...REFERENCE, "labor.required_fte_share": 52 };
    const wide = run(base);
    expect(wide.periods.necessaryWork).toBeCloseTo(44, 0);
    expect(wide.rating).toBe("long");
    const narrow = run({ ...base, "labor.upper_working_age_reference": 55 });
    expect(narrow.periods.referenceThreshold).toBe(39);
    expect(narrow.rating).toBe("critical");
    const laterStart = run({ ...base, "demography.working_start_age": 25 });
    expect(laterStart.periods.referenceThreshold).toBe(40);
    expect(laterStart.rating).toBe("critical");
  });
});

describe("regression fixture", () => {
  it("has the model version it was generated with", () => {
    expect(MODEL_VERSION).toBe("0.2.0");
    expect(REGISTRY_VERSION).toBe("2");
    for (const entry of regression) {
      expect(entry.result.modelVersion).toBe(MODEL_VERSION);
      expect(entry.result.registryVersion).toBe(REGISTRY_VERSION);
    }
  });

  // The v0.1 fixtures are kept as they were. In manual mode the same inputs
  // must give the same numbers: only the versions and the new, empty fields
  // (sector rows, reference, datasets) differ.
  it.each(regressionV01.map((entry) => [entry.name, entry] as const))(
    "manual mode reproduces the v0.1 result of %s",
    (_name, entry) => {
      const resolved = resolveInput({
        ...entry.input,
        "labor.fte_source": "manual",
      });
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      const actual = JSON.parse(JSON.stringify(runSimulation(resolved.input)));
      expect(actual.modelVersion).toBe("0.2.0");
      expect(entry.result.modelVersion).toBe("0.1.0");
      // The new fields are empty in manual mode.
      expect(actual.workforce.bySector).toBeNull();
      expect(actual.workforce.shortageFte).toBeNull();
      expect(actual.reference).toBeNull();
      expect(actual.datasets).toEqual([]);
      // Everything else is exactly the v0.1 result.
      for (const key of ["bySector", "shortageFte"])
        delete actual.workforce[key];
      for (const key of ["modelVersion", "registryVersion"]) {
        delete actual[key];
        delete (entry.result as Record<string, unknown>)[key];
      }
      for (const key of ["reference", "datasets"]) delete actual[key];
      expect(actual).toEqual(entry.result);
    },
  );

  // A changed formula, default or range must change MODEL_VERSION or
  // REGISTRY_VERSION and regenerate tests/simulation/fixtures/regression.json
  // in the same PR (see docs/simulation/README.md).
  it.each(regression.map((entry) => [entry.name, entry] as const))(
    "reproduces %s",
    (_name, entry) => {
      const resolved = resolveInput(entry.input);
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      const actual = JSON.parse(JSON.stringify(runSimulation(resolved.input)));
      expect(actual).toEqual(entry.result);
    },
  );
});

describe("purity of lib/simulation/", () => {
  const root = path.resolve(import.meta.dirname, "../../lib/simulation");

  function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? sources(full) : [full];
    });
  }

  // Comments may mention anything; only code counts.
  function stripComments(code: string): string {
    return code
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
  }

  const files = sources(root).filter((f) => /\.tsx?$/.test(f));

  it("finds the simulation sources", () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it.each([
    ["React", /from\s+["']react/],
    ["Prisma", /@prisma|prisma/i],
    ["next/*", /["']next(\/|["'])/],
    ["next-intl / next-auth", /["']next-(intl|auth)/],
    ["JSX", /<\/?[A-Z][A-Za-z]*[\s>/]/],
    ["Date", /\bDate\b/],
    ["Math.random", /Math\.random/],
    ["network", /\bfetch\s*\(|XMLHttpRequest|WebSocket/],
    ["app-level imports", /from\s+["']@\/(?!lib\/simulation)/],
    ["node I/O", /from\s+["'](node:)?(fs|http|https|net|child_process)["']/],
  ])("has no %s", (_label, pattern) => {
    for (const file of files) {
      const code = stripComments(fs.readFileSync(file, "utf8"));
      expect(pattern.test(code), `${path.relative(root, file)}`).toBe(false);
    }
  });
});
