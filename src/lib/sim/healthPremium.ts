// Health insurance premiums before Medicare, driven only by the user's own quotes.
//
// We never estimate what a plan costs. The user gives four numbers from their
// marketplace account (income today, premium at that income, the income where the
// subsidy ends, and the full price). Between those points the premium follows the
// legal formula: the subsidy is a benchmark premium minus a set share of income,
// and it stops completely above the limit (400% of the poverty level).

/** Four facts from the user's marketplace account, household totals. */
export interface HealthQuotes {
  /** Income (MAGI) the premium today is based on. */
  magi: number;
  /** Monthly premium paid today, after the subsidy. */
  premiumMonthly: number;
  /** Highest income that still gets a subsidy. */
  limitMagi: number;
  /** Monthly premium with no subsidy. */
  fullPremiumMonthly: number;
  /** Annual spending in the profile already includes today's premium. */
  inSpending: boolean;
}

/** How one year's premium compares with today's quotes. */
export interface PremiumIndex {
  /** Growth in insurance prices since today. */
  price: number;
  /** Growth in the poverty level (and so the income limit) since today. */
  limit: number;
  /** Share of the people on today's plan who are still on it (0-1). */
  people: number;
}

/** Age at which marketplace coverage ends. */
export const MEDICARE_AGE = 65;

/**
 * [income / poverty level, share of income owed toward the benchmark plan] for
 * 2026 coverage (Rev. Proc. 2025-25); linear in between.
 */
const SHARE_OF_INCOME: ReadonlyArray<readonly [number, number]> = [
  [1.33, 0.021], [1.33, 0.0314], [1.5, 0.0419], [2.0, 0.066], [2.5, 0.0844], [3.0, 0.0996], [4.0, 0.0996],
];

/**
 * Whether the quotes are complete enough to model premiums.
 * @param q Quotes, possibly blank.
 * @returns True when the full price, limit and income are all filled in.
 */
export function quotesReady(q: HealthQuotes | undefined): q is HealthQuotes {
  return q != null && q.magi > 0 && q.limitMagi > 0 && q.fullPremiumMonthly > 0 && q.fullPremiumMonthly >= q.premiumMonthly;
}

/**
 * Dollars a household owes toward the benchmark plan at an income.
 * @param magi Marketplace MAGI.
 * @param limitMagi Income at 400% of the poverty level, same year.
 * @returns Yearly dollars.
 */
function expectedContribution(magi: number, limitMagi: number): number {
  const ratio = (4 * magi) / limitMagi;
  const t = SHARE_OF_INCOME;
  if (ratio <= t[0][0]) return t[0][1] * Math.max(0, magi);
  for (let i = 1; i < t.length; i++) {
    const [r1, s1] = t[i];
    const [r0, s0] = t[i - 1];
    if (ratio <= r1 && r1 > r0) return (s0 + ((ratio - r0) / (r1 - r0)) * (s1 - s0)) * magi;
  }
  return t[t.length - 1][1] * magi;
}

/**
 * Yearly premium paid at an income, after any subsidy.
 * @param q The user's quotes.
 * @param magi Marketplace MAGI for the year.
 * @param ix Growth since the quotes were taken.
 * @returns Yearly premium in that year's dollars.
 */
export function annualPremium(q: HealthQuotes, magi: number, ix: PremiumIndex = { price: 1, limit: 1, people: 1 }): number {
  const full = q.fullPremiumMonthly * 12;
  const limit = q.limitMagi * ix.limit;
  const scale = ix.price * ix.people;
  if (magi > limit) return full * scale;
  // Today's subsidy plus what the household owed itself gives the benchmark premium.
  const subsidyToday = full - q.premiumMonthly * 12;
  const benchmark = q.magi <= q.limitMagi ? subsidyToday + expectedContribution(q.magi, q.limitMagi) : full;
  const subsidy = Math.max(0, benchmark * scale - expectedContribution(magi, limit));
  return Math.max(0, full * scale - subsidy);
}
