// Spec 0025 — pure JSON/CSV export of a displayed run.
import { describe, expect, it } from "vitest";
import { runSimulation } from "@/lib/simulation/engine";
import {
  exportFileName,
  neutralizeFormula,
  toCsv,
  toJson,
  type ExportRun,
} from "@/lib/simulation/export";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import { SECTOR_IDS } from "@/lib/simulation/datasets/sectors";
import { PARAMETERS, defaultInput } from "@/lib/simulation/registry";
import { MODEL_VERSION, REGISTRY_VERSION } from "@/lib/simulation/version";

const AUTO_DATASETS =
  "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31";

// `auto` mode (the registry default) unless a manual run is asked for.
function runFor(name: string | null, manual = false): ExportRun {
  const input = {
    ...defaultInput(),
    ...(manual ? { "labor.fte_source": "manual" } : {}),
  };
  const result = runSimulation(input);
  return {
    name,
    input,
    result,
    datasetVersion: datasetVersionOf(result.datasets),
  };
}

describe("toJson", () => {
  it("has stable keys, the input in registry order and all three versions", () => {
    const run = runFor("My scenario");
    const parsed = JSON.parse(toJson(run));
    expect(Object.keys(parsed)).toEqual([
      "name",
      "modelVersion",
      "registryVersion",
      "datasetVersion",
      "input",
      "result",
    ]);
    expect(parsed.name).toBe("My scenario");
    expect(parsed.modelVersion).toBe(MODEL_VERSION);
    expect(parsed.registryVersion).toBe(REGISTRY_VERSION);
    expect(parsed.datasetVersion).toBe(AUTO_DATASETS);
    expect(Object.keys(parsed.input)).toEqual(PARAMETERS.map((p) => p.id));
    expect(parsed.input).toEqual(run.input);
    expect(parsed.result).toEqual(JSON.parse(JSON.stringify(run.result)));
  });

  it("carries string values, the new parameters and the sector rows", () => {
    const parsed = JSON.parse(toJson(runFor("Auto")));
    expect(parsed.input["labor.fte_source"]).toBe("auto");
    expect(parsed.input["economy.reference_country"]).toBe("UKR");
    expect(parsed.input["needs.relative_to_reference"]).toBe(1);
    expect(parsed.input["production.productivity_relative_to_reference"]).toBe(
      1,
    );
    expect(parsed.result.workforce.bySector).toHaveLength(13);
    expect(parsed.result.reference.country).toBe("UKR");
    expect(parsed.result.datasets).toHaveLength(2);
  });

  it("writes none for a manual run", () => {
    const parsed = JSON.parse(toJson(runFor("Manual", true)));
    expect(parsed.datasetVersion).toBe("none");
    expect(parsed.input["labor.fte_source"]).toBe("manual");
    expect(parsed.result.workforce.bySector).toBeNull();
  });

  it("uses a null name when no scenario is loaded", () => {
    expect(JSON.parse(toJson(runFor(null))).name).toBeNull();
  });

  it("takes the dataset version from the run, not from the current constant", () => {
    const run = { ...runFor(null), datasetVersion: "2026-01" };
    expect(JSON.parse(toJson(run)).datasetVersion).toBe("2026-01");
  });
});

