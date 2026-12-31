// Spec 0024 — the section list is built from the registry: one component per
// parameter, planned sections without controls, mode filtering.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ParameterSections } from "@/components/simulation/parameter-sections";
import type { SimulationMode } from "@/components/simulation/modes";
import en from "@/messages/en.json";
import {
  PARAMETERS,
  SECTIONS,
  defaultInput,
  isChoice,
  isParameterActive,
} from "@/lib/simulation/registry";
import type { InputValue, ParameterDef } from "@/lib/simulation/types";
import { renderWithIntl } from "../helpers/intl";

function renderSections(
  mode: SimulationMode,
  parameters: readonly ParameterDef[] = PARAMETERS,
  messages: Record<string, unknown> = en,
  errorsById: Record<string, string[]> = {},
  overrides: Record<string, InputValue> = {},
) {
  const values: Record<string, InputValue> = {
    ...defaultInput(),
    ...Object.fromEntries(parameters.map((p) => [p.id, p.default])),
    ...overrides,
  };
  return renderWithIntl(
    <ParameterSections
      sections={SECTIONS}
      parameters={parameters}
      mode={mode}
      values={values}
      errorsById={errorsById}
      onChange={() => undefined}
    />,
    "en",
    messages,
  );
}

/** Numeric controls shown for a level under the default values (auto mode). */
const shownNumeric = (levels: string[]) =>
  PARAMETERS.filter(
    (p) =>
      !isChoice(p) &&
      levels.includes(p.level) &&
      isParameterActive(p, defaultInput()),
  ).length;

const names = () =>
  screen
    .queryAllByRole("spinbutton")
    .map((el) => el.closest("[data-parameter]"));

describe("ParameterSections", () => {
  it("renders all 11 sections in registry order as expandable panels", () => {
    renderSections("basic");
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(SECTIONS.length);
    expect(buttons[0]).toHaveTextContent("Population and demography");
    expect(buttons[6]).toHaveTextContent("Labor and vocational education");
    for (const button of buttons) {
      expect(button).toHaveAttribute("aria-expanded");
      const panel = document.getElementById(
        button.getAttribute("aria-controls")!,
      );
      expect(panel).not.toBeNull();
    }
  });

  it("opens active sections and closes planned ones by default, and toggles them independently", () => {
    renderSections("basic");
    const demography = screen.getByRole("button", {
      name: /Population and demography/,
    });
    const resources = screen.getByRole("button", { name: /Natural resources/ });
    expect(demography).toHaveAttribute("aria-expanded", "true");
    expect(resources).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(resources);
    expect(resources).toHaveAttribute("aria-expanded", "true");
    expect(demography).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(demography);
    expect(demography).toHaveAttribute("aria-expanded", "false");
  });

  it("gives planned sections a badge and a description but no controls", () => {
    renderSections("research");
    const resources = screen.getByRole("button", { name: /Natural resources/ });
    expect(within(resources).getByText("Planned")).toBeInTheDocument();
    fireEvent.click(resources);
    const panel = document.getElementById(
      resources.getAttribute("aria-controls")!,
    )!;
    expect(panel).toBeVisible();
    expect(
      within(panel).getByText(/Planned: available resources/),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole("spinbutton")).toBeNull();
    expect(within(panel).queryByRole("slider")).toBeNull();
    expect(panel.textContent).not.toMatch(/\d/);
  });

  it("filters parameters by mode: basic < advanced", () => {
    const { unmount } = renderSections("basic");
    expect(
      screen.queryByRole("spinbutton", { name: "Children share" }),
    ).toBeNull();
    expect(
      screen.getByRole("spinbutton", { name: "Life expectancy" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(
      shownNumeric(["basic"]),
    );
    unmount();

    renderSections("advanced");
    expect(
      screen.getByRole("spinbutton", { name: "Children share" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("spinbutton")).toHaveLength(
      shownNumeric(["basic", "advanced"]),
    );
  });

  it("makes the needs, production and economy sections active", () => {
    renderSections("basic");
    for (const name of [
      /Needs and standard/,
      /Production, technology/,
      /Economic structure/,
    ]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-expanded", "true");
      expect(within(button).queryByText("Planned")).toBeNull();
    }
  });

  it("renders the choices: a segmented source and a country select", () => {
    renderSections("basic");
    const source = screen.getByRole("radio", {
      name: "From reference country",
    });
    expect(source).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Manual percentage" }),
    ).not.toBeChecked();
    const country = screen.getByRole("combobox", { name: "Reference country" });
    expect(country).toHaveValue("UKR");
    expect(
      within(country).getByRole("option", { name: "Ukraine" }),
    ).toBeInTheDocument();
  });

  it("hides the dependent parameters with a one-line note", () => {
    const { unmount } = renderSections("basic");
    // Auto: the manual percentage is replaced by its note, the factors show.
    expect(
      screen.queryByRole("spinbutton", {
        name: "Required workforce (FTE share)",
      }),
    ).toBeNull();
    expect(
      document.querySelector(
        '[data-parameter-inactive="labor.required_fte_share"]',
      ),
    ).toHaveTextContent(
      "Required workforce (FTE share) is used only when “Workforce source” is “Manual percentage”.",
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Needs relative to the reference country",
      }),
    ).toBeInTheDocument();
    unmount();

    renderSections(
      "basic",
      PARAMETERS,
      en,
      {},
      { "labor.fte_source": "manual" },
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Required workforce (FTE share)",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Reference country" }),
    ).toBeNull();
    expect(
      screen.queryByRole("spinbutton", {
        name: "Needs relative to the reference country",
      }),
    ).toBeNull();
    expect(
      document.querySelector(
        '[data-parameter-inactive="economy.reference_country"]',
      ),
    ).not.toBeNull();
  });

  it("shows a parameter added to the registry with no UI change", () => {
    const added: ParameterDef = {
      id: "labor.test_extra_parameter",
      section: "labor",
      control: "slider",
      scale: "linear",
      unit: "years",
      default: 3,
      min: 0,
      max: 10,
      step: 1,
      level: "basic",
      sourceType: "assumption",
      calibrationStatus: "uncalibrated",
      affects: [],
      active: true,
    };
    const messages = structuredClone(en) as typeof en;
    (messages.simulation.params as Record<string, unknown>)[
      "labor_test_extra_parameter"
    ] = { name: "Extra test parameter", description: "Only in this test." };

    renderSections("basic", [...PARAMETERS, added], messages);
    expect(
      screen.getByRole("spinbutton", { name: "Extra test parameter" }),
    ).toHaveValue(3);
    expect(screen.getByText("Only in this test.")).toBeInTheDocument();
    expect(names().length).toBe(shownNumeric(["basic"]) + 1);
  });

  it("keeps a section with an invalid value open", () => {
    renderSections("basic", PARAMETERS, en, {
      "labor.availability": ["Must be at most 100."],
    });
    const labor = screen.getByRole("button", { name: /Labor and vocational/ });
    fireEvent.click(labor);
    expect(labor).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Must be at most 100.")).toBeVisible();
  });
});
