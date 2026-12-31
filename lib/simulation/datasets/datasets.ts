// Registry of the bundled datasets (specs 0029, 0030). Snapshots are JSON files
// in data/simulation/<id>/<version>.json, imported at build time. A released
// snapshot is never edited: a refresh adds a new version next to the old one,
// so saved scenarios stay reproducible.
import ilostatEmploymentManifest from "../../../data/simulation/ilostat-employment-by-sector/2026-12-31.manifest.json";
import ilostatEmployment from "../../../data/simulation/ilostat-employment-by-sector/2026-12-31.json";
import ilostatRateManifest from "../../../data/simulation/ilostat-employment-to-population/2026-12-31.manifest.json";
import ilostatRate from "../../../data/simulation/ilostat-employment-to-population/2026-12-31.json";
import type {
  Dataset,
  GetDatasetResult,
  GetEmploymentBySectorResult,
  GetEmploymentRateResult,
} from "./types";

/** Oldest first; the last entry of an id is its current version. */
const DATASETS: Dataset[] = [
  { manifest: ilostatEmploymentManifest, data: ilostatEmployment },
  { manifest: ilostatRateManifest, data: ilostatRate },
];

export function listDatasets(): Dataset[] {
  return DATASETS;
}

/** A dataset by id (latest version unless one is given). */
export function getDataset(
  id: "ilostat-employment-by-sector",
  version?: string,
): GetEmploymentBySectorResult;
export function getDataset(
  id: "ilostat-employment-to-population",
  version?: string,
): GetEmploymentRateResult;
export function getDataset(id: string, version?: string): GetDatasetResult;
export function getDataset(id: string, version?: string): GetDatasetResult {
  const versions = DATASETS.filter((d) => d.manifest.id === id);
  if (versions.length === 0) return { ok: false, error: "unknown_dataset", id };
  const found =
    version === undefined
      ? versions[versions.length - 1]
      : versions.find((d) => d.manifest.version === version);
  if (!found) return { ok: false, error: "unknown_version", id };
  return { ok: true, ...found };
}
