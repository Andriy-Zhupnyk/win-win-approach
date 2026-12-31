// Spec 0024 — scenario templates only set values; the id never reaches the engine.
import { describe, expect, it } from "vitest";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";
import {
  TEMPLATES,
  matchTemplate,
  templateInput,
} from "@/lib/simulation/templates";
import { resolveInput } from "@/lib/simulation/validation";

describe("templates", () => {
  it("has the two v0.1 templates", () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual([
      "default_country",
      "reference_example",
    ]);
  });

  it.each(TEMPLATES.map((t) => [t.id, t] as const))(
    "%s resolves to a valid complete input",
    (_id, template) => {
      const resolved = resolveInput(templateInput(template));
      expect(resolved.ok).toBe(true);
      expect(resolved.defaulted).toEqual([]);
    },
  );

  it("default_country is exactly the registry defaults", () => {
    expect(templateInput(TEMPLATES[0])).toEqual(defaultInput());
  });

  it("reference_example is the section 5.3 example", () => {
    const input = templateInput(TEMPLATES[1]);
    expect(input["demography.population_total"]).toBe(1_000_000);
    expect(input["labor.required_fte_share"]).toBe(10);
    const result = runSimulation(input);
    expect(result.periods.necessaryWork).toBeCloseTo(9.735, 3);
    expect(result.periods.workFree).toBeCloseTo(44.265, 3);
  });

  it("gives identical results for identical values, whatever the template", () => {
    // Same values reached through each template or typed by hand.
    for (const template of TEMPLATES) {
      const input = templateInput(template);
      const retyped = { ...input };
      expect(runSimulation(retyped)).toEqual(runSimulation(input));
      expect(JSON.stringify(runSimulation(input))).not.toContain(template.id);
    }
  });

  it("matches a template by exact values and otherwise returns null", () => {
    expect(matchTemplate(templateInput(TEMPLATES[0]))).toBe("default_country");
    expect(matchTemplate(templateInput(TEMPLATES[1]))).toBe(
      "reference_example",
    );
    expect(
      matchTemplate({
        ...templateInput(TEMPLATES[0]),
        "labor.availability": 80,
      }),
    ).toBeNull();
    expect(
      matchTemplate({
        ...templateInput(TEMPLATES[0]),
        "labor.availability": NaN,
      }),
    ).toBeNull();
  });
});
