// Spec 0030: the employment-to-population dataset and its helpers, checked
// offline against the committed snapshots.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getDataset } from "@/lib/simulation/datasets/datasets";
import {
  employmentRate,
  referenceCountries,
} from "@/lib/simulation/datasets/employment-rate";
import {
  EMPLOYMENT_BY_SECTOR_ID,
  EMPLOYMENT_RATE_ID,
} from "@/lib/simulation/datasets/types";
import { MODEL_VERSION, REGISTRY_VERSION } from "@/lib/simulation/version";

const repo = path.resolve(import.meta.dirname, "../..");
const dataDir = path.join(repo, "data/simulation", EMPLOYMENT_RATE_ID);

const rate = getDataset(EMPLOYMENT_RATE_ID);
const sector = getDataset(EMPLOYMENT_BY_SECTOR_ID);
if (!rate.ok || !sector.ok) throw new Error("dataset missing");

describe("ilostat-employment-to-population manifest", () => {
  const { manifest } = rate;

  it("records source, indicator, age band, sex, unit, date, license and attribution", () => {
    expect(manifest.source.name).toBe("ILOSTAT");
    expect(manifest.source.publisher).toContain("International Labour");
    expect(manifest.sourceUrl).toMatch(/^https:\/\/rplumber\.ilo\.org\//);
    expect(manifest.sourceUrl).toContain("id=EMP_DWAP_SEX_AGE_RT_A");
    expect(manifest.indicator).toBe("EMP_DWAP_SEX_AGE_RT_A");
    expect(manifest.sex).toBe("SEX_T");
    expect(manifest.ageBand).toBe("AGE_YTHADULT_YGE15");
    expect(manifest.ageBandLabel).toContain("15");
    expect(manifest.unit).toContain("percent");
    expect(manifest.unit).toContain("not full-time equivalents");
    expect(manifest.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(manifest.version).toBe(manifest.retrievedOn);
    expect(manifest.license.name).toContain("CC BY 4.0");
    expect(manifest.license.url).toMatch(/^https:\/\//);
    expect(manifest.license.termsUrl).toBe(
      "https://www.ilo.org/rights-and-permissions",
    );
    expect(manifest.attribution).toContain("ILOSTAT");
    expect(manifest.attribution).toContain("International Labour Organization");
    expect(manifest.attribution).toContain("CC BY 4.0");
  });

  it("states the known limitations", () => {
    const text = manifest.limitations.join("\n");
    expect(text).toContain("not full-time equivalents");
    expect(text).toContain("Reference years differ");
    expect(text).toContain("employment-by-sector");
  });

  it("lists excluded countries with a reason and none that are included", () => {
    expect(manifest.excludedCountries.length).toBeGreaterThan(0);
    const codes = new Set(rate.data.countries.map((c) => c.code));
    for (const e of manifest.excludedCountries) {
      expect(e.reason, e.code).toMatch(/^[a-z_0-9]+$/);
      expect(codes.has(e.code), e.code).toBe(false);
      expect(e.code.startsWith("X"), e.code).toBe(false);
    }
  });

  it("matches the checksum of the data file", () => {
    const bytes = fs.readFileSync(path.join(dataDir, manifest.dataFile));
    expect(manifest.checksum).toBe(
      `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    );
  });
});

describe("ilostat-employment-to-population data", () => {
  const { manifest, data } = rate;

  it("has finite ratios within 0-100 and years inside the window", () => {
    const { from, to } = manifest.referenceWindow;
    expect(to - from).toBe(5);
    expect(Number(manifest.retrievedOn.slice(0, 4))).toBe(to);
    expect(data.countries.length).toBe(manifest.countryCount);
    expect(data.countries.length).toBeGreaterThan(100);
    for (const c of data.countries) {
      expect(c.code, c.code).toMatch(/^[A-Z]{3}$/);
      expect(c.name, c.code).not.toBe("");
      expect(c.source, c.code).not.toBe("");
      expect(Number.isFinite(c.ratio), c.code).toBe(true);
      expect(c.ratio, c.code).toBeGreaterThanOrEqual(0);
      expect(c.ratio, c.code).toBeLessThanOrEqual(100);
      expect(Number.isInteger(c.year), c.code).toBe(true);
      expect(c.year, c.code).toBeGreaterThanOrEqual(from);
      expect(c.year, c.code).toBeLessThanOrEqual(to);
      expect([null, "B", "U"], c.code).toContain(c.flag);
    }
  });

  it("has no aggregates and is sorted without duplicates", () => {
    const codes = data.countries.map((c) => c.code);
    expect(codes.some((code) => code.startsWith("X"))).toBe(false);
    expect(new Set(codes).size).toBe(codes.length);
    expect([...codes].sort()).toEqual(codes);
  });
});

describe("employmentRate", () => {
  it("returns the ratio as a fraction with its year", () => {
    const ukr = rate.data.countries.find((c) => c.code === "UKR");
    expect(ukr).toBeDefined();
    if (!ukr) return;
    const result = employmentRate("UKR");
    expect(result).toEqual({
      ok: true,
      fraction: ukr.ratio / 100,
      year: ukr.year,
      source: ukr.source,
      flag: ukr.flag,
    });
    if (result.ok) {
      expect(result.fraction).toBeGreaterThan(0);
      expect(result.fraction).toBeLessThanOrEqual(1);
    }
  });

  it("returns a typed no-data result for an unknown or aggregate code", () => {
    expect(employmentRate("ZZZ")).toEqual({
      ok: false,
      error: "no_data",
      code: "ZZZ",
    });
    expect(employmentRate("X01").ok).toBe(false);
    expect(employmentRate("").ok).toBe(false);
    expect(employmentRate("ukr").ok).toBe(false);
  });

  it("returns no data for a country that is only in the sector dataset", () => {
    const rateCodes = new Set(rate.data.countries.map((c) => c.code));
    const only = sector.data.countries.find((c) => !rateCodes.has(c.code));
    if (!only) return; // every sector country also has a ratio
    expect(employmentRate(only.code).ok).toBe(false);
  });
});

describe("referenceCountries", () => {
  const list = referenceCountries();
  const rateByCode = new Map(rate.data.countries.map((c) => [c.code, c]));
  const sectorByCode = new Map(sector.data.countries.map((c) => [c.code, c]));

  it("is exactly the intersection of the two datasets, sorted", () => {
    const expected = [...sectorByCode.keys()]
      .filter((code) => rateByCode.has(code))
      .sort();
    expect(list.map((c) => c.code)).toEqual(expected);
    expect(list.length).toBeGreaterThan(50);
  });

  it("excludes countries that are in only one dataset", () => {
    const codes = new Set(list.map((c) => c.code));
    const onlySector = [...sectorByCode.keys()].filter(
      (code) => !rateByCode.has(code),
    );
    const onlyRate = [...rateByCode.keys()].filter(
      (code) => !sectorByCode.has(code),
    );
    // The real data has gaps on both sides, so both checks are exercised.
    expect(onlySector.length + onlyRate.length).toBeGreaterThan(0);
    for (const code of [...onlySector, ...onlyRate]) {
      expect(codes.has(code), code).toBe(false);
    }
  });

  it("carries both reference years", () => {
    for (const c of list) {
      expect(c.employmentYear, c.code).toBe(sectorByCode.get(c.code)?.year);
      expect(c.rateYear, c.code).toBe(rateByCode.get(c.code)?.year);
      expect(c.name, c.code).toBe(sectorByCode.get(c.code)?.name);
    }
    expect(list.find((c) => c.code === "UKR")).toBeDefined();
  });

  it("every listed country has a ratio from employmentRate", () => {
    for (const c of list) expect(employmentRate(c.code).ok, c.code).toBe(true);
  });
});

describe("simulation versions", () => {
  // Spec 0031: the sector module reads both datasets, so the model changed.
  it("has the v0.2 version constants", () => {
    expect(MODEL_VERSION).toBe("0.2.0");
    expect(REGISTRY_VERSION).toBe("2");
  });
});

describe("data directory and verify command", () => {
  it("only holds dated snapshot and manifest pairs", () => {
    const files = fs.readdirSync(dataDir);
    for (const f of files)
      expect(f).toMatch(/^\d{4}-\d{2}-\d{2}(\.manifest)?\.json$/);
    for (const f of files.filter((f) => !f.includes(".manifest."))) {
      expect(files).toContain(f.replace(/\.json$/, ".manifest.json"));
    }
  });

  it("`verify` passes for both bundled datasets", () => {
    const out = execFileSync(
      process.execPath,
      [path.join(repo, "scripts/simulation-datasets.mjs"), "verify"],
      { encoding: "utf8", cwd: repo },
    );
    expect(out).toContain("OK:");
    expect(out).toContain(EMPLOYMENT_BY_SECTOR_ID);
    expect(out).toContain(EMPLOYMENT_RATE_ID);
  });
});
