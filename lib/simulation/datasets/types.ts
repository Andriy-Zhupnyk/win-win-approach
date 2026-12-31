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

export interface DatasetManifest {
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
  conservationTolerance: { absolute: number; relative: number };
  license: { name: string; url: string; termsUrl: string; termsNote: string };
  /** Text that must accompany the data wherever it is shown. */
  attribution: string;
  /** `sha256:<hex>` of the data file. */
  checksum: string;
  countryCount: number;
  excludedCountries: { code: string; name?: string; reason: string }[];
  limitations: string[];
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

export interface Dataset {
  manifest: DatasetManifest;
  data: EmploymentBySectorData;
}

export type GetDatasetResult =
  | ({ ok: true } & Dataset)
  | { ok: false; error: "unknown_dataset" | "unknown_version"; id: string };
