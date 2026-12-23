/** Yearly federal rules behind the marketplace subsidy (premium tax credit). */
export interface SubsidyYear {
  year: number;
  /** Poverty level used for this coverage year (48 states): first person, and each one after. */
  povertyFirst: number;
  povertyEach: number;
  /** [income / poverty level, share of income owed toward the benchmark plan], linear in between. */
  shares: ReadonlyArray<readonly [number, number]>;
}

/** Oldest first. Sources: HHS poverty guidelines; IRS Rev. Proc. 2025-25 and 2026-26. */
export const SUBSIDY_YEARS: readonly SubsidyYear[] = [
  {
    year: 2026, povertyFirst: 15650, povertyEach: 5500,
    shares: [[1.33, 0.021], [1.33, 0.0314], [1.5, 0.0419], [2, 0.066], [2.5, 0.0844], [3, 0.0996], [4, 0.0996]],
  },
  {
    year: 2027, povertyFirst: 15960, povertyEach: 5680,
    shares: [[1.33, 0.0215], [1.33, 0.0323], [1.5, 0.043], [2, 0.0678], [2.5, 0.0866], [3, 0.1022], [4, 0.1022]],
  },
];

/**
 * Rules for a coverage year, or the closest year we have.
 * @param year Coverage year.
 * @returns Rules; compare `.year` to see whether they are exact.
 */
export function subsidyRulesFor(year: number): SubsidyYear {
  return SUBSIDY_YEARS.find(r => r.year === year) ?? (year < SUBSIDY_YEARS[0].year ? SUBSIDY_YEARS[0] : SUBSIDY_YEARS[SUBSIDY_YEARS.length - 1]);
}

/**
 * Highest income that still gets a subsidy: 4 times the poverty level.
 * @param rules Rules for the coverage year.
 * @param people Persons on the tax return.
 */
export function incomeLimit(rules: SubsidyYear, people: number): number {
  return 4 * (rules.povertyFirst + rules.povertyEach * Math.max(0, people - 1));
}

/**
 * Yearly dollars a household owes toward the benchmark plan.
 * @param magi Marketplace MAGI.
 * @param limit Income limit (4 times the poverty level) in the same year.
 * @param shares Income-share table.
 */
export function expectedContribution(magi: number, limit: number, shares: SubsidyYear['shares']): number {
  const ratio = (4 * magi) / limit;
  if (ratio < shares[0][0]) return shares[0][1] * Math.max(0, magi);
  for (let i = 1; i < shares.length; i++) {
    const [r1, s1] = shares[i];
    const [r0, s0] = shares[i - 1];
    if (ratio <= r1 && r1 > r0) return (s0 + ((ratio - r0) / (r1 - r0)) * (s1 - s0)) * magi;
  }
  return shares[shares.length - 1][1] * magi;
}
