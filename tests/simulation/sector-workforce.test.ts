// Spec 0031 — the sector module (hand-computed case, factor scaling, null
// sector, shortage) and the engine's `auto` mode built on it.
import { describe, expect, it } from "vitest";
import { getDataset } from "@/lib/simulation/datasets/datasets";
import { sectorEmployment } from "@/lib/simulation/datasets/employment";
import { employmentRate } from "@/lib/simulation/datasets/employment-rate";
import { SECTOR_IDS, type SectorId } from "@/lib/simulation/datasets/sectors";
import { runSimulation } from "@/lib/simulation/engine";
import {
  loadReference,
  sectorWorkforce,
  withShortage,
  type SectorReferenceData,
} from "@/lib/simulation/modules/sector-workforce";
import { defaultInput, type SimulationInput } from "@/lib/simulation/registry";
import { resolveInput } from "@/lib/simulation/validation";

// A small made-up country (thousand persons): 12 sectors with data, ecology
// without, 5 % of employment unallocated, employment rate 50 %.
const TEST_SECTORS: Record<SectorId, number | null> = {
  industry: 300,
  health_care: 100,
  agriculture: 100,
  construction: 50,
  education_science: 50,
  transport: 50,
  utilities: 20,
  energy: 20,
  trade_services: 150,
  it_communications: 30,
  public_admin: 50,
  culture_sport: 30,
  ecology: null,
};
const REFERENCE: SectorReferenceData = {
  sectors: TEST_SECTORS,
  total: 1000,
  unallocated: 50,
  employmentRate: 0.5,
};
const BASE = {
  reference: REFERENCE,
  population: 1_000_000,
  childrenShare: 0.2,
  needs: 1,
  productivity: 1,
};

const sum = (values: (number | null)[]) =>
  values.reduce<number>((total, v) => total + (v ?? 0), 0);

describe("sectorWorkforce", () => {
  it("matches the hand-computed case", () => {
    // P = 1e6 * 0.8 = 800 000; i_s = 0.5 * E_s / 1000; W_s = P * i_s
    // => W_s = E_s * 400. Industry: 120 000. Total (950 of 1000): 380 000.
    const r = sectorWorkforce(BASE);
    expect(r.workingAgePopulation).toBeCloseTo(800_000, 6);
    const row = (id: SectorId) => r.rows.find((x) => x.id === id)!;
    expect(row("industry").requiredFte).toBeCloseTo(120_000, 6);
    expect(row("health_care").requiredFte).toBeCloseTo(40_000, 6);
    expect(row("culture_sport").requiredFte).toBeCloseTo(12_000, 6);
    expect(r.requiredFte).toBeCloseTo(380_000, 6);
    // f = W / N
    expect(r.requiredShare).toBeCloseTo(0.38, 12);
    expect(row("industry").shareOfTotal).toBeCloseTo(300 / 950, 12);
  });

  it("returns all 13 sectors in model order", () => {
    expect(sectorWorkforce(BASE).rows.map((r) => r.id)).toEqual([
      ...SECTOR_IDS,
    ]);
  });

  it("leaves ecology null, out of the total, and never 0", () => {
    const r = sectorWorkforce(BASE);
    const ecology = r.rows.find((x) => x.id === "ecology")!;
    expect(ecology).toEqual({
      id: "ecology",
      requiredFte: null,
      shareOfTotal: null,
      shortageFte: null,
    });
    expect(r.omitted).toEqual(["ecology"]);
    expect(sum(r.rows.map((x) => x.requiredFte))).toBeCloseTo(r.requiredFte, 6);
    expect(sum(r.rows.map((x) => x.shareOfTotal))).toBeCloseTo(1, 12);
  });

  it("does not assign unallocated employment to any sector", () => {
    const r = sectorWorkforce(BASE);
    expect(r.unallocatedShare).toBeCloseTo(0.05, 12);
    // Sectors alone are 950 of 1000: the 50 are simply not in W.
    expect(r.requiredFte).toBeCloseTo(800_000 * 0.5 * (950 / 1000), 6);
    const none = sectorWorkforce({
      ...BASE,
      reference: { ...REFERENCE, unallocated: null },
    });
    expect(none.unallocatedShare).toBe(0);
  });

  it("doubling needs doubles every W_s; doubling productivity halves them", () => {
    const base = sectorWorkforce(BASE);
    const needs = sectorWorkforce({ ...BASE, needs: 2 });
    const productive = sectorWorkforce({ ...BASE, productivity: 2 });
    base.rows.forEach((row, i) => {
      if (row.requiredFte === null) return;
      expect(needs.rows[i].requiredFte).toBeCloseTo(row.requiredFte * 2, 6);
      expect(productive.rows[i].requiredFte).toBeCloseTo(
        row.requiredFte / 2,
        6,
      );
    });
    expect(needs.requiredFte).toBeCloseTo(base.requiredFte * 2, 6);
    expect(productive.requiredShare).toBeCloseTo(base.requiredShare / 2, 12);
  });

  it("scales with the working-age population", () => {
    const small = sectorWorkforce({ ...BASE, population: 500_000 });
    expect(small.requiredFte).toBeCloseTo(190_000, 6);
    // The share of the population stays the same.
    expect(small.requiredShare).toBeCloseTo(0.38, 12);
    const noChildren = sectorWorkforce({ ...BASE, childrenShare: 0 });
    expect(noChildren.requiredFte).toBeCloseTo(475_000, 6);
  });

  it("reports a sector the country does not report as omitted", () => {
    const r = sectorWorkforce({
      ...BASE,
      reference: {
        ...REFERENCE,
        sectors: { ...TEST_SECTORS, energy: null },
      },
    });
    expect(r.omitted).toEqual(["energy", "ecology"]);
    expect(r.rows.find((x) => x.id === "energy")!.requiredFte).toBeNull();
  });

  it("is deterministic and does not mutate its input", () => {
    const copy = structuredClone(BASE);
    const first = JSON.stringify(sectorWorkforce(BASE));
    expect(JSON.stringify(sectorWorkforce(BASE))).toBe(first);
    expect(BASE).toEqual(copy);
  });
});

