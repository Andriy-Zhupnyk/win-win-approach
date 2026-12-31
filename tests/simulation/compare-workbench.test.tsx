// Spec 0026 — choosing and viewing a comparison in the workbench: selection
// rules, the current-result option, the fetch through the existing action,
// the table (baseline, differing rows, signed deltas, life-cycle bars),
// notices and both locales. The Server Actions are mocked.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  saveScenario: vi.fn(),
  updateScenario: vi.fn(),
  loadScenario: vi.fn(),
  duplicateScenario: vi.fn(),
  deleteScenario: vi.fn(),
  setScenarioSharing: vi.fn(),
}));
vi.mock("@/app/[locale]/simulation/actions", () => actions);
vi.mock("@/components/simulation/download", () => ({ downloadText: vi.fn() }));

import { SimulationWorkbench } from "@/components/simulation/simulation-workbench";
import type {
  ScenarioSummary,
  StoredScenario,
} from "@/lib/simulation-scenarios";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import { runSimulation } from "@/lib/simulation/engine";
import { PARAMETERS, defaultInput } from "@/lib/simulation/registry";
import { renderWithIntl } from "../helpers/intl";

const summary = (id: string, name: string): ScenarioSummary => ({
  id,
  name,
  updatedAt: "2026-12-30T10:00:00.000Z",
  isShared: false,
  shareToken: null,
});

function stored(
  id: string,
  name: string,
  over: Record<string, number | string> = {},
  versions: Partial<StoredScenario> = {},
): StoredScenario {
  const input = { ...defaultInput(), ...over };
  const result = runSimulation(input);
  return {
    ...summary(id, name),
    input,
    result,
    modelVersion: result.modelVersion,
    registryVersion: result.registryVersion,
    datasetVersion: datasetVersionOf(result.datasets),
    computedAt: "2026-12-30T10:00:00.000Z",
    ...versions,
  };
}

const DATA: Record<string, StoredScenario> = {
  s1: stored("s1", "Plan A"),
  s2: stored("s2", "Plan B", { "labor.availability": 100 }),
  s3: stored("s3", "Plan C", { "labor.availability": 0 }),
  s4: stored("s4", "Plan D", { "demography.life_expectancy": 90 }),
  s5: stored("s5", "Plan E", { "demography.life_expectancy": 60 }),
};
const LIST = Object.values(DATA).map((s) => summary(s.id, s.name));

beforeEach(() => {
  vi.clearAllMocks();
  actions.loadScenario.mockImplementation(async ({ id }: { id: string }) =>
    DATA[id]
      ? { ok: true, scenario: DATA[id] }
      : { ok: false, error: "not_found" },
  );
});

const box = (name: string) => screen.getByRole("checkbox", { name });
const checked = (name: string) => (box(name) as HTMLInputElement).checked;
const compareButton = () =>
  screen.getByRole("button", { name: "Compare selected" });
const tick = (...names: string[]) =>
  names.forEach((n) => fireEvent.click(box(`Compare: ${n}`)));
const status = () => screen.getByTestId("compare-status");

async function open(...names: string[]) {
  tick(...names);
  fireEvent.click(compareButton());
  return screen.findByTestId("comparison");
}

describe("who sees the compare controls", () => {
  it("shows nothing to a visitor", () => {
    renderWithIntl(<SimulationWorkbench />);
    expect(screen.queryByTestId("compare-controls")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /compare/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /compare/i })).toBeNull();
  });

  it("gives a logged-in user a checkbox per saved scenario", () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    for (const s of LIST) {
      expect(box(`Compare: ${s.name}`)).toBeInTheDocument();
    }
  });

  it("shows no compare controls when there is nothing saved", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />);
    expect(screen.queryByTestId("compare-controls")).toBeNull();
  });
});

