// Spec 0029: the bundled datasets, checked offline against the committed
// snapshot only (CI has no network access to ILOSTAT).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDataset, listDatasets } from "@/lib/simulation/datasets/datasets";
import { sectorEmployment } from "@/lib/simulation/datasets/employment";
import { ISIC_SECTIONS } from "@/lib/simulation/datasets/types";
import { datasetVersionOf } from "@/lib/simulation/dataset-version";
import { runSimulation } from "@/lib/simulation/engine";
import { defaultInput } from "@/lib/simulation/registry";

const repo = path.resolve(import.meta.dirname, "../..");
const dataDir = path.join(repo, "data/simulation/ilostat-employment-by-sector");
const ID = "ilostat-employment-by-sector";

describe("dataset registry", () => {
  const result = getDataset(ID);

  it("returns manifest and data for a known id", () => {
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.id).toBe(ID);
    expect(result.data.countries.length).toBe(result.manifest.countryCount);
  });

  it("returns a typed error for an unknown id or version", () => {
    expect(getDataset("nope")).toEqual({
      ok: false,
      error: "unknown_dataset",
      id: "nope",
    });
    expect(getDataset(ID, "1999-01-01")).toEqual({
      ok: false,
      error: "unknown_version",
      id: ID,
    });
  });

  it("finds a version explicitly and lists the bundled datasets", () => {
    if (!result.ok) throw new Error("dataset missing");
    expect(getDataset(ID, result.manifest.version).ok).toBe(true);
    expect(listDatasets().length).toBeGreaterThanOrEqual(1);
  });

  it("is read by the sector module: a result carries this dataset's version", () => {
    if (!result.ok) throw new Error("dataset missing");
    const used = runSimulation(defaultInput()).datasets;
    expect(used).toContainEqual({
      id: ID,
      version: result.manifest.version,
    });
    expect(datasetVersionOf(used)).toContain(
      `${ID}@${result.manifest.version}`,
    );
  });
});

describe("ilostat-employment-by-sector manifest", () => {
  const result = getDataset(ID);
  if (!result.ok) throw new Error("dataset missing");
  const { manifest, data } = result;

  it("records source, publisher, URL, indicator, date, license and attribution", () => {
    expect(manifest.source.name).toBe("ILOSTAT");
    expect(manifest.source.publisher).toContain("International Labour");
    expect(manifest.sourceUrl).toMatch(/^https:\/\/rplumber\.ilo\.org\//);
    expect(manifest.indicator).toBe("EMP_TEMP_SEX_ECO_NB_A");
    expect(manifest.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(manifest.version).toBe(manifest.retrievedOn);
    expect(manifest.license.name).toContain("CC BY 4.0");
    expect(manifest.license.url).toMatch(/^https:\/\//);
    expect(manifest.license.termsUrl).toMatch(/^https:\/\//);
    expect(manifest.attribution).toContain("ILOSTAT");
    expect(manifest.attribution).toContain("International Labour Organization");
    expect(manifest.unit).toContain("not full-time equivalents");
  });

  it("states the known limitations", () => {
    const text = manifest.limitations.join("\n");
    expect(text).toContain("ecology");
    expect(text).toContain("never 0");
    expect(text).toContain("Science");
    expect(text).toContain("not full-time equivalents");
  });

  it("matches the checksum of the data file", () => {
    const bytes = fs.readFileSync(path.join(dataDir, manifest.dataFile));
    const hash = createHash("sha256").update(bytes).digest("hex");
    expect(manifest.checksum).toBe(`sha256:${hash}`);
  });

  it("has valid, finite, non-negative values and a year inside the window", () => {
    const { from, to } = manifest.referenceWindow;
    expect(to - from).toBe(5);
    expect(Number(manifest.retrievedOn.slice(0, 4))).toBe(to);
    expect(data.countries.length).toBeGreaterThan(100);
    for (const c of data.countries) {
      expect(c.code, c.code).toMatch(/^[A-Z]{3}$/);
      expect(c.year, c.code).toBeGreaterThanOrEqual(from);
      expect(c.year, c.code).toBeLessThanOrEqual(to);
      expect(Object.keys(c.sections).join("")).toBe(ISIC_SECTIONS.join(""));
      const values = [
        c.total,
        c.unallocated,
        ...ISIC_SECTIONS.map((s) => c.sections[s]),
      ];
      for (const v of values) {
        if (v === null) continue;
        expect(Number.isFinite(v), c.code).toBe(true);
        expect(v, c.code).toBeGreaterThanOrEqual(0);
      }
      expect(c.total, c.code).toBeGreaterThan(0);
    }
  });

  it("has no aggregates and is sorted without duplicates", () => {
    const codes = data.countries.map((c) => c.code);
    expect(codes.some((code) => code.startsWith("X"))).toBe(false);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual(codes);
    const excluded = manifest.excludedCountries.map((e) => e.code);
    expect(excluded.some((code) => codes.includes(code))).toBe(false);
    expect(excluded.some((code) => code.startsWith("X"))).toBe(false);
  });

  it("conserves employment for every country: sectors + unallocated = total", () => {
    for (const c of data.countries) {
      const result = sectorEmployment(c, manifest.conservationTolerance);
      expect(result.ok, `${c.code}: ${JSON.stringify(result)}`).toBe(true);
      if (!result.ok) continue;
      expect(result.sectors.ecology, c.code).toBeNull();
    }
  });

  it("includes Ukraine with plausible sector figures", () => {
    const ukraine = data.countries.find((c) => c.code === "UKR");
    expect(ukraine).toBeDefined();
    if (!ukraine) return;
    const result = sectorEmployment(ukraine, manifest.conservationTolerance);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sectors.agriculture).toBe(ukraine.sections.A);
    expect(result.sectors.industry).toBeGreaterThan(0);
  });
});

describe("data directory", () => {
  it("only holds dated snapshot and manifest pairs", () => {
    const files = fs.readdirSync(dataDir);
    for (const f of files)
      expect(f).toMatch(/^\d{4}-\d{2}-\d{2}(\.manifest)?\.json$/);
    const data = files.filter((f) => !f.includes(".manifest."));
    for (const f of data) {
      expect(files).toContain(f.replace(/\.json$/, ".manifest.json"));
    }
  });

  it("passes `node scripts/simulation-datasets.mjs verify`", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(repo, "scripts/simulation-datasets.mjs"), "verify"],
      { encoding: "utf8", cwd: repo },
    );
    expect(out).toContain("OK:");
    expect(out).toContain(ID);
  });
});