describe("withShortage", () => {
  const rows = sectorWorkforce(BASE).rows;
  const W = sectorWorkforce(BASE).requiredFte;

  it("splits the total shortage in proportion to W_s and sums to it", () => {
    const { rows: out, shortageFte } = withShortage(rows, W, 280_000);
    expect(shortageFte).toBeCloseTo(100_000, 6);
    expect(sum(out.map((r) => r.shortageFte))).toBeCloseTo(shortageFte, 6);
    const industry = out.find((r) => r.id === "industry")!;
    expect(industry.shortageFte).toBeCloseTo(100_000 * (300 / 950), 6);
    // Proportional: shortage / W_s is the same for every sector with data.
    for (const row of out) {
      if (row.requiredFte === null) continue;
      expect(row.shortageFte! / row.requiredFte).toBeCloseTo(100_000 / W, 12);
    }
  });

  it("is zero when the capacity covers the demand", () => {
    for (const capacity of [W, W + 1, 10 * W]) {
      const { rows: out, shortageFte } = withShortage(rows, W, capacity);
      expect(shortageFte).toBe(0);
      for (const row of out) {
        expect(row.shortageFte).toBe(row.requiredFte === null ? null : 0);
      }
    }
  });

  it("treats a negative capacity as no capacity and keeps ecology null", () => {
    const { rows: out, shortageFte } = withShortage(rows, W, -5_000);
    expect(shortageFte).toBeCloseTo(W, 6);
    expect(out.find((r) => r.id === "ecology")!.shortageFte).toBeNull();
  });

  it("does not divide by zero when nothing is required", () => {
    const empty = sectorWorkforce({ ...BASE, needs: 0 });
    const { rows: out, shortageFte } = withShortage(empty.rows, 0, 0);
    expect(shortageFte).toBe(0);
    expect(
      out.every((r) => r.shortageFte === 0 || r.requiredFte === null),
    ).toBe(true);
  });
});

