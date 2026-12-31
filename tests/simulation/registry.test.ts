// Spec 0023 — parameter registry: uniqueness, completeness, valid defaults
// and translation keys in both locales.
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";
import {
  PARAMETERS,
  SECTIONS,
  defaultInput,
  paramDescriptionKey,
  paramKeyBase,
  paramNameKey,
  parametersOfSection,
  sectionKeyBase,
  unitKey,
} from "@/lib/simulation/registry";
import { resolveInput } from "@/lib/simulation/validation";

function lookup(messages: unknown, dotted: string): unknown {
  return dotted
    .split(".")
    .reduce<unknown>(
      (node, key) =>
        node !== null && typeof node === "object"
          ? (node as Record<string, unknown>)[key]
          : undefined,
      messages,
    );
}

function expectText(key: string) {
  for (const [locale, messages] of [
    ["en", en],
    ["uk", uk],
  ] as const) {
    const value = lookup(messages, key);
    expect(
      typeof value === "string" && value.length > 0,
      `${locale}.json is missing "${key}"`,
    ).toBe(true);
  }
}

describe("simulation registry", () => {
  it("has the ten v0.1 parameters with unique ids, in the documented order", () => {
    const ids = PARAMETERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "demography.population_total",
      "demography.life_expectancy",
      "demography.working_start_age",
      "demography.children_share",
      "demography.elderly_share",
      "labor.required_fte_share",
      "labor.availability",
      "labor.vocational_education_years",
      "labor.target_period_years",
      "labor.upper_working_age_reference",
    ]);
  });

  it("gives every parameter all fields, valid ranges and no text", () => {
    for (const p of PARAMETERS) {
      expect(p.id, p.id).toMatch(/^[a-z_]+\.[a-z_]+$/);
      expect(p.id.startsWith(`${p.section}.`), p.id).toBe(true);
      expect(["slider", "number"]).toContain(p.control);
      expect(["linear", "log"]).toContain(p.scale);
      expect(["basic", "advanced", "research"]).toContain(p.level);
      expect(p.sourceType).toBe("assumption");
      expect(p.calibrationStatus).toBe("uncalibrated");
      expect(p.active).toBe(true);
      expect(Array.isArray(p.affects)).toBe(true);
      expect(p.min, p.id).toBeLessThan(p.max);
      expect(p.step, p.id).toBeGreaterThan(0);
      if (p.scale === "log") expect(p.min, p.id).toBeGreaterThan(0);
      // Names and descriptions are translation keys, never stored here.
      expect(Object.keys(p)).not.toContain("name");
      expect(Object.keys(p)).not.toContain("description");
    }
  });

  it("keeps defaults inside the range and on the step", () => {
    for (const p of PARAMETERS) {
      expect(p.default, p.id).toBeGreaterThanOrEqual(p.min);
      expect(p.default, p.id).toBeLessThanOrEqual(p.max);
      const steps = (p.default - p.min) / p.step;
      expect(Math.abs(steps - Math.round(steps)), p.id).toBeLessThan(1e-9);
    }
    const resolved = resolveInput(defaultInput());
    expect(resolved.ok).toBe(true);
  });

  it("matches the v0.1 table (defaults, ranges, steps, levels)", () => {
    const row = (id: string) => PARAMETERS.find((p) => p.id === id)!;
    const population = row("demography.population_total");
    expect([population.default, population.min, population.max]).toEqual([
      10_000_000, 1_000, 1_000_000_000,
    ]);
    expect(population.scale).toBe("log");
    const fte = row("labor.required_fte_share");
    expect([fte.default, fte.min, fte.max, fte.step]).toEqual([
      10, 0.1, 100, 0.1,
    ]);
    expect(row("labor.upper_working_age_reference").level).toBe("advanced");
    // Informational only in this model version.
    expect(row("demography.children_share").affects).toEqual([]);
    expect(row("demography.elderly_share").affects).toEqual([]);
  });

  it("lists the 11 sections; only those with a calculation are active", () => {
    expect(SECTIONS).toHaveLength(11);
    expect(new Set(SECTIONS.map((s) => s.id)).size).toBe(11);
    for (const section of SECTIONS) {
      const params = parametersOfSection(section.id);
      if (section.status === "active") {
        expect(params.length, section.id).toBeGreaterThan(0);
      } else {
        expect(params, `${section.id} is planned`).toEqual([]);
      }
    }
    expect(
      SECTIONS.filter((s) => s.status === "active").map((s) => s.id),
    ).toEqual(["demography", "labor"]);
    for (const p of PARAMETERS) {
      expect(SECTIONS.find((s) => s.id === p.section)?.status).toBe("active");
    }
  });

  it("derives translation keys by convention", () => {
    expect(paramKeyBase("demography.life_expectancy")).toBe(
      "simulation.params.demography_life_expectancy",
    );
    expect(paramNameKey("labor.availability")).toBe(
      "simulation.params.labor_availability.name",
    );
  });

  it("has translations in both locales for sections, parameters and units", () => {
    for (const section of SECTIONS) {
      expectText(`${sectionKeyBase(section.id)}.name`);
      expectText(`${sectionKeyBase(section.id)}.description`);
    }
    for (const p of PARAMETERS) {
      expectText(paramNameKey(p.id));
      expectText(paramDescriptionKey(p.id));
      expectText(unitKey(p.unit));
    }
  });
});
