// ACA marketplace premium tax credit (PTC) estimator for pre-Medicare years.
//
// Why it matters: a retiree under 65 buying private insurance sees the subsidy
// depend on MAGI, so a Roth conversion or large gain can cost far more than
// its income tax. Without the enhanced credits (expired after 2025 unless
// Congress extends them) there is a hard cliff at 400% of the federal poverty
// level (FPL). Planning-grade: figures are a 2026 estimate indexed forward.

/** 2025 HHS poverty guideline (48 states) used for 2026 coverage. */
const FPL_BASE_YEAR = 2026;
const FPL_FIRST_PERSON = 15650;
const FPL_EACH_ADDITIONAL = 5500;

/** [fplRatio, applicableShareOfIncome] breakpoints; linear in between. */
const STANDARD_TABLE: Array<[number, number]> = [
  [1.0, 0.021], [1.33, 0.0314], [1.5, 0.0419], [2.0, 0.066],
  [2.5, 0.0844], [3.0, 0.0996], [4.0, 0.0996],
];
const ENHANCED_TABLE: Array<[number, number]> = [
  [1.0, 0], [1.5, 0], [2.0, 0.02], [2.5, 0.04], [3.0, 0.06], [4.0, 0.085],
];

export interface AcaResult {
  /** Premium actually paid after the credit. */
  netPremium: number;
  /** Premium tax credit received. */
  subsidy: number;
  /** MAGI at which the credit disappears (0 when no cliff applies). */
  cliffMagi: number;
  /** True when the household still receives a credit. */
  eligible: boolean;
}

/**
 * Federal poverty level for a household in a given year, indexed by inflation.
 * @param householdSize Persons in the tax household.
 * @param year Calendar year.
 * @param inflation Annual indexing rate.
 * @returns FPL in dollars.
 */
export function fplFor(householdSize: number, year: number, inflation: number): number {
  const base = FPL_FIRST_PERSON + FPL_EACH_ADDITIONAL * Math.max(0, householdSize - 1);
  return base * Math.pow(1 + inflation, Math.max(0, year - FPL_BASE_YEAR));
}

function share(table: Array<[number, number]>, ratio: number): number {
  if (ratio <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [r1, s1] = table[i];
    const [r0, s0] = table[i - 1];
    if (ratio <= r1) return s0 + ((ratio - r0) / (r1 - r0)) * (s1 - s0);
  }
  return table[table.length - 1][1];
}

/**
 * Net marketplace premium after the premium tax credit.
 * @param benchmarkPremium Annual benchmark (second-lowest silver) premium.
 * @param magi Household MAGI for the coverage year.
 * @param householdSize Persons in the household.
 * @param year Coverage year.
 * @param inflation Index rate for FPL.
 * @param enhanced Assume enhanced credits (no 400% cliff).
 * @returns Net premium, subsidy and cliff location.
 */
export function acaNetPremium(
  benchmarkPremium: number,
  magi: number,
  householdSize: number,
  year: number,
  inflation: number,
  enhanced: boolean,
): AcaResult {
  const fpl = fplFor(householdSize, year, inflation);
  const ratio = magi / fpl;
  const cliffMagi = enhanced ? 0 : fpl * 4;
  if (!enhanced && ratio > 4) {
    return { netPremium: benchmarkPremium, subsidy: 0, cliffMagi, eligible: false };
  }
  const pct = share(enhanced ? ENHANCED_TABLE : STANDARD_TABLE, ratio);
  const expected = pct * magi;
  const subsidy = Math.max(0, benchmarkPremium - expected);
  return { netPremium: benchmarkPremium - subsidy, subsidy, cliffMagi, eligible: subsidy > 0 };
}
