// Types of the bundled simulation datasets (spec 0029). A dataset is a static,
// versioned, sourced JSON snapshot in data/simulation/; nothing is fetched at
// runtime.

/** ISIC Rev. 4 sections A-U. X ("not classified") is kept apart. */
export const ISIC_SECTIONS = [
  "A",
  "B",
  "C",
  "D",
  "E",
  "F",
  "G",
  "H",
  "I",
  "J",
  "K",
  "L",
  "M",
  "N",
  "O",
  "P",
  "Q",
  "R",
  "S",
  "T",
  "U",
] as const;
export type IsicSection = (typeof ISIC_SECTIONS)[number];

/** Fields every dataset manifest records. */
export interface BaseManifest {
  id: string;
  version: string;
  dataFile: string;
  title: string;
  source: { name: string; publisher: string };
  sourceUrl: string;
  sourcePage: string;
  /** ILOSTAT indicator code. */
  indicator: string;
  /** Day the snapshot was downloaded, YYYY-MM-DD. */
  retrievedOn: string;
  unit: string;
  referenceWindow: { from: number; to: number };
  selectionRule: string;
  license: { name: string; url: string; termsUrl: string; termsNote: string };
  /** Text that must accompany the data wherever it is shown. */
  attribution: string;
  /** `sha256:<hex>` of the data file. */
  checksum: string;
  countryCount: number;
  excludedCountries: { code: string; name?: string; reason: string }[];
  limitations: string[];
}

/** Manifest of the employment-by-sector dataset. */
export interface DatasetManifest extends BaseManifest {
  conservationTolerance: { absolute: number; relative: number };
}

/** Manifest of the employment-to-population dataset (spec 0030). */
export interface EmploymentRateManifest extends BaseManifest {
  /** ILOSTAT sex code; always total sexes. */
  sex: string;
  /** ILOSTAT age-band code, persons aged 15 and over. */
  ageBand: string;
  ageBandLabel: string;
}

/** One country: the latest valid reference year inside the window. */
export interface CountryEmployment {
  /** ISO 3166-1 alpha-3. */
  code: string;
  name: string;
  year: number;
  /** ILOSTAT source id of the underlying survey or record. */
  source: string;
  /** Total employment, thousands of persons. */
  total: number;
  /** Thousands of persons per ISIC section; null = not reported (never 0). */
  sections: Record<IsicSection, number | null>;
  /** ISIC section X (not classified); null = not reported. */
  unallocated: number | null;
  /** Sections (or "X") that ILOSTAT flags as unreliable. */
  unreliable: string[];
}

export interface EmploymentBySectorData {
  countries: CountryEmployment[];
}

/** One country's employment-to-population ratio (spec 0030). */
export interface CountryEmploymentRate {
  /** ISO 3166-1 alpha-3. */
  code: string;
  name: string;
  /** Latest reference year with a value inside the window. */
  year: number;
  /** ILOSTAT source id of the underlying survey or record. */
  source: string;
  /** Employed persons as a percentage (0-100) of the population aged 15+. */
  ratio: number;
  /** ILOSTAT observation flag (B = break in series, U = unreliable). */
  flag: string | null;
}

export interface EmploymentRateData {
  countries: CountryEmploymentRate[];
}

export const EMPLOYMENT_BY_SECTOR_ID = "ilostat-employment-by-sector";
export const EMPLOYMENT_RATE_ID = "ilostat-employment-to-population";

export interface EmploymentBySectorDataset {
  manifest: DatasetManifest;
  data: EmploymentBySectorData;
}

export interface EmploymentRateDataset {
  manifest: EmploymentRateManifest;
  data: EmploymentRateData;
}

export type Dataset = EmploymentBySectorDataset | EmploymentRateDataset;

export interface DatasetNotFound {
  ok: false;
  error: "unknown_dataset" | "unknown_version";
  id: string;
}

export type GetDatasetResult = ({ ok: true } & Dataset) | DatasetNotFound;
export type GetEmploymentBySectorResult =
  ({ ok: true } & EmploymentBySectorDataset) | DatasetNotFound;
export type GetEmploymentRateResult =
  ({ ok: true } & EmploymentRateDataset) | DatasetNotFound;

/** A dataset version a result was calculated with (spec 0031). */
export interface DatasetRef {
  id: string;
  version: string;
}
