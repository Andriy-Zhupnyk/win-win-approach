// Spec 0025 — the workbench with saved scenarios: visitor view, logged-in
// panel, save errors, loading a stored result (with the stale and model
// version notices), delete confirmation, sharing and export. The Server
// Actions and the browser download are mocked.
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
const download = vi.hoisted(() => ({ downloadText: vi.fn() }));

vi.mock("@/app/[locale]/simulation/actions", () => actions);
vi.mock("@/components/simulation/download", () => download);

import { SimulationWorkbench } from "@/components/simulation/simulation-workbench";
import type {
  ScenarioSummary,
  StoredScenario,
} from "@/lib/simulation-scenarios";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import { MODEL_VERSION, REGISTRY_VERSION } from "@/lib/simulation/version";
import { renderWithIntl } from "../helpers/intl";

const input = (name: string) => screen.getByRole("spinbutton", { name });
const setValue = (name: string, value: string) =>
  fireEvent.change(input(name), { target: { value } });
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const text = (testId: string) => screen.getByTestId(testId).textContent;

const summary = (over: Partial<ScenarioSummary> = {}): ScenarioSummary => ({
  id: "s1",
  name: "Plan A",
  updatedAt: "2026-12-30T10:00:00.000Z",
  isShared: false,
  shareToken: null,
  ...over,
});

