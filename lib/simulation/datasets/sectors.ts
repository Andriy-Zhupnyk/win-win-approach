// The 13 sectors of the model and the ISIC Rev. 4 sections that feed them
// (spec 0029). The mapping lives in isic-mapping.json so the dataset tool
// (scripts/simulation-datasets.mjs) checks the very same table. Rules:
//  - every ISIC section A-U belongs to exactly one sector (no gap, no double
//    counting);
//  - X ("not classified") is never put in a sector, it stays "unallocated";
//  - ecology has no reference data (it is part of E and cannot be separated),
//    so it is unavailable (null), never 0;
//  - science (part of M) cannot be separated from trade_services here.
import mapping from "./isic-mapping.json";
import type { IsicSection } from "./types";

export const SECTOR_IDS = [
  "industry",
  "health_care",
  "agriculture",
  "construction",
  "education_science",
  "transport",
  "utilities",
  "energy",
  "trade_services",
  "it_communications",
  "public_admin",
  "culture_sport",
  "ecology",
] as const;
export type SectorId = (typeof SECTOR_IDS)[number];

export const UNALLOCATED_SECTION = "X";

export const CONSERVATION_TOLERANCE: { absolute: number; relative: number } =
  mapping.tolerance;

/** ISIC sections feeding each sector (empty = no reference data). */
export const SECTOR_SECTIONS = Object.fromEntries(
  mapping.sectors.map((s) => [s.id, s.isic as IsicSection[]]),
) as unknown as Record<SectorId, readonly IsicSection[]>; // keys checked by tests

/** The sector an ISIC section belongs to. */
export function sectorOfSection(section: IsicSection): SectorId {
  const found = SECTOR_IDS.find((id) => SECTOR_SECTIONS[id].includes(section));
  if (!found) throw new Error(`ISIC section ${section} is not mapped`);
  return found;
}

/** Translation key of a sector name (messages/*.json). */
export function sectorTranslationKey(id: SectorId): string {
  return `simulation.sectors.${id}`;
}
