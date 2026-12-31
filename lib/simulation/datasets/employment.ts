// Employment per model sector for one country (spec 0029).
import {
  CONSERVATION_TOLERANCE,
  SECTOR_IDS,
  SECTOR_SECTIONS,
  type SectorId,
} from "./sectors";
import {
  ISIC_SECTIONS,
  type CountryEmployment,
  type IsicSection,
} from "./types";

export interface SectorEmployment {
  ok: true;
  /** Thousands of employed persons; null = no reference data (ecology, or a
   *  sector whose sections ILOSTAT did not report). Never 0 by default. */
  sectors: Record<SectorId, number | null>;
  /** ISIC X (not classified); null when not reported. */
  unallocated: number | null;
  total: number;
  /** ISIC sections ILOSTAT did not report for this country. */
  missingSections: IsicSection[];
}

export interface ConservationFailure {
  ok: false;
  error: "conservation_failed";
  /** sectors + unallocated - total, thousands of persons. */
  difference: number;
  allowed: number;
}

// Values carry three decimals (persons); rounding keeps sums free of float noise.
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Employed persons per sector. Checks that sectors + unallocated equal the
 * reported total within the rounding tolerance and rejects the country
 * otherwise; it never adjusts the numbers.
 */
export function sectorEmployment(
  country: CountryEmployment,
  tolerance = CONSERVATION_TOLERANCE,
): SectorEmployment | ConservationFailure {
  const sectors = {} as Record<SectorId, number | null>;
  let sum = 0;
  for (const id of SECTOR_IDS) {
    let value: number | null = null;
    for (const section of SECTOR_SECTIONS[id]) {
      const part = country.sections[section];
      if (part !== null) value = (value ?? 0) + part;
    }
    sectors[id] = value === null ? null : round3(value);
    sum += sectors[id] ?? 0;
  }
  sum += country.unallocated ?? 0;
  const difference = round3(sum - country.total);
  const allowed = Math.max(
    tolerance.absolute,
    tolerance.relative * country.total,
  );
  if (Math.abs(difference) > allowed + 1e-9) {
    return { ok: false, error: "conservation_failed", difference, allowed };
  }
  return {
    ok: true,
    sectors,
    unallocated: country.unallocated,
    total: country.total,
    missingSections: ISIC_SECTIONS.filter((s) => country.sections[s] === null),
  };
}
