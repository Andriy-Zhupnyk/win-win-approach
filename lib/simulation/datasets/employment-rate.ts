// Employment-to-population ratio per country, and the countries the sector
// workforce model can use (spec 0030).
import { getDataset } from "./datasets";
import { EMPLOYMENT_BY_SECTOR_ID, EMPLOYMENT_RATE_ID } from "./types";

export interface EmploymentRate {
  ok: true;
  /** Employed persons as a fraction (0-1) of the population aged 15+. */
  fraction: number;
  /** Reference year of the ratio. */
  year: number;
  /** ILOSTAT source id and observation flag (B, U) as reported. */
  source: string;
  flag: string | null;
}

export interface NoEmploymentRate {
  ok: false;
  error: "no_data";
  code: string;
}

/** The ratio for an ISO 3166-1 alpha-3 code, or a typed "no data" result. */
export function employmentRate(
  countryCode: string,
): EmploymentRate | NoEmploymentRate {
  const dataset = getDataset(EMPLOYMENT_RATE_ID);
  const country = dataset.ok
    ? dataset.data.countries.find((c) => c.code === countryCode)
    : undefined;
  if (!country) return { ok: false, error: "no_data", code: countryCode };
  return {
    ok: true,
    fraction: country.ratio / 100,
    year: country.year,
    source: country.source,
    flag: country.flag,
  };
}

export interface ReferenceCountry {
  code: string;
  name: string;
  /** Reference year of the employment-by-sector data. */
  employmentYear: number;
  /** Reference year of the employment-to-population ratio. */
  rateYear: number;
}

/**
 * Countries present in both datasets, sorted by code: the only countries a
 * per-person sector intensity can be derived for. The two reference years can
 * differ.
 */
export function referenceCountries(): ReferenceCountry[] {
  const employment = getDataset(EMPLOYMENT_BY_SECTOR_ID);
  const rate = getDataset(EMPLOYMENT_RATE_ID);
  if (!employment.ok || !rate.ok) return [];
  const rateYears = new Map(rate.data.countries.map((c) => [c.code, c.year]));
  const out: ReferenceCountry[] = [];
  for (const c of employment.data.countries) {
    const rateYear = rateYears.get(c.code);
    if (rateYear === undefined) continue;
    out.push({
      code: c.code,
      name: c.name,
      employmentYear: c.year,
      rateYear,
    });
  }
  return out.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}