describe("loadReference", () => {
  it("reads the bundled snapshots for a country", () => {
    const loaded = loadReference("UKR")!;
    expect(loaded.info.country).toBe("UKR");
    expect(loaded.info.employmentYear).toBe(2021);
    expect(loaded.info.rateYear).toBe(2021);
    expect(loaded.info.datasets.map((d) => d.id)).toEqual([
      "ilostat-employment-by-sector",
      "ilostat-employment-to-population",
    ]);
    expect(loaded.info.attribution).toHaveLength(2);
    expect(loaded.data.sectors.ecology).toBeNull();
    expect(loaded.data.employmentRate).toBeCloseTo(0.49266, 5);
  });

  it("returns null for an unknown country", () => {
    expect(loadReference("XXX")).toBeNull();
  });
});

function auto(overrides: Partial<SimulationInput> = {}) {
  const resolved = resolveInput({ ...defaultInput(), ...overrides });
  if (!resolved.ok) throw new Error(JSON.stringify(resolved.errors));
  return runSimulation(resolved.input);
}

describe("runSimulation in auto mode", () => {
  it("derives W, f and the balance from the dataset (UKR defaults)", () => {
    const r = auto();
    const dataset = getDataset("ilostat-employment-by-sector");
    if (!dataset.ok) throw new Error("dataset");
    const ukraine = dataset.data.countries.find((c) => c.code === "UKR")!;
    const employed = sectorEmployment(ukraine);
    if (!employed.ok) throw new Error("conservation");
    const rate = employmentRate("UKR");
    if (!rate.ok) throw new Error("no rate");
    const inSectors = SECTOR_IDS.reduce(
      (total, id) => total + (employed.sectors[id] ?? 0),
      0,
    );
    // W = N * (1 - children) * r * (sum of sector employment / total).
    const W = 10_000_000 * 0.8 * rate.fraction * (inSectors / employed.total);
    expect(r.status).toBe("ok");
    expect(r.workforce.requiredFte).toBeCloseTo(W, 4);
    // The unchanged v0.1 formula: T = E + W / (B * a).
    const B = 10_000_000 / 70;
    expect(r.periods.necessaryWork).toBeCloseTo(1.5 + W / 0.85 / B, 9);
    expect(r.workforce.peopleRequired).toBeCloseTo(W / 0.85, 4);
  });

  it("returns 13 rows that sum to W, with ecology null", () => {
    const r = auto();
    const rows = r.workforce.bySector!;
    expect(rows.map((x) => x.id)).toEqual([...SECTOR_IDS]);
    expect(rows.find((x) => x.id === "ecology")!.requiredFte).toBeNull();
    expect(sum(rows.map((x) => x.requiredFte))).toBeCloseTo(
      r.workforce.requiredFte,
      4,
    );
    expect(sum(rows.map((x) => x.shareOfTotal))).toBeCloseTo(1, 12);
  });

  it("carries the reference and the dataset versions", () => {
    const r = auto({ "economy.reference_country": "DEU" });
    expect(r.reference?.country).toBe("DEU");
    expect(r.reference?.countryName).toBe("Germany");
    expect(r.datasets).toEqual([
      { id: "ilostat-employment-by-sector", version: "2026-12-31" },
      { id: "ilostat-employment-to-population", version: "2026-12-31" },
    ]);
    expect(r.reference?.datasets).toEqual(r.datasets);
  });

  it("warns about the reference basis, FTE, ecology, unallocated and the year", () => {
    const codes = (r: ReturnType<typeof auto>) => r.warnings.map((w) => w.code);
    const ukraine = auto();
    expect(codes(ukraine)).toEqual(
      expect.arrayContaining([
        "reference_based_estimate",
        "persons_treated_as_fte",
        "ecology_omitted",
        "reference_year_before_2022",
        "uncalibrated_assumptions",
        "simplified_model",
      ]),
    );
    // Ukraine reports no unallocated employment.
    expect(codes(ukraine)).not.toContain("unallocated_omitted");
    // Angola: reference years after 2021 and some unallocated employment.
    const reference = loadReference("AGO")!;
    expect(reference.info.employmentYear).toBeGreaterThanOrEqual(2022);
    const angola = auto({ "economy.reference_country": "AGO" });
    expect(codes(angola)).not.toContain("reference_year_before_2022");
    const share = angola.warnings.find((w) => w.code === "unallocated_omitted");
    expect(share?.params.share).toBeCloseTo(1.65, 2);
  });

  it("warns when a country does not report a sector", () => {
    const r = auto({ "economy.reference_country": "AFG" });
    const warning = r.warnings.find(
      (w) => w.code === "sectors_missing_in_reference",
    );
    expect(warning?.params.count).toBeGreaterThan(0);
    const missing = r.workforce.bySector!.filter(
      (x) => x.requiredFte === null && x.id !== "ecology",
    );
    expect(missing).toHaveLength(warning!.params.count);
  });

  it("doubling needs doubles each W_s; doubling productivity halves them", () => {
    const base = auto().workforce.bySector!;
    const needs = auto({ "needs.relative_to_reference": 2 }).workforce
      .bySector!;
    const productive = auto({
      "production.productivity_relative_to_reference": 2,
    }).workforce.bySector!;
    base.forEach((row, i) => {
      if (row.requiredFte === null) return;
      expect(needs[i].requiredFte).toBeCloseTo(row.requiredFte * 2, 6);
      expect(productive[i].requiredFte).toBeCloseTo(row.requiredFte / 2, 6);
    });
  });

  it("computes the gap to the target period from the annual cohorts", () => {
    const r = auto();
    // Capacity at T* = 10: B * a * (T* - E) = (1e7 / 70) * 0.85 * 8.5.
    const capacity = (10_000_000 / 70) * 0.85 * (10 - 1.5);
    expect(r.workforce.shortageFte).toBeCloseTo(
      r.workforce.requiredFte - capacity,
      4,
    );
    const rows = r.workforce.bySector!;
    expect(sum(rows.map((x) => x.shortageFte))).toBeCloseTo(
      r.workforce.shortageFte!,
      4,
    );
    // A far-away target period leaves no gap.
    const relaxed = auto({ "labor.target_period_years": 49 });
    expect(relaxed.workforce.shortageFte).toBe(0);
  });

  it("makes the sector entry available and keeps the other results unavailable", () => {
    const ids = auto().unavailable.map((u) => u.id);
    expect(ids).not.toContain("sector_workforce");
    expect(ids).toContain("minimum_workforce");
    const minimum = auto().unavailable.find(
      (u) => u.id === "minimum_workforce",
    );
    expect(minimum?.reasonCode).toBe("no_minimum_model");
  });

  it("lists the auto assumptions and limitations", () => {
    const r = auto();
    expect(r.assumptions).toEqual(
      expect.arrayContaining([
        "reference_based_not_forecast",
        "persons_treated_as_fte",
        "single_productivity_factor",
        "shortage_allocated_proportionally",
      ]),
    );
    expect(r.assumptions).not.toContain("fte_share_is_input");
    expect(r.limitations).toContain("ecology_no_reference_data");
    expect(r.limitations).not.toContain("no_sectors");
  });

  it("ignores the manual percentage and is byte-identical for identical input", () => {
    const a = auto({ "labor.required_fte_share": 10 });
    const b = auto({ "labor.required_fte_share": 90 });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.stringify(auto())).toBe(JSON.stringify(auto()));
  });

  it("becomes infeasible, not clamped, when the factors demand too much", () => {
    const r = auto({
      "needs.relative_to_reference": 2,
      "production.productivity_relative_to_reference": 0.5,
    });
    expect(r.status).toBe("infeasible");
    expect(r.periods.endAge).toBeNull();
    expect(r.warnings.map((w) => w.code)).toContain(
      "infeasible_exceeds_lifespan",
    );
  });

  it("throws for a country without reference data (a caller bug)", () => {
    const input = {
      ...defaultInput(),
      "economy.reference_country": "XXX",
    } as SimulationInput;
    expect(() => runSimulation(input)).toThrow(/No reference data/);
  });
});

describe("runSimulation in manual mode", () => {
  it("does not run the sector module", () => {
    const r = runSimulation({
      ...defaultInput(),
      "labor.fte_source": "manual",
    });
    expect(r.workforce.bySector).toBeNull();
    expect(r.workforce.shortageFte).toBeNull();
    expect(r.reference).toBeNull();
    expect(r.datasets).toEqual([]);
    expect(r.unavailable.map((u) => u.id)).toContain("sector_workforce");
    expect(r.warnings.map((w) => w.code)).not.toContain(
      "reference_based_estimate",
    );
  });
});
