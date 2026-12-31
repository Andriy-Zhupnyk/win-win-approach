// Sector-workforce module (model v0.2, spec 0031). Derives the required
// workforce from a reference country's real sector structure instead of one
// typed percentage. A reference-based estimate: "how many people work in each
// sector today in that country", scaled to the scenario. It is NOT a forecast
// of needs and NOT a minimum workforce.
//
// For the reference country: E_s = employment in sector s, E_tot = reported
// total employment (same unit), r = employment-to-population ratio (fraction
// of the population aged 15+; ILOSTAT, spec 0030).
//
//   i_s = r * (E_s / E_tot)               sector intensity per working-age person
//   P   = N * (1 - children_share)        working-age population of the scenario
//                                         (16+ by the model's definition; the
//                                         dataset's 15+ is a documented approximation)
//   W_s = P * i_s * needs / productivity  required FTE in sector s
//   W   = sum of W_s                      over sectors that have reference data
//   f   = W / N                           effective required share, fed to the
//                                         unchanged v0.1 workforce balance
//
// Persons employed are treated as FTE (hours are not in the data). A sector
// without reference data (`ecology`) has no row value (null, never 0) and is
// left out of W; so is the part of employment the dataset leaves unallocated.
//
// Shortage against the target period T*: capacity in FTE is B * a * (T* - E)
// (never below 0); the total shortage max(0, W - capacity) is split over the
// sectors in proportion to W_s. That split is a simplification, not a result of
// the data.
import { getDataset } from "../datasets/datasets";
import { employmentRate } from "../datasets/employment-rate";
import { sectorEmployment } from "../datasets/employment";
import { SECTOR_IDS, type SectorId } from "../datasets/sectors";
import {
  EMPLOYMENT_BY_SECTOR_ID,
  EMPLOYMENT_RATE_ID,
  type DatasetRef,
} from "../datasets/types";

export type SectorReferenceData = {
  /** Employed persons per sector; null = no reference data (never 0). */
  sectors: Readonly<Record<SectorId, number | null>>;
  /** E_tot: reported total employment, in the same unit as `sectors`. */
  total: number;
  /** ISIC X (not classified), same unit; null = not reported. */
  unallocated: number | null;
  /** r: employed persons as a fraction (0-1) of the population aged 15+. */
  employmentRate: number;
};

export type SectorWorkforceInput = {
  reference: SectorReferenceData;
  /** N, people. */
  population: number;
  /** Fraction (0-1). */
  childrenShare: number;
  /** Needs per person relative to the reference country (ratio). */
  needs: number;
  /** One combined productivity factor relative to the reference (ratio > 0). */
  productivity: number;
};

export type SectorWorkforceRow = {
  id: SectorId;
  /** W_s, FTE; null = no reference data for this sector. */
  requiredFte: number | null;
  /** W_s / W (0-1); null when `requiredFte` is null. */
  shareOfTotal: number | null;
  /** Gap to the target period, FTE; null when `requiredFte` is null. */
  shortageFte: number | null;
};

export type SectorWorkforce = {
  /** All 13 sectors in model order; `shortageFte` is filled by `withShortage`. */
  rows: SectorWorkforceRow[];
  /** P, people. */
  workingAgePopulation: number;
  /** W, FTE. */
  requiredFte: number;
  /** f = W / N, a fraction (0-1 for realistic inputs, not clamped). */
  requiredShare: number;
  /** Unallocated employment as a fraction of the reported total (0 if none). */
  unallocatedShare: number;
  /** Sectors without reference data. */
  omitted: SectorId[];
};

export function sectorWorkforce(input: SectorWorkforceInput): SectorWorkforce {
  const { reference, population, childrenShare, needs, productivity } = input;
  const workingAgePopulation = population * (1 - childrenShare);
  const scale =
    (workingAgePopulation * reference.employmentRate * needs) /
    (reference.total * productivity);

  const fte = SECTOR_IDS.map((id) => {
    const employed = reference.sectors[id];
    return { id, requiredFte: employed === null ? null : employed * scale };
  });
  const requiredFte = fte.reduce((sum, row) => sum + (row.requiredFte ?? 0), 0);

  return {
    rows: fte.map((row) => ({
      id: row.id,
      requiredFte: row.requiredFte,
      shareOfTotal:
        row.requiredFte === null
          ? null
          : requiredFte > 0
            ? row.requiredFte / requiredFte
            : 0,
      shortageFte: null,
    })),
    workingAgePopulation,
    requiredFte,
    requiredShare: population > 0 ? requiredFte / population : 0,
    unallocatedShare:
      reference.unallocated === null
        ? 0
        : reference.unallocated / reference.total,
    omitted: fte.filter((row) => row.requiredFte === null).map((r) => r.id),
  };
}

/**
 * Splits the shortage max(0, W - capacity) over the sectors in proportion to
 * W_s. `capacityFte` is B * a * (T* - E), never below 0 here.
 */
export function withShortage(
  rows: readonly SectorWorkforceRow[],
  requiredFte: number,
  capacityFte: number,
): { rows: SectorWorkforceRow[]; shortageFte: number } {
  const shortageFte = Math.max(0, requiredFte - Math.max(0, capacityFte));
  return {
    shortageFte,
    rows: rows.map((row) => ({
      ...row,
      shortageFte:
        row.requiredFte === null
          ? null
          : requiredFte > 0
            ? (shortageFte * row.requiredFte) / requiredFte
            : 0,
    })),
  };
}

export type ReferenceInfo = {
  /** ISO 3166-1 alpha-3. */
  country: string;
  /** English name from the dataset (the UI localizes it). */
  countryName: string;
  employmentYear: number;
  rateYear: number;
  datasets: DatasetRef[];
  /** Attribution text of every dataset used, to be shown with the numbers. */
  attribution: string[];
  /** Employment ILOSTAT leaves unallocated, as a fraction of the total. */
  unallocatedShare: number;
};

export type LoadedReference = {
  data: SectorReferenceData;
  info: ReferenceInfo;
};

/** The latest bundled snapshots for a country, or null when it has no data. */
export function loadReference(code: string): LoadedReference | null {
  const employment = getDataset(EMPLOYMENT_BY_SECTOR_ID);
  const rate = getDataset(EMPLOYMENT_RATE_ID);
  if (!employment.ok || !rate.ok) return null;
  const country = employment.data.countries.find((c) => c.code === code);
  const ratio = employmentRate(code);
  if (!country || !ratio.ok) return null;
  const sectors = sectorEmployment(country);
  if (!sectors.ok) return null;
  return {
    data: {
      sectors: sectors.sectors,
      total: sectors.total,
      unallocated: sectors.unallocated,
      employmentRate: ratio.fraction,
    },
    info: {
      country: country.code,
      countryName: country.name,
      employmentYear: country.year,
      rateYear: ratio.year,
      datasets: [
        { id: employment.manifest.id, version: employment.manifest.version },
        { id: rate.manifest.id, version: rate.manifest.version },
      ],
      attribution: [employment.manifest.attribution, rate.manifest.attribution],
      unallocatedShare:
        sectors.unallocated === null ? 0 : sectors.unallocated / sectors.total,
    },
  };
}
