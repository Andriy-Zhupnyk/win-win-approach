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
import { PARAMETERS, defaultInput } from "@/lib/simulation/registry";
import {
  DATASET_VERSION,
  MODEL_VERSION,
  REGISTRY_VERSION,
} from "@/lib/simulation/version";

function runFor(name: string | null): ExportRun {
  const input = defaultInput();
  return {
    name,
    input,
    result: runSimulation(input),
    datasetVersion: DATASET_VERSION,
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
    expect(parsed.datasetVersion).toBe("none");
    expect(Object.keys(parsed.input)).toEqual(PARAMETERS.map((p) => p.id));
    expect(parsed.input).toEqual(run.input);
    expect(parsed.result).toEqual(JSON.parse(JSON.stringify(run.result)));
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
    expect(byId.get("dataset_version")).toBe("none");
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