describe("selection rules", () => {
  it("enables the button only for 2 to 4 selections", () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    expect(compareButton()).toBeDisabled();
    tick("Plan A");
    expect(compareButton()).toBeDisabled();
    tick("Plan B");
    expect(compareButton()).toBeEnabled();
    tick("Plan C", "Plan D");
    expect(compareButton()).toBeEnabled();
    tick("Plan B");
    tick("Plan C");
    tick("Plan D");
    expect(compareButton()).toBeDisabled();
  });

  it("blocks a 5th selection with a message and keeps the 4", () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    tick("Plan A", "Plan B", "Plan C", "Plan D", "Plan E");
    expect(checked("Compare: Plan E")).toBe(false);
    expect(status()).toHaveTextContent("You can compare at most 4 items.");
    expect(compareButton()).toBeEnabled();
    // Unticking one frees a place and clears the message.
    tick("Plan A");
    expect(status()).toHaveTextContent("");
    tick("Plan E");
    expect(checked("Compare: Plan E")).toBe(true);
  });

  it("offers the current result only once one is displayed", () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    expect(screen.queryByLabelText("Include the current result")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    expect(screen.getByLabelText("Include the current result")).toBeVisible();
  });

  it("counts the current result toward the limit of 4", () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    fireEvent.click(screen.getByLabelText("Include the current result"));
    tick("Plan A", "Plan B", "Plan C", "Plan D");
    expect(checked("Compare: Plan D")).toBe(false);
    expect(status()).toHaveTextContent("at most 4");
    // The other way round: 4 saved first, then the current result is blocked.
    fireEvent.click(screen.getByLabelText("Include the current result"));
    tick("Plan D");
    fireEvent.click(screen.getByLabelText("Include the current result"));
    expect(
      (screen.getByLabelText("Include the current result") as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(status()).toHaveTextContent("at most 4");
  });
});

