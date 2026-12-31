// Spec 0024 — the generic control: any registry parameter, one component.
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ParameterControl } from "@/components/simulation/parameter-control";
import { getParameter } from "@/lib/simulation/registry";
import type { ParameterDef } from "@/lib/simulation/types";
import { renderWithIntl } from "../helpers/intl";

const life = getParameter("demography.life_expectancy")!;
const population = getParameter("demography.population_total")!;
const children = getParameter("demography.children_share")!;

function renderControl(
  def: ParameterDef,
  value: number,
  extra: { errors?: string[]; research?: boolean } = {},
) {
  const onChange = vi.fn();
  renderWithIntl(
    <ParameterControl
      def={def}
      value={value}
      errors={extra.errors ?? []}
      research={extra.research ?? false}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe("ParameterControl", () => {
  it("shows the translated name, description, unit, range and the assumption marker", () => {
    renderControl(life, 70);
    expect(screen.getByLabelText("Life expectancy")).toBeInTheDocument();
    expect(screen.getByText(/Average length of life/)).toBeInTheDocument();
    expect(screen.getByText("years")).toBeInTheDocument();
    expect(
      screen.getByText("Allowed range: 50 to 100 years"),
    ).toBeInTheDocument();
    expect(screen.getByText("Scenario assumption")).toBeInTheDocument();
  });

  it("keeps the slider and the number input in sync", () => {
    const onChange = renderControl(life, 70);
    const number = screen.getByRole("spinbutton", { name: "Life expectancy" });
    const slider = screen.getByRole("slider", {
      name: "Life expectancy, slider",
    });
    expect(number).toHaveValue(70);
    expect(slider).toHaveValue("70");

    fireEvent.change(slider, { target: { value: "82" } });
    expect(onChange).toHaveBeenLastCalledWith(life.id, 82);
    fireEvent.change(number, { target: { value: "91" } });
    expect(onChange).toHaveBeenLastCalledWith(life.id, 91);
  });

  it("reports an empty number input as NaN and shows it empty", () => {
    const onChange = renderControl(life, NaN);
    const number = screen.getByRole("spinbutton", { name: "Life expectancy" });
    expect(number).toHaveValue(null);
    fireEvent.change(number, { target: { value: "55" } });
    expect(onChange).toHaveBeenLastCalledWith(life.id, 55);
  });

  it("does not clamp: a value outside the range stays in the number input", () => {
    renderControl(life, 500);
    expect(
      screen.getByRole("spinbutton", { name: "Life expectancy" }),
    ).toHaveValue(500);
  });

  it("uses a log slider for a log number parameter and snaps to the step", () => {
    const onChange = renderControl(population, 1_000_000);
    const slider = screen.getByRole("slider", {
      name: "Total population, slider",
    });
    expect(slider).toHaveValue("500");
    fireEvent.change(slider, { target: { value: "1000" } });
    expect(onChange).toHaveBeenLastCalledWith(population.id, 1_000_000_000);
    fireEvent.change(slider, { target: { value: "0" } });
    expect(onChange).toHaveBeenLastCalledWith(population.id, 1_000);
  });

  it("renders a linear number parameter without a slider", () => {
    renderControl({ ...children, control: "number" }, 20);
    expect(screen.getByRole("spinbutton")).toBeInTheDocument();
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });

  it("ties errors to the input with aria-describedby", () => {
    renderControl(life, 500, { errors: ["Must be at most 100."] });
    const number = screen.getByRole("spinbutton", { name: "Life expectancy" });
    expect(number).toHaveAttribute("aria-invalid", "true");
    expect(number).toHaveAccessibleDescription(/Must be at most 100\./);
  });

  it("hides research details outside research mode", () => {
    renderControl(life, 70, { research: false });
    expect(
      screen.queryByText("demography.life_expectancy"),
    ).not.toBeInTheDocument();
  });

  it("shows id, source type, calibration and modules in research mode", () => {
    renderControl(life, 70, { research: true });
    expect(screen.getByText("demography.life_expectancy")).toBeInTheDocument();
    expect(screen.getByText("Assumption")).toBeInTheDocument();
    expect(screen.getByText("Uncalibrated")).toBeInTheDocument();
    expect(screen.getByText("Workforce balance")).toBeInTheDocument();
  });

  it("says informational-only for a parameter no module reads", () => {
    renderControl(children, 20, { research: true });
    expect(screen.getByText("none (informational only)")).toBeInTheDocument();
  });

  it.each(["radio", "select", "checkbox", "segmented"] as const)(
    "fails loudly for the unsupported control kind %s",
    (control) => {
      const spy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      expect(() => renderControl({ ...life, control }, 70)).toThrow(
        /not supported/,
      );
      spy.mockRestore();
    },
  );
});
