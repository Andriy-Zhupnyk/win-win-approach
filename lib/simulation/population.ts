// Population split by age group from the three shares, with counts that sum
// exactly to the total (largest-remainder rounding).
export type PopulationSplit = {
  total: number;
  children: number;
  workingAge: number;
  /** 65+ group, from the `elderly_share` parameter. */
  elderly: number;
  /** Shares in percent; they sum to 100 by construction. */
  sharesPercent: { children: number; workingAge: number; elderly: number };
};

export function splitPopulation(
  total: number,
  childrenSharePercent: number,
  elderlySharePercent: number,
): PopulationSplit {
  // Working-age share is the remainder, so the three always sum to 100.
  const workingAgeSharePercent =
    100 - childrenSharePercent - elderlySharePercent;
  const shares = [
    childrenSharePercent,
    workingAgeSharePercent,
    elderlySharePercent,
  ];

  const exact = shares.map((share) => (total * share) / 100);
  const counts = exact.map((value) => Math.floor(value));
  let leftover = total - counts.reduce((sum, c) => sum + c, 0);

  // Hand the leftover units to the largest fractional parts; ties go to the
  // earlier group (children, working age, elderly) so the result is stable.
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((x, y) => y.fraction - x.fraction || x.index - y.index);
  for (let i = 0; leftover > 0; i = (i + 1) % order.length) {
    counts[order[i].index] += 1;
    leftover -= 1;
  }

  return {
    total,
    children: counts[0],
    workingAge: counts[1],
    elderly: counts[2],
    sharesPercent: {
      children: shares[0],
      workingAge: shares[1],
      elderly: shares[2],
    },
  };
}
