// Spec 0026 — pure scenario comparison: parameter rows, headline rows, deltas
// to the baseline, null handling, limits, versions and "no ranking".
import { describe, expect, it } from "vitest";
import {
  MAX_COMPARED_SCENARIOS,
  NUMERIC_RESULT_IDS,
  compareScenarios,
  type CompareItem,
} from "@/lib/simulation/compare";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import { runSimulation } from "@/lib/simulation/engine";
import { SECTOR_IDS } from "@/lib/simulation/datasets/sectors";
import {
  PARAMETERS,
  defaultInput,
  type SimulationInput,
} from "@/lib/simulation/registry";
import type { InputValue } from "@/lib/simulation/types";

// Items are in `manual` mode (the v0.1 arithmetic) unless an override says
// otherwise; the `auto` ones are built with `autoItem`.
function item(
  key: string,
  over: Record<string, InputValue> = {},
  versions: Partial<
    Pick<CompareItem, "modelVersion" | "registryVersion" | "datasetVersion">
  > = {},
): CompareItem {
  const input = {
    ...defaultInput(),
    "labor.fte_source": "manual",
    ...over,
  } as SimulationInput;
  const result = runSimulation(input);
  return {
    key,
    label: `Label ${key}`,
    input,
    result,
    modelVersion: result.modelVersion,
    registryVersion: result.registryVersion,
    datasetVersion: datasetVersionOf(result.datasets),
    ...versions,
  };
}

const autoItem = (key: string, over: Record<string, InputValue> = {}) =>
  item(key, { "labor.fte_source": "auto", ...over });

function ok(items: CompareItem[]) {
  const outcome = compareScenarios(items);
  if (!outcome.ok) throw new Error(`unexpected error ${outcome.error.code}`);
  return outcome.comparison;
}

describe("parameter rows", () => {
  it("lists every active registry parameter in registry order", () => {
    const comparison = ok([item("a"), item("b")]);
    expect(comparison.parameters.map((row) => row.id)).toEqual(
      PARAMETERS.filter((p) => p.active).map((p) => p.id),
    );
  });

  it("marks only the parameters whose values are not all equal", () => {
    const comparison = ok([
      item("a"),
      item("b", { "labor.availability": 100 }),
      item("c", { "labor.availability": 100 }),
    ]);
    const differing = comparison.parameters.filter((row) => row.differs);
    expect(differing.map((row) => row.id)).toEqual(["labor.availability"]);
    expect(differing[0].values).toEqual([
      defaultInput()["labor.availability"],
      100,
      100,
    ]);
  });

  it("has no differing row for identical inputs", () => {
    const comparison = ok([item("a"), item("b")]);
    expect(comparison.parameters.some((row) => row.differs)).toBe(false);
  });
});