function stored(over: Partial<StoredScenario> = {}): StoredScenario {
  const values = { ...defaultInput(), "demography.life_expectancy": 80 };
  const result = runSimulation(values);
  return {
    ...summary(),
    input: values,
    result,
    modelVersion: MODEL_VERSION,
    registryVersion: REGISTRY_VERSION,
    datasetVersion: datasetVersionOf(result.datasets),
    computedAt: "2026-12-30T10:00:00.000Z",
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("visitor", () => {
  it("sees the prompt slot and none of the scenario or export controls", () => {
    renderWithIntl(
      <SimulationWorkbench
        loginPrompt={<p data-testid="login-prompt">Log in to save</p>}
      />,
    );
    click("Run simulation");
    expect(screen.getByTestId("login-prompt")).toBeInTheDocument();
    expect(screen.queryByTestId("scenarios-panel")).toBeNull();
    for (const label of [/save/i, /load/i, /export/i, /share/i, /duplicate/i]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    expect(screen.queryByLabelText("Scenario name")).toBeNull();
  });
});

describe("logged-in user", () => {
  it("sees the panel with an empty state, Save but no Update", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />);
    expect(screen.getByTestId("scenarios-panel")).toBeInTheDocument();
    expect(screen.getByTestId("scenarios-empty")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Save scenario" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Update scenario" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
  });

  it("lists scenarios with name, date and shared state", () => {
    renderWithIntl(
      <SimulationWorkbench
        loggedIn
        scenarios={[
          summary(),
          summary({
            id: "s2",
            name: "Plan B",
            isShared: true,
            shareToken: "tok123",
          }),
        ]}
      />,
    );
    const rows = screen.getAllByTestId("scenario-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Plan A");
    expect(rows[0]).toHaveTextContent("Dec 30, 2026");
    expect(rows[0]).toHaveTextContent("Private");
    expect(rows[1]).toHaveTextContent("Shared by link");
    expect(within(rows[1]).getByLabelText("Share link")).toHaveValue(
      `${window.location.origin}/en/simulation/shared/tok123`,
    );
    expect(within(rows[0]).queryByTestId("share-link")).toBeNull();
  });

  it("does not save invalid values: shows the per-control errors and calls nothing", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />);
    setValue("Availability for work", "150");
    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Bad" },
    });
    click("Save scenario");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Availability for work: Must be at most 100\./,
    );
    expect(actions.saveScenario).not.toHaveBeenCalled();
  });

  it("saves the current values, adds the row, offers Update and shows the stored result", async () => {
    const saved = stored({ id: "new", name: "Fresh" });
    actions.saveScenario.mockResolvedValue({ ok: true, scenario: saved });
    renderWithIntl(<SimulationWorkbench loggedIn />);
    setValue("Life expectancy", "80");
    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Fresh" },
    });

    click("Save scenario");

    await screen.findByText("Scenario saved.");
    expect(actions.saveScenario).toHaveBeenCalledWith({
      name: "Fresh",
      values: expect.objectContaining({ "demography.life_expectancy": 80 }),
    });
    expect(screen.getAllByTestId("scenario-row")).toHaveLength(1);
    expect(
      screen.getByRole("button", { name: "Update scenario" }),
    ).toBeInTheDocument();
    expect(text("necessary-work")).toBe(
      `${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(
        saved.result.periods.necessaryWork!,
      )} years`,
    );
    expect(screen.queryByTestId("stale-notice")).toBeNull();
  });

  it("shows a translated error when the server rejects the save", async () => {
    actions.saveScenario.mockResolvedValue({
      ok: false,
      error: "name_required",
    });
    renderWithIntl(<SimulationWorkbench loggedIn />);
    click("Save scenario");
    await screen.findByText("Enter a scenario name.");
    expect(screen.queryByTestId("scenario-row")).toBeNull();
  });

  it("shows server validation errors on the controls", async () => {
    actions.saveScenario.mockResolvedValue({
      ok: false,
      error: "invalid_input",
      validation: [{ code: "above_max", ids: ["labor.availability"] }],
    });
    renderWithIntl(<SimulationWorkbench loggedIn />);
    click("Save scenario");
    await screen.findByText(/The settings are not valid/);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Availability for work: Must be at most/,
    );
  });

  it("survives a failing action", async () => {
    actions.saveScenario.mockRejectedValue(new Error("network"));
    renderWithIntl(<SimulationWorkbench loggedIn />);
    click("Save scenario");
    await screen.findByText("Something went wrong. Try again.");
    expect(screen.getByRole("button", { name: "Save scenario" })).toBeEnabled();
  });

  it("loads the stored result without recomputing and flags a stale edit", async () => {
    const loaded = stored();
    actions.loadScenario.mockResolvedValue({ ok: true, scenario: loaded });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);

    click("Load: Plan A");

    await screen.findByText("Scenario loaded.");
    expect(actions.loadScenario).toHaveBeenCalledWith({ id: "s1" });
    expect(input("Life expectancy")).toHaveValue(80);
    expect(screen.getByLabelText("Scenario name")).toHaveValue("Plan A");
    expect(screen.getByTestId("versions")).toHaveTextContent(
      `Model version ${MODEL_VERSION}, registry version ${REGISTRY_VERSION}`,
    );
    expect(screen.queryByTestId("model-mismatch-notice")).toBeNull();
    expect(screen.queryByTestId("stale-notice")).toBeNull();

    setValue("Life expectancy", "85");
    expect(screen.getByTestId("stale-notice")).toBeInTheDocument();
  });

  it("shows the model-version notice for a stored result from another model and keeps it until a new run", async () => {
    const base = stored();
    const old = stored({
      modelVersion: "0.0.9",
      result: { ...base.result, modelVersion: "0.0.9", rating: "critical" },
    });
    actions.loadScenario.mockResolvedValue({ ok: true, scenario: old });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);

    click("Load: Plan A");

    const notice = await screen.findByTestId("model-mismatch-notice");
    expect(notice).toHaveTextContent(
      `calculated with model version 0.0.9; the current version is ${MODEL_VERSION}`,
    );
    expect(screen.getByTestId("rating")).toHaveTextContent("Critical");
    expect(screen.getByTestId("versions")).toHaveTextContent(
      "Model version 0.0.9",
    );

    click("Run simulation");
    expect(screen.queryByTestId("model-mismatch-notice")).toBeNull();
    expect(screen.getByTestId("versions")).toHaveTextContent(
      `Model version ${MODEL_VERSION}`,
    );
  });

  it("sends string values (the source and the country) when saving", async () => {
    actions.saveScenario.mockResolvedValue({ ok: true, scenario: stored() });
    renderWithIntl(<SimulationWorkbench loggedIn />);
    fireEvent.change(
      screen.getByRole("combobox", { name: "Reference country" }),
      {
        target: { value: "DEU" },
      },
    );
    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Germany" },
    });
    click("Save scenario");
    await screen.findByText("Scenario saved.");
    const payload = actions.saveScenario.mock.calls[0][0];
    expect(payload.name).toBe("Germany");
    expect(payload.values["labor.fte_source"]).toBe("auto");
    expect(payload.values["economy.reference_country"]).toBe("DEU");
    expect(typeof payload.values["demography.life_expectancy"]).toBe("number");
  });

  it("loads a manual scenario: the source and its percentage come back", async () => {
    const values = {
      ...defaultInput(),
      "labor.fte_source": "manual",
      "labor.required_fte_share": 25,
    };
    const result = runSimulation(values);
    actions.loadScenario.mockResolvedValue({
      ok: true,
      scenario: stored({ input: values, result, datasetVersion: "none" }),
    });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);
    click("Load: Plan A");
    await screen.findByText("Scenario loaded.");
    expect(
      screen.getByRole("radio", { name: "Manual percentage" }),
    ).toBeChecked();
    expect(input("Required workforce (FTE share)")).toHaveValue(25);
    expect(screen.queryByTestId("sector-workforce")).toBeNull();
    expect(screen.queryByTestId("stale-notice")).toBeNull();
  });

  it("shows a notice when the stored result used an older dataset version", async () => {
    const base = stored();
    const old = stored({
      datasetVersion: "ilostat-employment-by-sector@2025-01-01",
      result: {
        ...base.result,
        datasets: [
          { id: "ilostat-employment-by-sector", version: "2025-01-01" },
        ],
      },
    });
    actions.loadScenario.mockResolvedValue({ ok: true, scenario: old });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);
    click("Load: Plan A");
    const notice = await screen.findByTestId("model-mismatch-notice");
    expect(notice).toHaveTextContent(
      "calculated with dataset version ilostat-employment-by-sector@2025-01-01; the current version is ilostat-employment-by-sector@2026-12-31",
    );
    // Same model version: no model sentence.
    expect(notice).not.toHaveTextContent(/model version/);
    // The stored result is shown as stored (not recomputed).
    expect(screen.getByTestId("sector-reference")).toHaveTextContent(
      "Reference: Ukraine",
    );
    click("Run simulation");
    expect(screen.queryByTestId("model-mismatch-notice")).toBeNull();
  });

  it("opens an old v0.1 result next to its upgraded manual input without a stale notice", async () => {
    const values = {
      ...defaultInput(),
      "labor.fte_source": "manual",
    };
    const old = runSimulation(values);
    // A 0.1.0 result had none of the new fields.
    const legacy = JSON.parse(JSON.stringify(old));
    legacy.modelVersion = "0.1.0";
    legacy.registryVersion = "1";
    delete legacy.reference;
    delete legacy.datasets;
    delete legacy.workforce.bySector;
    delete legacy.workforce.shortageFte;
    actions.loadScenario.mockResolvedValue({
      ok: true,
      scenario: stored({
        input: values,
        result: legacy,
        modelVersion: "0.1.0",
        registryVersion: "1",
        datasetVersion: "none",
      }),
    });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);
    click("Load: Plan A");
    await screen.findByText("Scenario loaded.");
    expect(screen.getByTestId("model-mismatch-notice")).toHaveTextContent(
      "model version 0.1.0",
    );
    expect(screen.queryByTestId("sector-workforce")).toBeNull();
    expect(screen.queryByTestId("stale-notice")).toBeNull();
    expect(screen.getByTestId("necessary-work")).toHaveTextContent("9.7 years");
  });

  it("updates the loaded scenario with the current values", async () => {
    actions.loadScenario.mockResolvedValue({ ok: true, scenario: stored() });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);
    click("Load: Plan A");
    await screen.findByText("Scenario loaded.");
    setValue("Life expectancy", "90");
    const updated = stored({
      name: "Plan A2",
      input: { ...stored().input, "demography.life_expectancy": 90 },
    });
    actions.updateScenario.mockResolvedValue({ ok: true, scenario: updated });

    click("Update scenario");

    await screen.findByText("Scenario updated.");
    expect(actions.updateScenario).toHaveBeenCalledWith({
      id: "s1",
      name: "Plan A",
      values: expect.objectContaining({ "demography.life_expectancy": 90 }),
    });
    expect(screen.getByLabelText("Scenario name")).toHaveValue("Plan A2");
  });

  it("asks for confirmation before deleting and can cancel", async () => {
    actions.deleteScenario.mockResolvedValue({ ok: true });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);

    click("Delete: Plan A");
    expect(actions.deleteScenario).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      'Delete "Plan A"?',
    );
    click("Cancel");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getAllByTestId("scenario-row")).toHaveLength(1);

    click("Delete: Plan A");
    click("Yes, delete");
    await screen.findByText("Scenario deleted.");
    expect(actions.deleteScenario).toHaveBeenCalledWith({ id: "s1" });
    expect(screen.queryByTestId("scenario-row")).toBeNull();
    expect(screen.getByTestId("scenarios-empty")).toBeInTheDocument();
  });

  it("duplicates into a new row", async () => {
    actions.duplicateScenario.mockResolvedValue({
      ok: true,
      scenario: stored({ id: "s9", name: "Plan A (copy)" }),
    });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);
    click("Duplicate: Plan A");
    await screen.findByText("Scenario duplicated.");
    expect(actions.duplicateScenario).toHaveBeenCalledWith({
      id: "s1",
      locale: "en",
    });
    const rows = screen.getAllByTestId("scenario-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Plan A (copy)");
  });

  it("turns sharing on and off and shows the link with a copy button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderWithIntl(<SimulationWorkbench loggedIn scenarios={[summary()]} />);

    actions.setScenarioSharing.mockResolvedValue({
      ok: true,
      scenario: summary({ isShared: true, shareToken: "abc" }),
    });
    fireEvent.click(screen.getByLabelText("Share by link: Plan A"));
    const link = await screen.findByLabelText("Share link");
    expect(actions.setScenarioSharing).toHaveBeenCalledWith({
      id: "s1",
      shared: true,
    });
    expect((link as HTMLInputElement).value).toMatch(
      /\/en\/simulation\/shared\/abc$/,
    );
    click("Copy link");
    await screen.findByText("Link copied.");
    expect(writeText).toHaveBeenCalledWith((link as HTMLInputElement).value);

    actions.setScenarioSharing.mockResolvedValue({
      ok: true,
      scenario: summary(),
    });
    fireEvent.click(screen.getByLabelText("Share by link: Plan A"));
    await waitFor(() =>
      expect(screen.queryByLabelText("Share link")).toBeNull(),
    );
  });
});