describe("the comparison view", () => {
  it("fetches only the selected scenarios through the existing action", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    await open("Plan A", "Plan B");
    expect(actions.loadScenario).toHaveBeenCalledTimes(2);
    expect(actions.loadScenario).toHaveBeenCalledWith({ id: "s1" });
    expect(actions.loadScenario).toHaveBeenCalledWith({ id: "s2" });
  });

  it("shows a real table, the baseline mark and moves focus to the heading", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan B");
    const heading = within(view).getByRole("heading", {
      name: "Scenario comparison",
    });
    expect(heading).toHaveFocus();

    const table = within(view).getByRole("table");
    const columns = within(table).getAllByTestId("compare-column");
    expect(columns).toHaveLength(2);
    expect(columns[0]).toHaveTextContent("Plan A");
    expect(columns[0]).toHaveTextContent("Baseline");
    expect(columns[1]).toHaveTextContent("Plan B");
    expect(columns[1]).not.toHaveTextContent("Baseline");
    for (const column of columns) {
      expect(column).toHaveAttribute("scope", "col");
    }
    expect(within(table).getAllByRole("rowheader").length).toBeGreaterThan(5);
    expect(within(view).getByText("Parameters")).toBeInTheDocument();
    expect(within(view).getByText("Results")).toBeInTheDocument();
  });

  it("has a focusable, named scroll region around the table", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    await open("Plan A", "Plan B");
    const region = screen.getByRole("region", {
      name: "Scenario comparison table, scrollable",
    });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("shows only differing parameters by default, marked with text, and all on request", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan B");
    const toggle = within(view).getByRole("checkbox", {
      name: "Show only parameters that differ",
    });
    expect(toggle).toBeChecked();
    const rows = within(view).getAllByTestId("compare-param");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Availability for work");
    expect(rows[0]).toHaveTextContent("Differs");
    expect(rows[0]).toHaveTextContent("85");
    expect(rows[0]).toHaveTextContent("100");

    fireEvent.click(toggle);
    const all = within(view).getAllByTestId("compare-param");
    expect(all).toHaveLength(PARAMETERS.length);
    expect(
      all.filter((row) => row.textContent?.includes("Differs")),
    ).toHaveLength(1);
  });

  it("compares the new choice parameters and the sector rows (auto vs auto)", async () => {
    const germany = stored("s6", "Plan G", {
      "economy.reference_country": "DEU",
    });
    actions.loadScenario.mockImplementation(async ({ id }: { id: string }) =>
      id === "s6"
        ? { ok: true, scenario: germany }
        : { ok: true, scenario: DATA[id] },
    );
    renderWithIntl(
      <SimulationWorkbench
        loggedIn
        scenarios={[...LIST, summary("s6", "Plan G")]}
      />,
    );
    const view = await open("Plan A", "Plan G");
    const rows = within(view).getAllByTestId("compare-param");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Reference country");
    expect(rows[0]).toHaveTextContent("Ukraine");
    expect(rows[0]).toHaveTextContent("Germany");
    const sectors = within(view).getAllByTestId("compare-sector");
    expect(sectors).toHaveLength(13);
    const industry = sectors.find((r) => r.dataset.sector === "industry")!;
    expect(industry).toHaveTextContent("Industry");
    expect(industry).toHaveTextContent(/FTE/);
    expect(industry).toHaveTextContent("Difference to baseline");
    const ecology = sectors.find((r) => r.dataset.sector === "ecology")!;
    expect(ecology).toHaveTextContent("No reference data");
  });

  it("compares an auto scenario with a manual one: unused values are marked, sectors say manual", async () => {
    const manual = stored("s6", "Plan M", { "labor.fte_source": "manual" });
    actions.loadScenario.mockImplementation(async ({ id }: { id: string }) =>
      id === "s6"
        ? { ok: true, scenario: manual }
        : { ok: true, scenario: DATA[id] },
    );
    renderWithIntl(
      <SimulationWorkbench
        loggedIn
        scenarios={[...LIST, summary("s6", "Plan M")]}
      />,
    );
    const view = await open("Plan A", "Plan M");
    fireEvent.click(
      within(view).getByRole("checkbox", {
        name: "Show only parameters that differ",
      }),
    );
    const share = within(view)
      .getAllByTestId("compare-param")
      .find((r) => r.textContent?.includes("Required workforce"))!;
    expect(share).toHaveTextContent("(not used)");
    const source = within(view)
      .getAllByTestId("compare-param")
      .find((r) => r.textContent?.includes("Workforce source"))!;
    expect(source).toHaveTextContent("From reference country");
    expect(source).toHaveTextContent("Manual percentage");
    const industry = within(view)
      .getAllByTestId("compare-sector")
      .find((r) => r.dataset.sector === "industry")!;
    expect(industry).toHaveTextContent("manual mode: no sector breakdown");
    // Different dataset strings are a version difference.
    expect(
      within(view).getByTestId("compare-versions-notice"),
    ).toBeInTheDocument();
  });

  it("tells when no parameter differs", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    // Plan A holds the defaults, which is also what is displayed now.
    fireEvent.click(screen.getByLabelText("Include the current result"));
    const view = await open("Plan A");
    expect(
      within(view).getByTestId("compare-no-differences"),
    ).toHaveTextContent("No parameters differ");
  });

  it("shows the signed difference to the baseline, negative for a shorter period", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan B");
    const base = DATA.s1.result.periods;
    const other = DATA.s2.result.periods;
    expect(other.necessaryWork!).toBeLessThan(base.necessaryWork!);
    const delta = within(view).getByTestId("compare-delta-necessaryWork-1");
    expect(delta.textContent).toMatch(/^−\d[\d.,]* years$/);
    expect(
      within(view).getByTestId("compare-delta-workFree-1").textContent,
    ).toMatch(/^\+\d[\d.,]* years$/);
    // The baseline column has no difference line.
    expect(
      within(view).queryByTestId("compare-delta-necessaryWork-0"),
    ).toBeNull();
    // Equal values read "no change", with no sign.
    expect(
      within(view).getByTestId("compare-delta-requiredFte-1"),
    ).toHaveTextContent("no change");
  });

  it("draws one life-cycle bar per feasible scenario on a shared axis", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan D");
    const bars = within(view).getAllByRole("img");
    expect(bars).toHaveLength(2);
    expect(
      within(view).getByText(/one age axis up to 90 years/),
    ).toBeInTheDocument();
    // Plan A lives 70 years: its bar ends at 70/90 of the shared axis.
    const first = within(screen.getByTestId("compare-life-cycle-0"));
    const free = first
      .getByRole("img")
      .querySelector<HTMLElement>(".bg-emerald-500");
    expect(parseFloat(free!.style.width)).toBeCloseTo(
      ((70 - DATA.s1.result.periods.endAge!) / 90) * 100,
      6,
    );
  });

  it("shows not calculable and no bar for an infeasible scenario", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan C");
    expect(
      within(view).getByTestId("compare-value-necessaryWork-1"),
    ).toHaveTextContent("not calculable");
    expect(
      within(view).getByTestId("compare-delta-necessaryWork-1"),
    ).toHaveTextContent("not calculable");
    expect(
      within(view).queryByTestId("compare-value-necessaryWork-1")?.textContent,
    ).not.toMatch(/^0/);
    const cell = within(screen.getByTestId("compare-life-cycle-1"));
    expect(cell.queryByRole("img")).toBeNull();
    expect(cell.getByTestId("compare-infeasible")).toHaveTextContent(
      "This scenario is infeasible",
    );
    expect(within(view).getAllByRole("img")).toHaveLength(1);
  });

  it("shows ratings, warnings and the no-proof statement once", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan C");
    const ratings = within(view).getAllByTestId("compare-rating");
    expect(ratings).toHaveLength(2);
    expect(ratings[1]).toHaveTextContent("Critical");
    expect(within(view).getAllByTestId("compare-no-proof")).toHaveLength(1);
    expect(view.textContent).toMatch(/simplified/i);
  });

  it("never names a best or winning scenario", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan B", "Plan C");
    expect(view.textContent).not.toMatch(/best|winner|worst|rank/i);
  });

  it("adds the current result as the last column with a translated label", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    fireEvent.click(screen.getByRole("button", { name: "Run simulation" }));
    fireEvent.click(screen.getByLabelText("Include the current result"));
    const view = await open("Plan A", "Plan B");
    const columns = within(view).getAllByTestId("compare-column");
    expect(columns).toHaveLength(3);
    expect(columns[2]).toHaveTextContent("Current result");
  });

  it("warns when the items come from different model versions", async () => {
    DATA.s2 = stored(
      "s2",
      "Plan B",
      { "labor.availability": 100 },
      {
        modelVersion: "0.0.9",
      },
    );
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    const view = await open("Plan A", "Plan B");
    expect(
      within(view).getByTestId("compare-versions-notice"),
    ).toHaveTextContent("different model versions");
    expect(within(view).getByText("Versions")).toBeInTheDocument();
    expect(view.textContent).toContain("Model 0.0.9");
    DATA.s2 = stored("s2", "Plan B", { "labor.availability": 100 });
  });

  it("shows no version notice for matching versions", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    await open("Plan A", "Plan B");
    expect(screen.queryByTestId("compare-versions-notice")).toBeNull();
  });

  it("closes, returns focus to the results heading and can be reopened", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    await open("Plan A", "Plan B");
    fireEvent.click(screen.getByRole("button", { name: "Close comparison" }));
    expect(screen.queryByTestId("comparison")).toBeNull();
    expect(screen.getByRole("heading", { name: "Results" })).toHaveFocus();
    // The selection is kept, so a new comparison is one click away.
    expect(checked("Compare: Plan A")).toBe(true);
    fireEvent.click(compareButton());
    expect(await screen.findByTestId("comparison")).toBeInTheDocument();
  });
});