describe("headline results and deltas", () => {
  it("returns the headline rows in the specified order, rating last", () => {
    const comparison = ok([item("a"), item("b")]);
    expect(comparison.results.map((row) => row.id)).toEqual([
      "necessaryWork",
      "workFree",
      "endAge",
      "freeLifeShare",
      "requiredFte",
      "peopleRequired",
      "annualCohort",
      "rating",
    ]);
    expect(Object.keys(comparison.deltas)).toEqual([...NUMERIC_RESULT_IDS]);
  });

  it("subtracts the first item; a shorter period is negative", () => {
    const base = item("a");
    const better = item("b", { "labor.availability": 100 });
    const comparison = ok([base, better]);
    const [d0, d1] = comparison.deltas.necessaryWork;
    expect(d0).toBe(0);
    expect(d1).toBeLessThan(0);
    expect(d1).toBeCloseTo(
      better.result.periods.necessaryWork! - base.result.periods.necessaryWork!,
      10,
    );
    // The work-free period grows by the same amount.
    expect(comparison.deltas.workFree[1]).toBeCloseTo(-d1!, 10);
  });

  it("measures every item against the baseline, not the previous one", () => {
    const a = item("a");
    const b = item("b", { "demography.life_expectancy": 80 });
    const c = item("c", { "demography.life_expectancy": 90 });
    const { deltas } = ok([a, b, c]);
    expect(deltas.annualCohort[2]).toBeCloseTo(
      c.result.workforce.annualCohort - a.result.workforce.annualCohort,
      6,
    );
  });

  it("keeps a value the model could not calculate as null, never 0", () => {
    const feasible = item("a");
    const infeasible = item("b", { "labor.availability": 0 });
    expect(infeasible.result.status).toBe("infeasible");

    const comparison = ok([feasible, infeasible]);
    const row = (id: string) => comparison.results.find((r) => r.id === id)!;
    for (const id of ["necessaryWork", "workFree", "endAge", "freeLifeShare"]) {
      expect(row(id).values[1]).toBeNull();
      expect(comparison.deltas[id as "workFree"][1]).toBeNull();
    }
    expect(row("peopleRequired").values[1]).toBeNull();
    expect(comparison.deltas.peopleRequired[1]).toBeNull();
    // Still a number where the model has one.
    expect(comparison.deltas.requiredFte[1]).toBe(0);
    expect(comparison.items[1].status).toBe("infeasible");
  });

  it("has no necessary-work number for an infeasible scenario, as in the results panel", () => {
    // The work needs more years than the life offers: the engine keeps the
    // uncapped period, the comparison does not show it.
    const tooLong = item("b", {
      "demography.life_expectancy": 50,
      "labor.required_fte_share": 90,
    });
    expect(tooLong.result.status).toBe("infeasible");
    expect(tooLong.result.periods.necessaryWork).not.toBeNull();
    const comparison = ok([item("a"), tooLong]);
    const [, value] = comparison.results[0].values;
    expect(value).toBeNull();
    expect(comparison.deltas.necessaryWork[1]).toBeNull();
  });

  it("makes every delta null when the baseline itself is null", () => {
    const comparison = ok([item("a", { "labor.availability": 0 }), item("b")]);
    expect(comparison.deltas.necessaryWork).toEqual([null, null]);
    expect(comparison.deltas.peopleRequired).toEqual([null, null]);
  });

  it("lists the rating band of each item", () => {
    const comparison = ok([item("a"), item("b", { "labor.availability": 0 })]);
    const rating = comparison.results.at(-1)!;
    expect(rating.values).toEqual([item("a").result.rating, "critical"]);
  });

  it("passes the warnings of each item through", () => {
    const a = item("a");
    const b = item("b", { "labor.availability": 0 });
    const comparison = ok([a, b]);
    expect(comparison.warnings).toEqual([a.result.warnings, b.result.warnings]);
    expect(comparison.warnings[1].map((w) => w.code)).toContain(
      "infeasible_no_available_workforce",
    );
  });
});

describe("limits and typed errors", () => {
  it("rejects fewer than 2 items", () => {
    expect(compareScenarios([])).toEqual({
      ok: false,
      error: { code: "too_few_items" },
    });
    expect(compareScenarios([item("a")])).toEqual({
      ok: false,
      error: { code: "too_few_items" },
    });
  });

  it("accepts 2 and 4 items and rejects 5", () => {
    expect(MAX_COMPARED_SCENARIOS).toBe(4);
    const keys = ["a", "b", "c", "d", "e"];
    expect(compareScenarios(keys.slice(0, 2).map((k) => item(k))).ok).toBe(
      true,
    );
    expect(compareScenarios(keys.slice(0, 4).map((k) => item(k))).ok).toBe(
      true,
    );
    expect(compareScenarios(keys.map((k) => item(k)))).toEqual({
      ok: false,
      error: { code: "too_many_items" },
    });
  });

  it("rejects duplicate keys", () => {
    expect(compareScenarios([item("a"), item("b"), item("a")])).toEqual({
      ok: false,
      error: { code: "duplicate_keys", keys: ["a"] },
    });
  });

  it("returns errors instead of throwing", () => {
    expect(() => compareScenarios([])).not.toThrow();
  });
});

describe("versions", () => {
  it("is false when all three versions match", () => {
    expect(ok([item("a"), item("b")]).versionsDiffer).toBe(false);
  });

  it.each([
    ["modelVersion", { modelVersion: "0.0.9" }],
    ["registryVersion", { registryVersion: "0" }],
    ["datasetVersion", { datasetVersion: "2027" }],
  ])("is true when only the %s differs", (_name, over) => {
    expect(ok([item("a"), item("b", {}, over)]).versionsDiffer).toBe(true);
  });
});

