// The dataset versions of a result (spec 0031), as one string for storing and
// for comparing: derived from the result, never a constant.
import { getDataset } from "./datasets/datasets";
import type { DatasetRef } from "./datasets/types";

/** Stored when a result used no dataset (manual mode, and every v0.1 result). */
export const NO_DATASETS = "none";

/** `id@version` of every used dataset joined with `+`, or `none`. */
export function datasetVersionOf(
  datasets: readonly DatasetRef[] | undefined,
): string {
  if (!datasets || datasets.length === 0) return NO_DATASETS;
  return datasets.map((d) => `${d.id}@${d.version}`).join("+");
}

/**
 * Set when a result used a dataset version that is no longer the newest one
 * bundled: the stored result is kept as it is, the notice says so.
 */
export function outdatedDatasets(
  datasets: readonly DatasetRef[] | undefined,
): { stored: string; current: string } | null {
  if (!datasets || datasets.length === 0) return null;
  const current = datasets.map((d) => {
    const latest = getDataset(d.id);
    return latest.ok ? { id: d.id, version: latest.manifest.version } : d;
  });
  const stored = datasetVersionOf(datasets);
  const now = datasetVersionOf(current);
  return stored === now ? null : { stored, current: now };
}