describe("toCsv", () => {
  const rows = (csv: string) =>
    csv
      .trimEnd()
      .split("\n")
      .map((line) => line.split(","));

  it("has one row per parameter id and per headline result, plus the versions", () => {
    const run = runFor("Plan A");
    const table = rows(toCsv(run));
    expect(table[0]).toEqual(["section", "id", "value"]);
    const byId = new Map(table.slice(1).map(([, id, value]) => [id, value]));
    expect(byId.get("scenario_name")).toBe("Plan A");
    expect(byId.get("model_version")).toBe(MODEL_VERSION);
    expect(byId.get("registry_version")).toBe(REGISTRY_VERSION);
    expect(byId.get("dataset_version")).toBe(AUTO_DATASETS);
    for (const p of PARAMETERS) {
      expect(byId.get(p.id)).toBe(String(p.default));
    }
    expect(table.filter(([section]) => section === "input")).toHaveLength(
      PARAMETERS.length,
    );
    expect(byId.get("status")).toBe("ok");
    expect(byId.get("rating")).toBe(run.result.rating);
    expect(byId.get("necessary_work_years")).toBe(
      String(run.result.periods.necessaryWork),
    );
    expect(byId.get("required_fte")).toBe(
      String(run.result.workforce.requiredFte),
    );
  });

  it("writes the string values and, in auto mode, a row per sector", () => {
    const table = rows(toCsv(runFor("Plan A")));
    const byId = new Map(table.slice(1).map(([, id, value]) => [id, value]));
    expect(byId.get("labor.fte_source")).toBe("auto");
    expect(byId.get("economy.reference_country")).toBe("UKR");
    expect(byId.get("reference_country")).toBe("UKR");
    for (const id of SECTOR_IDS) {
      expect(byId.has(`sector_fte.${id}`), id).toBe(true);
      expect(byId.has(`sector_shortage_fte.${id}`), id).toBe(true);
    }
    // A sector without reference data is empty, never 0.
    expect(byId.get("sector_fte.ecology")).toBe("");
    expect(Number(byId.get("sector_fte.industry"))).toBeGreaterThan(0);
    expect(byId.has("shortage_fte")).toBe(true);
  });

  it("has no sector rows for a manual run", () => {
    const table = rows(toCsv(runFor("Plan A", true)));
    const ids = table.slice(1).map(([, id]) => id);
    expect(ids.some((id) => id.startsWith("sector_fte"))).toBe(false);
    expect(ids).not.toContain("reference_country");
    expect(
      new Map(table.slice(1).map(([, id, v]) => [id, v])).get(
        "dataset_version",
      ),
    ).toBe("none");
  });

  it("writes an empty cell for a result that does not exist", () => {
    const run = runFor(null);
    run.result = { ...run.result, status: "infeasible" };
    run.result.periods = { ...run.result.periods, endAge: null };
    const line = toCsv(run)
      .split("\n")
      .find((l) => l.startsWith("result,end_age,"));
    expect(line).toBe("result,end_age,");
  });

  it.each(["=SUM(A1)", "+1", "-1", "@cmd", "\tx", "\rx"])(
    "neutralizes a name starting with %j",
    (name) => {
      const csv = toCsv(runFor(name));
      const cell = csv.split("\n")[1];
      expect(cell.startsWith(`meta,scenario_name,`)).toBe(true);
      const value = cell.slice("meta,scenario_name,".length);
      expect(value.replace(/^"/, "").startsWith("'")).toBe(true);
      expect(neutralizeFormula(name)).toBe(`'${name}`);
    },
  );

  it("leaves a normal name alone and quotes commas, quotes and line breaks", () => {
    expect(neutralizeFormula("Plan = good")).toBe("Plan = good");
    const csv = toCsv(runFor('A, "B"\nC'));
    expect(csv).toContain('meta,scenario_name,"A, ""B""\nC"');
  });
});

describe("exportFileName", () => {
  it("slugs the name", () => {
    expect(exportFileName("My Plan: 2026!", "json")).toBe("my-plan-2026.json");
  });

  it("keeps Ukrainian letters", () => {
    expect(exportFileName("Мій сценарій", "csv")).toBe("мій-сценарій.csv");
  });

  it("falls back to simulation", () => {
    expect(exportFileName(null, "json")).toBe("simulation.json");
    expect(exportFileName("  ?!  ", "csv")).toBe("simulation.csv");
  });

  it("never exceeds a sane length", () => {
    expect(exportFileName("a".repeat(200), "json").length).toBeLessThan(70);
  });
});