describe("no judgement", () => {
  it("never produces a ranking, score or winner field", () => {
    const comparison = ok([
      item("a"),
      item("b", { "labor.availability": 100 }),
    ]);
    const names: string[] = [];
    const walk = (value: unknown) => {
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          names.push(key);
          walk(child);
        }
      }
    };
    walk(comparison);
    expect(names.join(" ")).not.toMatch(
      /rank|score|best|winner|worst|recommend/i,
    );
  });

  it("does not modify its input", () => {
    const items = [item("a"), item("b", { "labor.availability": 100 })];
    const before = JSON.stringify(items);
    compareScenarios(items);
    expect(JSON.stringify(items)).toBe(before);
  });
});

describe("string values, unused parameters and sector rows (spec 0031)", () => {
  it("compares choice values as strings and marks a differing choice", () => {
    const comparison = ok([
      autoItem("a"),
      autoItem("b", { "economy.reference_country": "DEU" }),
    ]);
    const row = comparison.parameters.find(
      (p) => p.id === "economy.reference_country",
    )!;
    expect(row.values).toEqual(["UKR", "DEU"]);
    expect(row.differs).toBe(true);
    expect(
      comparison.parameters.filter((p) => p.differs).map((p) => p.id),
    ).toEqual(["economy.reference_country"]);
  });

  it("includes the new parameters, with the source as a string", () => {
    const comparison = ok([autoItem("a"), item("b")]);
    const ids = comparison.parameters.map((p) => p.id);
    for (const id of [
      "labor.fte_source",
      "economy.reference_country",
      "needs.relative_to_reference",
      "production.productivity_relative_to_reference",
    ]) {
      expect(ids).toContain(id);
    }
    const source = comparison.parameters.find(
      (p) => p.id === "labor.fte_source",
    )!;
    expect(source.values).toEqual(["auto", "manual"]);
    expect(source.differs).toBe(true);
  });

  it("does not let an unused value make a row differ", () => {
    // Both are auto: the manual percentage is unused and may differ freely.
    const comparison = ok([
      autoItem("a"),
      autoItem("b", { "labor.required_fte_share": 50 }),
    ]);
    const share = comparison.parameters.find(
      (p) => p.id === "labor.required_fte_share",
    )!;
    expect(share.values).toEqual([10, 50]);
    expect(share.used).toEqual([false, false]);
    expect(share.differs).toBe(false);
    // Auto against manual: the percentage is used by one item only.
    const mixed = ok([autoItem("a"), item("b")]);
    const mixedShare = mixed.parameters.find(
      (p) => p.id === "labor.required_fte_share",
    )!;
    expect(mixedShare.used).toEqual([false, true]);
    expect(mixedShare.differs).toBe(true);
  });

  it("has no sector rows when every item is manual", () => {
    expect(ok([item("a"), item("b")]).sectors).toBeNull();
  });

  it("lists the 13 sectors with values, deltas to the baseline and null for no data", () => {
    const comparison = ok([
      autoItem("a"),
      autoItem("b", { "needs.relative_to_reference": 2 }),
    ]);
    expect(comparison.sectors?.map((row) => row.id)).toEqual([...SECTOR_IDS]);
    const industry = comparison.sectors!.find((row) => row.id === "industry")!;
    const [first, second] = industry.values as number[];
    expect(second).toBeCloseTo(first * 2, 6);
    expect(industry.deltas[0]).toBe(0);
    expect(industry.deltas[1]).toBeCloseTo(first, 6);
    const ecology = comparison.sectors!.find((row) => row.id === "ecology")!;
    expect(ecology.values).toEqual([null, null]);
    expect(ecology.deltas).toEqual([null, null]);
  });

  it("shows null sector values for a manual item next to an auto one", () => {
    const comparison = ok([autoItem("a"), item("b")]);
    const industry = comparison.sectors!.find((row) => row.id === "industry")!;
    expect(industry.values[1]).toBeNull();
    expect(industry.deltas[1]).toBeNull();
  });

  it("flags different dataset strings as different versions", () => {
    expect(ok([autoItem("a"), autoItem("b")]).versionsDiffer).toBe(false);
    expect(ok([autoItem("a"), item("b")]).versionsDiffer).toBe(true);
    expect(ok([autoItem("a"), autoItem("b", {})]).versionsDiffer).toBe(false);
  });
});