describe("failed fetches", () => {
  it("shows an error and no table when a scenario no longer exists", async () => {
    renderWithIntl(
      <SimulationWorkbench
        loggedIn
        scenarios={[...LIST, summary("gone", "Plan Z")]}
      />,
    );
    tick("Plan A", "Plan Z");
    fireEvent.click(compareButton());
    await waitFor(() =>
      expect(status()).toHaveTextContent("no longer exists. No comparison"),
    );
    expect(screen.queryByTestId("comparison")).toBeNull();
    expect(compareButton()).toBeEnabled();
  });

  it("shows an error and no table when the request throws", async () => {
    actions.loadScenario.mockRejectedValueOnce(new Error("network"));
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    tick("Plan A", "Plan B");
    fireEvent.click(compareButton());
    await waitFor(() =>
      expect(status()).toHaveTextContent("Could not load the selected"),
    );
    expect(screen.queryByTestId("comparison")).toBeNull();
  });

  it("shows an error for any other failure", async () => {
    actions.loadScenario.mockResolvedValueOnce({
      ok: false,
      error: "unauthorized",
    });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />);
    tick("Plan A", "Plan B");
    fireEvent.click(compareButton());
    await waitFor(() =>
      expect(status()).toHaveTextContent("Could not load the selected"),
    );
    expect(screen.queryByTestId("comparison")).toBeNull();
  });
});

describe("Ukrainian", () => {
  it("renders the controls and the view in Ukrainian", async () => {
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={LIST} />, "uk");
    fireEvent.click(screen.getByLabelText("Порівняти: Plan A"));
    fireEvent.click(screen.getByLabelText("Порівняти: Plan B"));
    fireEvent.click(screen.getByRole("button", { name: "Порівняти вибрані" }));
    const view = await screen.findByTestId("comparison");
    expect(
      within(view).getByRole("heading", { name: "Порівняння сценаріїв" }),
    ).toBeInTheDocument();
    expect(within(view).getAllByText("Базовий")).not.toHaveLength(0);
    expect(within(view).getByText("Відрізняється")).toBeInTheDocument();
    expect(
      within(view).getByTestId("compare-delta-necessaryWork-1").textContent,
    ).toMatch(/^−/);
  });
});