describe("export", () => {
  it("appears once a result exists and downloads the displayed run", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />);
    expect(screen.queryByRole("button", { name: "Export JSON" })).toBeNull();
    click("Run simulation");

    click("Export JSON");
    expect(download.downloadText).toHaveBeenCalledTimes(1);
    const [fileName, mime, body] = download.downloadText.mock.calls[0];
    expect(fileName).toBe("simulation.json");
    expect(mime).toBe("application/json");
    const parsed = JSON.parse(body);
    expect(parsed.input).toEqual(defaultInput());
    expect(parsed.modelVersion).toBe(MODEL_VERSION);
    expect(parsed.registryVersion).toBe(REGISTRY_VERSION);
    expect(parsed.datasetVersion).toBe(
      "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31",
    );
    expect(parsed.input["labor.fte_source"]).toBe("auto");
    expect(parsed.input["economy.reference_country"]).toBe("UKR");

    click("Export CSV");
    const [csvName, csvMime, csv] = download.downloadText.mock.calls[1];
    expect(csvName).toBe("simulation.csv");
    expect(csvMime).toMatch(/text\/csv/);
    expect(csv).toContain("input,demography.life_expectancy,70");
    expect(csv).toContain("input,labor.fte_source,auto");
    expect(csv).toContain("input,economy.reference_country,UKR");
    expect(csv).toContain("result,sector_fte.industry,");
    expect(csv).toContain(
      "meta,dataset_version,ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31",
    );
  });

  it("names the file and the export after a loaded scenario", async () => {
    actions.loadScenario.mockResolvedValue({
      ok: true,
      scenario: stored({ name: "=Plan A" }),
    });
    renderWithIntl(
      <SimulationWorkbench
        loggedIn
        scenarios={[summary({ name: "=Plan A" })]}
      />,
    );
    click("Load: =Plan A");
    await screen.findByText("Scenario loaded.");

    click("Export CSV");

    const [fileName, , csv] = download.downloadText.mock.calls[0];
    expect(fileName).toBe("plan-a.csv");
    expect(csv).toContain("meta,scenario_name,'=Plan A");
  });
});

