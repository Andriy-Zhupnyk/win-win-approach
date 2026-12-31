// Spec 0031 — upgradeInput: stored 0.1.x inputs mean what they meant.
import { describe, expect, it } from "vitest";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";
import { upgradeInput } from "@/lib/simulation/upgrade";
import { resolveInput } from "@/lib/simulation/validation";
import regressionV01 from "./fixtures/regression-v0.1.json";

// What a 0.1.0 scenario stored: the ten v0.1 values, nothing else.
const V01_INPUT = {
  "demography.population_total": 1_000_000,
  "demography.life_expectancy": 70,
  "demography.working_start_age": 16,
  "demography.children_share": 20,
  "demography.elderly_share": 15,
  "labor.required_fte_share": 10,
  "labor.availability": 85,
  "labor.vocational_education_years": 1.5,
  "labor.target_period_years": 10,
  "labor.upper_working_age_reference": 65,
};

describe("upgradeInput", () => {
  it("opens a 0.1.x input in manual mode with the new parameters at defaults", () => {
    for (const version of ["0.1.0", "0.1.7", "0.1"]) {
      const upgraded = upgradeInput(V01_INPUT, version);
      expect(upgraded["labor.fte_source"]).toBe("manual");
      expect(upgraded["economy.reference_country"]).toBe("UKR");
      expect(upgraded["needs.relative_to_reference"]).toBe(1);
      expect(upgraded["production.productivity_relative_to_reference"]).toBe(1);
      expect(upgraded["labor.required_fte_share"]).toBe(10);
    }
  });

  it("keeps every stored value as it is", () => {
    const upgraded = upgradeInput(
      { ...V01_INPUT, "demography.life_expectancy": 81 },
      "0.1.0",
    );
    expect(upgraded["demography.life_expectancy"]).toBe(81);
    expect(Object.keys(upgraded).sort()).toEqual(
      Object.keys(defaultInput()).sort(),
    );
  });

  it("does not force manual on an input from the current model", () => {
    const stored = { ...defaultInput(), "labor.fte_source": "auto" };
    expect(upgradeInput(stored, "0.2.0")["labor.fte_source"]).toBe("auto");
    expect(
      upgradeInput({ ...stored, "labor.fte_source": "manual" }, "0.2.0")[
        "labor.fte_source"
      ],
    ).toBe("manual");
    // Not a 0.1 version: no override either.
    expect(upgradeInput({}, "0.10.0")["labor.fte_source"]).toBe("auto");
  });

  it("is idempotent and does not mutate its input", () => {
    const copy = structuredClone(V01_INPUT);
    const once = upgradeInput(V01_INPUT, "0.1.0");
    expect(V01_INPUT).toEqual(copy);
    expect(upgradeInput(once, "0.1.0")).toEqual(once);
  });

  it("gives the same numbers as the v0.1 result for every v0.1 fixture", () => {
    for (const entry of regressionV01) {
      const stored = { ...defaultInput(), ...entry.input };
      // A real 0.1.0 row had no new keys; drop them as the old code did.
      const old = Object.fromEntries(
        Object.entries(stored).filter(([id]) => id in V01_INPUT),
      );
      const upgraded = upgradeInput(old, "0.1.0");
      const resolved = resolveInput(upgraded);
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) continue;
      const result = runSimulation(resolved.input);
      expect(result.periods.necessaryWork).toBe(
        entry.result.periods.necessaryWork,
      );
      expect(result.workforce.requiredFte).toBe(
        entry.result.workforce.requiredFte,
      );
      expect(result.periods.workFree).toBe(entry.result.periods.workFree);
      expect(result.status).toBe(entry.result.status);
    }
  });
});
