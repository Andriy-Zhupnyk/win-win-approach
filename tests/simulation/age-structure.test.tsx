// Spec 0024 — the age-structure diagram always sums to 100 % and to the population.
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgeStructure } from "@/components/simulation/age-structure";
import { defaultInput } from "@/lib/simulation/registry";
import type { InputValue } from "@/lib/simulation/types";
import { renderWithIntl } from "../helpers/intl";

function values(
  patch: Record<string, InputValue> = {},
): Record<string, InputValue> {
  return { ...defaultInput(), ...patch };
}

describe("AgeStructure", () => {
  it("shows the three groups with percentages and people counts", () => {
    renderWithIntl(<AgeStructure values={values()} />);
    expect(screen.getByText(/20%, 2,000,000 people/)).toBeInTheDocument();
    expect(screen.getByText(/65%, 6,500,000 people/)).toBeInTheDocument();
    expect(screen.getByText(/15%, 1,500,000 people/)).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAccessibleName(/Age structure/);
    expect(screen.getByText(/does not change the result/)).toBeInTheDocument();
  });

  it("sums to 100 % and to the population for odd populations", () => {
    renderWithIntl(
      <AgeStructure
        values={values({
          "demography.population_total": 1_001,
          "demography.children_share": 33,
          "demography.elderly_share": 33,
        })}
      />,
    );
    const counts = screen
      .getAllByText(/\d+%, [\d,]+ people/)
      .map((el) => el.textContent ?? "");
    const people = counts.map((text) =>
      Number(/, ([\d,]+) people/.exec(text)![1].replaceAll(",", "")),
    );
    const percents = counts.map((text) => Number(/(\d+)%/.exec(text)![1]));
    expect(people.reduce((a, b) => a + b, 0)).toBe(1_001);
    expect(percents.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("shows a message instead of a diagram while the values are invalid", () => {
    renderWithIntl(
      <AgeStructure
        values={values({
          "demography.children_share": 60,
          "demography.elderly_share": 50,
        })}
      />,
    );
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText(/cannot be shown/)).toBeInTheDocument();
  });

  it("does not crash on an empty population", () => {
    renderWithIntl(
      <AgeStructure values={values({ "demography.population_total": NaN })} />,
    );
    expect(screen.getByText(/cannot be shown/)).toBeInTheDocument();
  });
});