describe("opened from a share link", () => {
  const shared = {
    name: "Their plan",
    authorName: "Someone",
    savedAt: "2026-12-30T10:00:00.000Z",
    modelVersion: MODEL_VERSION,
    registryVersion: REGISTRY_VERSION,
    datasetVersion: stored().datasetVersion,
    input: stored().input,
    result: stored().result,
  };

  it("loads the values and the stored result for a visitor, without any save control", () => {
    renderWithIntl(<SimulationWorkbench sharedScenario={shared} />);
    expect(input("Life expectancy")).toHaveValue(80);
    expect(screen.getByTestId("results")).toBeInTheDocument();
    expect(screen.getByTestId("shared-notice")).toHaveTextContent("Their plan");
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /export/i })).toBeNull();
  });

  it("for a logged-in viewer pre-fills the name but offers only Save, never Update", () => {
    renderWithIntl(<SimulationWorkbench loggedIn sharedScenario={shared} />);
    expect(screen.getByLabelText("Scenario name")).toHaveValue("Their plan");
    expect(
      screen.getByRole("button", { name: "Save scenario" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Update scenario" }),
    ).toBeNull();
  });

  it("running again uses the current model", () => {
    renderWithIntl(<SimulationWorkbench sharedScenario={shared} />);
    setValue("Life expectancy", "90");
    expect(screen.getByTestId("stale-notice")).toBeInTheDocument();
    click("Run simulation");
    expect(screen.queryByTestId("stale-notice")).toBeNull();
    expect(actions.saveScenario).not.toHaveBeenCalled();
  });
});

