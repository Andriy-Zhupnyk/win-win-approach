// Rating bands for the period of necessary work T (years). One function,
// half-open boundaries, so every T >= 0 falls in exactly one band:
//
//   critical        T > threshold
//   long            40 < T <= threshold
//   initial         30 < T <= 40
//   intermediate    20 < T <= 30
//   high_potential  10 < T <= 20
//   target_gs        5 <= T <= 10
//   beyond_target        T < 5
//
// The bands are checked top-down, so a threshold at or below 40 simply makes
// `long` (and, below 30, the next bands) empty or shorter.
import type { RatingBand } from "./types";

export const RATING_BANDS: readonly RatingBand[] = [
  "critical",
  "long",
  "initial",
  "intermediate",
  "high_potential",
  "target_gs",
  "beyond_target",
];

export function rateNecessaryWork(
  necessaryWork: number,
  threshold: number,
): RatingBand {
  if (necessaryWork > threshold) return "critical";
  if (necessaryWork > 40) return "long";
  if (necessaryWork > 30) return "initial";
  if (necessaryWork > 20) return "intermediate";
  if (necessaryWork > 10) return "high_potential";
  if (necessaryWork >= 5) return "target_gs";
  return "beyond_target";
}
