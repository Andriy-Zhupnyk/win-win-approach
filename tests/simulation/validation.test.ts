// Spec 0023 — resolveInput: defaults, every error code, cross-field conflicts.
import { describe, expect, it } from "vitest";
import { PARAMETERS, defaultInput } from "@/lib/simulation/registry";
import { resolveInput } from "@/lib/simulation/validation";

function errorsFor(partial: Record<string, unknown>) {
  const result = resolveInput(partial);
  return result.ok ? [] : result.errors;
}

describe("resolveInput", () => {
  it("fills every missing id with its default and lists them", () => {
    const result = resolveInput({});
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input).toEqual(defaultInput());
    expect(result.defaulted).toEqual(PARAMETERS.map((p) => p.id));
  });

  it("keeps given values and only lists the missing ones as defaulted", () => {
    const result = resolveInput({ "demography.life_expectancy": 80 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input["demography.life_expectancy"]).toBe(80);
    expect(result.defaulted).not.toContain("demography.life_expectancy");
    expect(result.defaulted).toHaveLength(PARAMETERS.length - 1);
  });

  it("treats an explicit undefined as missing", () => {
    const result = resolveInput({ "labor.availability": undefined });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.defaulted).toContain("labor.availability");
  });

  it("reports an unknown id", () => {
    expect(errorsFor({ "automation.level": 3 })).toEqual([
      { code: "unknown_parameter", ids: ["automation.level"] },
    ]);
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
    ["a string", "70"],
    ["null", null],
    ["a boolean", true],
  ])("reports not_a_number for %s", (_label, value) => {
    expect(errorsFor({ "demography.life_expectancy": value })).toEqual([
      { code: "not_a_number", ids: ["demography.life_expectancy"] },
    ]);
  });

  it("reports below_min and above_max", () => {
    expect(errorsFor({ "demography.life_expectancy": 49 })).toEqual([
      { code: "below_min", ids: ["demography.life_expectancy"] },
    ]);
    expect(errorsFor({ "demography.life_expectancy": 101 })).toEqual([
      { code: "above_max", ids: ["demography.life_expectancy"] },
    ]);
    expect(errorsFor({ "demography.population_total": 999 })[0].code).toBe(
      "below_min",
    );
    expect(
      errorsFor({ "demography.population_total": 1_000_000_001 })[0].code,
    ).toBe("above_max");
  });

  it("reports off_step but tolerates floating-point noise", () => {
    expect(errorsFor({ "demography.life_expectancy": 70.5 })).toEqual([
      { code: "off_step", ids: ["demography.life_expectancy"] },
    ]);
    expect(errorsFor({ "labor.required_fte_share": 10.05 })[0].code).toBe(
      "off_step",
    );
    // 0.1 steps from a 0.1 minimum: 0.3 is (0.3 - 0.1) / 0.1 = 2.0000000000000004.
    expect(errorsFor({ "labor.required_fte_share": 0.3 })).toEqual([]);
    expect(errorsFor({ "labor.vocational_education_years": 2.3 })).toEqual([]);
    expect(errorsFor({ "demography.population_total": 1234.5 })[0].code).toBe(
      "off_step",
    );
  });

  it("accepts the range limits themselves", () => {
    for (const p of PARAMETERS) {
      expect(
        errorsFor({ [p.id]: p.min }).filter((e) => e.code !== "conflict"),
      ).toEqual([]);
      expect(
        errorsFor({ [p.id]: p.max }).filter((e) => e.code !== "conflict"),
      ).toEqual([]);
    }
  });

  // With the v0.1 ranges (children and elderly up to 50, start age up to 25,
  // life expectancy from 50, reference age from 50) a conflict cannot occur
  // on its own: the per-parameter range errors come first. The cross-field
  // rules still run on out-of-range numbers, which guards later range changes,
  // so each rule is exercised here together with the range errors it implies.
  it("accepts the largest valid combinations (no conflict)", () => {
    expect(
      errorsFor({
        "demography.children_share": 50,
        "demography.elderly_share": 50,
        "demography.working_start_age": 25,
        "demography.life_expectancy": 50,
        "labor.upper_working_age_reference": 50,
      }),
    ).toEqual([]);
  });

  it("reports children + elderly above 100 %", () => {
    const errors = errorsFor({
      "demography.children_share": 60,
      "demography.elderly_share": 45,
    });
    expect(errors).toContainEqual({
      code: "conflict",
      ids: ["demography.children_share", "demography.elderly_share"],
      rule: "population_shares_exceed_100",
    });
    expect(errors.filter((e) => e.code === "conflict")).toHaveLength(1);
  });

  it("reports working_start_age >= life_expectancy", () => {
    for (const lifeExpectancy of [16, 10]) {
      expect(
        errorsFor({
          "demography.working_start_age": 16,
          "demography.life_expectancy": lifeExpectancy,
        }),
      ).toContainEqual({
        code: "conflict",
        ids: ["demography.working_start_age", "demography.life_expectancy"],
        rule: "working_start_age_not_below_life_expectancy",
      });
    }
  });

  it("reports upper_working_age_reference <= working_start_age", () => {
    for (const upperAge of [16, 10]) {
      expect(
        errorsFor({
          "labor.upper_working_age_reference": upperAge,
          "demography.working_start_age": 16,
        }),
      ).toContainEqual({
        code: "conflict",
        ids: [
          "labor.upper_working_age_reference",
          "demography.working_start_age",
        ],
        rule: "upper_working_age_not_above_start_age",
      });
    }
  });

  it("skips a conflict when one of its values is not a number", () => {
    const errors = errorsFor({
      "demography.children_share": "lots",
      "demography.elderly_share": 99,
    });
    expect(errors.some((e) => e.code === "conflict")).toBe(false);
  });

  it("reports one error per offending id, in registry order", () => {
    const errors = errorsFor({
      "labor.availability": 101,
      "demography.life_expectancy": "x",
      mystery: 1,
    });
    expect(errors).toEqual([
      { code: "not_a_number", ids: ["demography.life_expectancy"] },
      { code: "above_max", ids: ["labor.availability"] },
      { code: "unknown_parameter", ids: ["mystery"] },
    ]);
  });
});
