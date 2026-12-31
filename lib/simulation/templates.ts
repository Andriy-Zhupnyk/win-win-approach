// Scenario templates (spec 0024): named, editable sets of parameter values.
// A template is only a convenience for filling the form: its id never reaches
// the engine, so identical values always give identical results.
//
// Values are partial inputs (parameter id -> value); anything not listed uses
// the registry default. Edit the numbers here; names and descriptions are
// translation keys `simulation.page.templates.<id>.*`.
import { defaultInput, type ParamId, type SimulationInput } from "./registry";

export type TemplateId = "default_country" | "reference_example";

export type SimulationTemplate = {
  id: TemplateId;
  values: Partial<Record<ParamId, number>>;
};

export const TEMPLATES: readonly SimulationTemplate[] = [
  // "Conditional country": the registry defaults, nothing overridden.
  { id: "default_country", values: {} },
  // The worked example from the task description, section 5.3.
  {
    id: "reference_example",
    values: {
      "demography.population_total": 1_000_000,
      "demography.life_expectancy": 70,
      "demography.working_start_age": 16,
      "labor.required_fte_share": 10,
      "labor.availability": 85,
      "labor.vocational_education_years": 1.5,
    },
  },
];

/** The complete input a template stands for (registry defaults + overrides). */
export function templateInput(template: SimulationTemplate): SimulationInput {
  return { ...defaultInput(), ...template.values };
}

/** The template whose values equal `values` exactly, or null ("Custom"). */
export function matchTemplate(
  values: Record<string, number>,
): TemplateId | null {
  for (const template of TEMPLATES) {
    const full: Record<string, number> = templateInput(template);
    if (Object.keys(full).every((id) => Object.is(values[id], full[id]))) {
      return template.id;
    }
  }
  return null;
}
