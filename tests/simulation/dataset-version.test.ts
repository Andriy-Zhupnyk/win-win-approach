// Spec 0031 — the dataset version of a result is derived from the result.
import { describe, expect, it } from "vitest";
import {
  NO_DATASETS,
  datasetVersionOf,
  outdatedDatasets,
} from "@/lib/simulation/dataset-version";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";

describe("datasetVersionOf", () => {
  it("is none when no dataset was used", () => {
    expect(datasetVersionOf([])).toBe("none");
    expect(datasetVersionOf(undefined)).toBe(NO_DATASETS);
    const manual = runSimulation({
      ...defaultInput(),
      "labor.fte_source": "manual",
    });
    expect(datasetVersionOf(manual.datasets)).toBe("none");
  });

  it("joins the used dataset ids and versions", () => {
    const auto = runSimulation(defaultInput());
    expect(datasetVersionOf(auto.datasets)).toBe(
      "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31",
    );
  });
});

describe("outdatedDatasets", () => {
  it("is null while every used dataset is the newest bundled version", () => {
    expect(outdatedDatasets(runSimulation(defaultInput()).datasets)).toBeNull();
    expect(outdatedDatasets([])).toBeNull();
    expect(outdatedDatasets(undefined)).toBeNull();
  });

  it("reports the stored and current versions when one is older", () => {
    const outdated = outdatedDatasets([
      { id: "ilostat-employment-by-sector", version: "2025-01-01" },
      { id: "ilostat-employment-to-population", version: "2026-12-31" },
    ]);
    expect(outdated).toEqual({
      stored:
        "ilostat-employment-by-sector@2025-01-01+ilostat-employment-to-population@2026-12-31",
      current:
        "ilostat-employment-by-sector@2026-12-31+ilostat-employment-to-population@2026-12-31",
    });
  });
});
