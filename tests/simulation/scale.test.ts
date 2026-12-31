// Spec 0024 — slider position <-> value mapping.
import { describe, expect, it } from "vitest";
import { PARAMETERS, getParameter, isChoice } from "@/lib/simulation/registry";
import type { NumericParameterDef } from "@/lib/simulation/types";
import {
  positionToValue,
  snapToStep,
  valueToPosition,
} from "@/lib/simulation/scale";

const numeric = (id: string) => getParameter(id) as NumericParameterDef;
const population = numeric("demography.population_total");
const life = numeric("demography.life_expectancy");
const fte = numeric("labor.required_fte_share");

describe("linear scale", () => {
  it("maps the ends and the middle", () => {
    expect(valueToPosition(life, 50)).toBe(0);
    expect(valueToPosition(life, 100)).toBe(1);
    expect(valueToPosition(life, 75)).toBe(0.5);
    expect(positionToValue(life, 0)).toBe(50);
    expect(positionToValue(life, 1)).toBe(100);
    expect(positionToValue(life, 0.5)).toBe(75);
  });

  it("snaps to the step counted from min, without float noise", () => {
    expect(positionToValue(fte, 0.1)).toBe(10.1);
    expect(snapToStep(fte, 0.34)).toBe(0.3);
    expect(snapToStep(life, 70.4)).toBe(70);
    expect(snapToStep(life, 70.6)).toBe(71);
  });

  it("clamps positions and values to the range", () => {
    expect(positionToValue(life, -3)).toBe(50);
    expect(positionToValue(life, 9)).toBe(100);
    expect(valueToPosition(life, 10)).toBe(0);
    expect(valueToPosition(life, 500)).toBe(1);
    expect(snapToStep(life, 1000)).toBe(100);
  });

  it("treats invalid numbers as the start of the range", () => {
    expect(valueToPosition(life, NaN)).toBe(0);
    expect(positionToValue(life, NaN)).toBe(50);
  });

  it("never snaps past a max that is not on the step grid", () => {
    const odd = { scale: "linear", min: 0, max: 10, step: 3 } as const;
    expect(snapToStep(odd, 10)).toBe(9);
  });
});

describe("log scale", () => {
  it("is logarithmic: the middle position is the geometric mean", () => {
    expect(valueToPosition(population, 1_000)).toBe(0);
    expect(valueToPosition(population, 1_000_000_000)).toBe(1);
    expect(valueToPosition(population, 1_000_000)).toBeCloseTo(0.5, 10);
    expect(positionToValue(population, 0.5)).toBe(1_000_000);
  });

  it("round-trips values, snapped to the step", () => {
    for (const value of [
      1_000, 1_234, 50_000, 1_000_000, 10_000_000, 999_999_999,
    ]) {
      expect(
        positionToValue(population, valueToPosition(population, value)),
      ).toBe(value);
    }
  });

  it("clamps out-of-range values for the slider only", () => {
    expect(valueToPosition(population, 1)).toBe(0);
    expect(valueToPosition(population, 5_000_000_000)).toBe(1);
    expect(positionToValue(population, 2)).toBe(1_000_000_000);
  });

  it("falls back to linear when min is not positive", () => {
    const spec = { scale: "log", min: 0, max: 100, step: 1 } as const;
    expect(valueToPosition(spec, 50)).toBe(0.5);
  });
});

describe("every numeric registry parameter", () => {
  it.each(
    PARAMETERS.filter((p): p is NumericParameterDef => !isChoice(p)).map(
      (p) => [p.id, p] as const,
    ),
  )("%s: default round-trips and ends hit min and max", (_id, def) => {
    expect(positionToValue(def, valueToPosition(def, def.default))).toBe(
      def.default,
    );
    expect(positionToValue(def, 0)).toBe(def.min);
    expect(snapToStep(def, def.max)).toBe(def.max);
  });
});
