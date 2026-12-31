// Specs 0023, 0031 — parameter registry: uniqueness, completeness, valid
// defaults, choices, dependencies and translation keys in both locales.
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import uk from "@/messages/uk.json";
import { referenceCountries } from "@/lib/simulation/datasets/employment-rate";
import type { NumericParameterDef } from "@/lib/simulation/types";
import {
  PARAMETERS,
  SECTIONS,
  defaultInput,
  isChoice,
  isParameterActive,
  optionKey,
  paramDescriptionKey,
  paramKeyBase,
  paramNameKey,
  parametersOfSection,
  sectionKeyBase,
  unitKey,
} from "@/lib/simulation/registry";
import { resolveInput } from "@/lib/simulation/validation";

const NUMERIC = PARAMETERS.filter(
  (p): p is NumericParameterDef => !isChoice(p),
);
const CHOICES = PARAMETERS.filter(isChoice);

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
  it("has the v0.1 parameters plus the v0.2 ones, unique, in the documented order", () => {
    const ids = PARAMETERS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "demography.population_total",
      "demography.life_expectancy",
      "demography.working_start_age",
      "demography.children_share",
      "demography.elderly_share",
      "labor.fte_source",
      "labor.required_fte_share",
      "labor.availability",
      "labor.vocational_education_years",
      "labor.target_period_years",
      "labor.upper_working_age_reference",
      "economy.reference_country",
      "needs.relative_to_reference",
      "production.productivity_relative_to_reference",
    ]);
  });

  it("gives every parameter all fields, valid ranges and no text", () => {
    for (const p of PARAMETERS) {
      expect(p.id, p.id).toMatch(/^[a-z_]+\.[a-z_]+$/);
      expect(p.id.startsWith(`${p.section}.`), p.id).toBe(true);
      expect(["slider", "number", "segmented", "select"]).toContain(p.control);
      expect(["basic", "advanced", "research"]).toContain(p.level);
      expect(["assumption", "official"]).toContain(p.sourceType);
      expect(p.active).toBe(true);
      expect(Array.isArray(p.affects)).toBe(true);
      // Names and descriptions are translation keys, never stored here.
      expect(Object.keys(p)).not.toContain("name");
      expect(Object.keys(p)).not.toContain("description");
    }
  });

  it("gives numeric parameters a valid range, scale and step", () => {
    for (const p of NUMERIC) {
      expect(["slider", "number"]).toContain(p.control);
      expect(["linear", "log"]).toContain(p.scale);
      expect(p.min, p.id).toBeLessThan(p.max);
      expect(p.step, p.id).toBeGreaterThan(0);
      if (p.scale === "log") expect(p.min, p.id).toBeGreaterThan(0);
    }
  });

  it("gives choices options whose ids include the default", () => {
    expect(CHOICES.map((p) => p.id)).toEqual([
      "labor.fte_source",
      "economy.reference_country",
    ]);
    for (const p of CHOICES) {
      expect(["segmented", "select"]).toContain(p.control);
      const ids = p.options.map((o) => o.id);
      expect(new Set(ids).size, p.id).toBe(ids.length);
      expect(ids, p.id).toContain(p.default);
    }
  });

  it("offers exactly the reference countries, with UKR as the default", () => {
    const country = CHOICES.find((p) => p.id === "economy.reference_country")!;
    expect(country.options.map((o) => o.id)).toEqual(
      referenceCountries().map((c) => c.code),
    );
    expect(country.default).toBe("UKR");
    expect(country.optionLabels).toBe("country");
    expect(country.sourceType).toBe("official");
  });

  it("declares dependencies on existing choice values only", () => {
    const dependents = PARAMETERS.filter((p) => p.dependsOn).map((p) => p.id);
    expect(dependents).toEqual([
      "labor.required_fte_share",
      "economy.reference_country",
      "needs.relative_to_reference",
      "production.productivity_relative_to_reference",
    ]);
    for (const p of PARAMETERS) {
      if (!p.dependsOn) continue;
      const controller = CHOICES.find((c) => c.id === p.dependsOn!.id);
      expect(controller, p.id).toBeDefined();
      expect(
        controller!.options.map((o) => o.id),
        p.id,
      ).toContain(p.dependsOn.equals);
    }
  });

  it("shows a dependent parameter only while its condition holds", () => {
    const share = PARAMETERS.find((p) => p.id === "labor.required_fte_share")!;
    const country = PARAMETERS.find(
      (p) => p.id === "economy.reference_country",
    )!;
    const auto = { ...defaultInput() };
    const manual = { ...defaultInput(), "labor.fte_source": "manual" };
    expect(isParameterActive(share, auto)).toBe(false);
    expect(isParameterActive(country, auto)).toBe(true);
    expect(isParameterActive(share, manual)).toBe(true);
    expect(isParameterActive(country, manual)).toBe(false);
    // A missing controller means its default.
    expect(isParameterActive(country, {})).toBe(true);
  });

  it("keeps defaults inside the range and on the step", () => {
    for (const p of NUMERIC) {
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
    const population = row(
      "demography.population_total",
    ) as NumericParameterDef;
    expect([population.default, population.min, population.max]).toEqual([
      10_000_000, 1_000, 1_000_000_000,
    ]);
    expect(population.scale).toBe("log");
    const fte = row("labor.required_fte_share") as NumericParameterDef;
    expect([fte.default, fte.min, fte.max, fte.step]).toEqual([
      10, 0.1, 100, 0.1,
    ]);
    expect(row("labor.upper_working_age_reference").level).toBe("advanced");
    // Informational only in this model version.
    expect(row("demography.elderly_share").affects).toEqual([]);
    // Used since 0031: the working-age population of the sector module.
    expect(row("demography.children_share").affects).toEqual([
      "sector_workforce",
    ]);
    // v0.2 defaults.
    expect(row("labor.fte_source").default).toBe("auto");
    for (const id of [
      "needs.relative_to_reference",
      "production.productivity_relative_to_reference",
    ]) {
      expect(row(id).default).toBe(1);
    }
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
    ).toEqual(["demography", "needs", "production", "economy", "labor"]);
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
    }
    for (const p of NUMERIC) expectText(unitKey(p.unit));
    // Option labels of a choice are keys, except country names (localized).
    for (const p of CHOICES) {
      if (p.optionLabels !== "keys") continue;
      for (const option of p.options) expectText(optionKey(p.id, option.id));
    }
  });
});
