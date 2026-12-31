// Spec 0024 — the client workbench: run, validation, stale notice, reset,
// infeasible rendering, templates and modes.
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SimulationWorkbench } from "@/components/simulation/simulation-workbench";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";
import { renderWithIntl } from "../helpers/intl";

const NAMES = {
  population: "Total population",
  life: "Life expectancy",
  availability: "Availability for work",
  children: "Children share",
  elderly: "Elderly share",
} as const;

const input = (name: string) => screen.getByRole("spinbutton", { name });
const setValue = (name: string, value: string) =>
  fireEvent.change(input(name), { target: { value } });
const run = () =>
  fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
const reset = () =>
  fireEvent.click(screen.getByRole("button", { name: "Reset settings" }));
const text = (testId: string) => screen.getByTestId(testId).textContent;
const STALE =
  "Settings have changed. Run the simulation again to update the results.";

const fmt = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const fmt0 = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

describe("SimulationWorkbench", () => {
  it("starts with defaults, an empty state and no result, notice or Save/Load buttons", () => {
    renderWithIntl(<SimulationWorkbench />);
    const defaults = defaultInput();
    expect(input(NAMES.life)).toHaveValue(
      defaults["demography.life_expectancy"],
    );
    expect(screen.getByTestId("empty")).toBeInTheDocument();
    expect(screen.queryByTestId("results")).toBeNull();
    expect(screen.queryByText(STALE)).toBeNull();
    for (const label of [/save/i, /load/i, /compare/i, /export/i, /share/i]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
  });

  it("shows exactly the numbers runSimulation returns for the defaults", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    const direct = runSimulation(defaultInput());
    expect(text("necessary-work")).toBe(
      `${fmt.format(direct.periods.necessaryWork!)} years`,
    );
    expect(text("work-free")).toBe(
      `${fmt.format(direct.periods.workFree!)} years`,
    );
    expect(text("end-age")).toBe(fmt.format(direct.periods.endAge!));
    expect(text("free-share")).toBe("63.2%");
    expect(text("fte")).toBe(fmt0.format(direct.workforce.requiredFte));
    expect(text("people-required")).toBe(
      `${fmt0.format(direct.workforce.peopleRequired!)} people`,
    );
    expect(text("annual-cohort")).toBe(
      `${fmt0.format(direct.workforce.annualCohort)} people`,
    );
    expect(text("necessary-work")).toBe("9.7 years");
    expect(text("work-free")).toBe("44.3 years");
    // FTE and head-count are separate, labeled values.
    expect(screen.getByText("Full-time equivalents (FTE)")).toBeInTheDocument();
    expect(
      screen.getByText("People required (head-count)"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("versions")).toHaveTextContent(
      `Model version ${direct.modelVersion}, registry version ${direct.registryVersion}`,
    );
  });

  it("shows the life-cycle bar, warnings, the not-proof statement and unavailable results without numbers", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    expect(
      within(screen.getByTestId("life-cycle")).getByRole("img"),
    ).toHaveAccessibleName(
      /childhood from age 0 to 16, working period from 16 to 25\.7, work-free period from 25\.7 to 70/,
    );
    expect(text("no-proof")).toMatch(/does not prove/);
    expect(screen.getByTestId("warnings")).toHaveTextContent(
      /simplified model/,
    );
    const unavailable = screen.getByTestId("unavailable");
    expect(within(unavailable).getAllByRole("listitem")).toHaveLength(7);
    expect(unavailable.textContent).not.toMatch(/\d/);
    expect(screen.getByTestId("rating")).toHaveTextContent("Target GS");
  });

  it("collapses assumptions and limitations by default", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    const assumptions = screen.getByText("Assumptions").closest("details")!;
    expect(assumptions).not.toHaveAttribute("open");
    expect(
      screen.getByText("Limitations").closest("details"),
    ).not.toHaveAttribute("open");
    fireEvent.click(screen.getByText("Assumptions"));
    expect(assumptions.textContent).toMatch(/scenario assumption/);
  });

  it("blocks the run on invalid values, explains them and keeps the previous result", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    const before = text("necessary-work");

    setValue(NAMES.availability, "150");
    run();

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Availability for work: Must be at most 100\./,
    );
    expect(input(NAMES.availability)).toHaveAttribute("aria-invalid", "true");
    expect(input(NAMES.availability)).toHaveAccessibleDescription(
      /Must be at most 100/,
    );
    expect(text("necessary-work")).toBe(before);

    // Fixing the control removes its error.
    setValue(NAMES.availability, "80");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reports an empty field and an off-step value instead of clamping", () => {
    renderWithIntl(<SimulationWorkbench />);
    setValue(NAMES.life, "");
    run();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Life expectancy: Enter a number\./,
    );
    expect(screen.queryByTestId("results")).toBeNull();

    setValue(NAMES.life, "70.5");
    run();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /whole number of steps of 1/,
    );
    expect(input(NAMES.life)).toHaveValue(70.5);
  });

  it("reveals a control hidden by the mode when it holds an invalid value", () => {
    renderWithIntl(<SimulationWorkbench />);
    fireEvent.click(screen.getByRole("radio", { name: "Advanced" }));
    setValue(NAMES.children, "99");
    fireEvent.click(screen.getByRole("radio", { name: "Basic" }));
    expect(
      screen.queryByRole("spinbutton", { name: NAMES.children }),
    ).toBeNull();

    run();
    expect(screen.getByRole("radio", { name: "Advanced" })).toBeChecked();
    expect(input(NAMES.children)).toHaveAccessibleDescription(
      /Must be at most 50/,
    );
  });

  it("keeps the old result on edit, shows the stale notice and clears it when values match again or after a new run", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    const before = text("necessary-work");

    setValue(NAMES.life, "80");
    expect(screen.getByRole("status")).toHaveTextContent(STALE);
    expect(text("necessary-work")).toBe(before);

    setValue(NAMES.life, "70");
    expect(screen.queryByText(STALE)).toBeNull();

    setValue(NAMES.life, "80");
    expect(screen.getByText(STALE)).toBeInTheDocument();
    run();
    expect(screen.queryByText(STALE)).toBeNull();
    expect(text("necessary-work")).not.toBe(before);
  });

  it("resets to the defaults, clears errors and keeps the displayed result", () => {
    renderWithIntl(<SimulationWorkbench />);
    run();
    const before = text("necessary-work");
    setValue(NAMES.life, "90");
    setValue(NAMES.availability, "150");
    run();
    expect(screen.getByRole("alert")).toBeInTheDocument();

    reset();
    expect(input(NAMES.life)).toHaveValue(70);
    expect(input(NAMES.availability)).toHaveValue(85);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(text("necessary-work")).toBe(before);
    expect(screen.queryByText(STALE)).toBeNull();
    expect(screen.getByRole("combobox", { name: "Template" })).toHaveValue(
      "default_country",
    );
  });

  it("shows an explanation, and no free period, end age or life cycle, when infeasible", () => {
    renderWithIntl(<SimulationWorkbench />);
    setValue(NAMES.availability, "0");
    run();
    const box = screen.getByTestId("infeasible");
    expect(box).toHaveTextContent("This scenario is infeasible");
    expect(box).toHaveTextContent(/no available workforce/);
    for (const id of [
      "work-free",
      "end-age",
      "free-share",
      "life-cycle",
      "necessary-work",
    ]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(text("people-required")).toMatch(/Not available/);
    expect(text("fte")).toBe("1,000,000");
    expect(screen.getByTestId("rating")).toHaveTextContent("Critical");
  });

  it("explains an infeasible scenario that exceeds the lifespan, never showing a capped 49", () => {
    renderWithIntl(<SimulationWorkbench />);
    setValue("Required workforce (FTE share)", "100");
    setValue(NAMES.life, "50");
    run();
    expect(screen.getByTestId("infeasible")).toHaveTextContent(
      /does not fit into the/,
    );
    expect(screen.queryByTestId("work-free")).toBeNull();
    expect(screen.getByTestId("results").textContent).not.toMatch(/\b49\b/);
  });

  describe("templates", () => {
    it("replaces the values, keeps the result, and shows Custom after an edit", () => {
      renderWithIntl(<SimulationWorkbench />);
      run();
      const before = text("necessary-work");
      const select = screen.getByRole("combobox", { name: "Template" });
      expect(select).toHaveValue("default_country");

      fireEvent.change(select, { target: { value: "reference_example" } });
      expect(input(NAMES.population)).toHaveValue(1_000_000);
      expect(select).toHaveValue("reference_example");
      expect(text("necessary-work")).toBe(before);
      expect(screen.getByText(STALE)).toBeInTheDocument();

      setValue(NAMES.life, "71");
      expect(select).toHaveValue("custom");
      expect(
        within(select).getByRole("option", { name: "Custom" }),
      ).toBeInTheDocument();

      setValue(NAMES.life, "70");
      expect(select).toHaveValue("reference_example");
      expect(
        within(select).queryByRole("option", { name: "Custom" }),
      ).toBeNull();
    });

    it("gives 9.7 and 44.3 years for the reference example", () => {
      renderWithIntl(<SimulationWorkbench />);
      fireEvent.change(screen.getByRole("combobox", { name: "Template" }), {
        target: { value: "reference_example" },
      });
      run();
      expect(text("necessary-work")).toBe("9.7 years");
      expect(text("work-free")).toBe("44.3 years");
    });
  });

  describe("modes", () => {
    it("keeps hidden values and uses them in the run", () => {
      renderWithIntl(<SimulationWorkbench />);
      fireEvent.click(screen.getByRole("radio", { name: "Advanced" }));
      setValue(NAMES.children, "30");
      fireEvent.click(screen.getByRole("radio", { name: "Basic" }));
      expect(
        screen.queryByRole("spinbutton", { name: NAMES.children }),
      ).toBeNull();
      run();
      expect(
        within(screen.getByTestId("results")).getByText(
          /30%, 3,000,000 people/,
        ),
      ).toBeInTheDocument();
    });

    it("shows parameter details, model versions and the assumptions list in research mode", () => {
      renderWithIntl(<SimulationWorkbench />);
      expect(screen.queryByTestId("research-versions")).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: "Research" }));
      expect(
        screen.getByText("demography.life_expectancy"),
      ).toBeInTheDocument();
      expect(screen.getByTestId("research-versions")).toHaveTextContent(
        /Model version 0\.1\.0/,
      );
      run();
      expect(
        screen.getByText("Assumptions").closest("details"),
      ).toHaveAttribute("open");
    });

    it("supports keyboard-reachable sections with aria-expanded", () => {
      renderWithIntl(<SimulationWorkbench />);
      const button = screen.getByRole("button", {
        name: /Climate and environment/,
      });
      expect(button).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "true");
    });
  });

  it("formats numbers and text for the Ukrainian locale", () => {
    renderWithIntl(<SimulationWorkbench />, "uk");
    fireEvent.click(
      screen.getByRole("button", { name: "Запустити симуляцію" }),
    );
    expect(text("necessary-work")).toBe("9,7 р.");
    expect(text("work-free")).toBe("44,3 р.");
    expect(
      screen.getByRole("button", { name: "Скинути налаштування" }),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("spinbutton", { name: "Очікувана тривалість життя" }),
      {
        target: { value: "80" },
      },
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Налаштування змінено. Запустіть симуляцію повторно.",
    );
  });
});
