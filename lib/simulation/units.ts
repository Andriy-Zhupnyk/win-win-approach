// The one place where percentages (stored as 0-100 in the registry and the
// input) become fractions (0-1) used by formulas. Formulas work only in
// fractions, people and years.

export function percentToFraction(percent: number): number {
  return percent / 100;
}

export function fractionToPercent(fraction: number): number {
  return fraction * 100;
}