describe("Ukrainian", () => {
  it("renders the panel in Ukrainian", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />, "uk");
    expect(
      screen.getByRole("button", { name: "Зберегти сценарій" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Мої сценарії")).toBeInTheDocument();
  });
});

describe("scenario storage unavailable (spec 0028)", () => {
  it("replaces the panel with a notice; Run and export still work", () => {
    renderWithIntl(
      <SimulationWorkbench loggedIn scenariosUnavailable scenarios={[]} />,
    );
    expect(screen.getByTestId("scenarios-unavailable")).toHaveTextContent(
      /temporarily unavailable/i,
    );
    expect(screen.getByTestId("scenarios-unavailable")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByTestId("scenarios-panel")).toBeNull();
    for (const label of [/save/i, /load/i, /share/i, /compare/i]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    click("Run simulation");
    expect(screen.queryByTestId("empty")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Export JSON" }),
    ).toBeInTheDocument();
  });

  it("shows the shared-link notice and opens with defaults", () => {
    renderWithIntl(<SimulationWorkbench sharedUnavailable />);
    expect(screen.getByTestId("shared-unavailable-notice")).toHaveTextContent(
      /could not be loaded/i,
    );
    expect(screen.queryByTestId("shared-notice")).toBeNull();
    expect(screen.getByTestId("empty")).toBeInTheDocument();
  });

  it("shows no outage notice when nothing is unavailable", () => {
    renderWithIntl(<SimulationWorkbench loggedIn />);
    expect(screen.queryByTestId("scenarios-unavailable")).toBeNull();
    expect(screen.queryByTestId("shared-unavailable-notice")).toBeNull();
  });
});

describe("unavailable action result", () => {
  it("shows the translated message and keeps the typed values", async () => {
    actions.saveScenario.mockResolvedValue({
      ok: false,
      error: "unavailable",
    });
    renderWithIntl(<SimulationWorkbench loggedIn />);
    setValue("Life expectancy", "81");
    fireEvent.change(screen.getByLabelText("Scenario name"), {
      target: { value: "Plan" },
    });
    click("Save scenario");
    await waitFor(() =>
      expect(screen.getByTestId("scenarios-status")).toHaveTextContent(
        /temporarily unavailable/i,
      ),
    );
    expect(input("Life expectancy")).toHaveValue(81);
    expect(screen.getByLabelText("Scenario name")).toHaveValue("Plan");
  });
});
