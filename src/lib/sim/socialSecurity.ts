import type { FilingStatus } from '../tax-core/types/taxRules';

// Provisional-income thresholds for the taxable-SS calculation.
// These are NOT inflation-adjusted in current law (frozen since 1993).
const TIER1 = { single: 25000, married_filing_jointly: 32000, head_of_household: 25000, married_filing_separately: 0 };
const TIER2 = { single: 34000, married_filing_jointly: 44000, head_of_household: 34000, married_filing_separately: 0 };

// Returns the taxable portion of gross SS benefits given AGI-excluding-SS and other income.
export function taxableSSPortion(
  ssGross: number,
  agiExcludingSS: number,
  taxExemptInterest: number,
  filingStatus: FilingStatus,
): number {
  if (ssGross <= 0) return 0;
  const provisional = agiExcludingSS + taxExemptInterest + 0.5 * ssGross;
  const t1 = TIER1[filingStatus];
  const t2 = TIER2[filingStatus];
  if (provisional <= t1) return 0;
  if (provisional <= t2) {
    return Math.min(0.5 * ssGross, 0.5 * (provisional - t1));
  }
  // Above tier 2: lesser of 85% of SS, or 85% of (provisional - t2) + lesser of (50% SS, 50% of (t2-t1))
  const tier1Portion = Math.min(0.5 * ssGross, 0.5 * (t2 - t1));
  return Math.min(0.85 * ssGross, 0.85 * (provisional - t2) + tier1Portion);
}

/** Annual earnings-test exempt amount below full retirement age, 2026 (SSA). */
export const EARNINGS_TEST_LIMIT_2026 = 24480;

/**
 * Full retirement age in (fractional) years for a birth year.
 * @param birthYear Calendar birth year.
 * @returns 65 to 67.
 */
export function fraFor(birthYear: number): number {
  if (birthYear <= 1937) return 65;
  if (birthYear <= 1942) return 65 + (birthYear - 1937) / 6;
  if (birthYear <= 1954) return 66;
  if (birthYear <= 1959) return 66 + (birthYear - 1954) / 6;
  return 67;
}

/**
 * Monthly benefit after the early-claim reduction or delayed-retirement credit.
 * Reduction is 5/9% a month for the first 36 months early and 5/12% beyond;
 * credit is 2/3% a month after full retirement age, up to 70.
 * @param monthlyAtFRA Benefit at full retirement age.
 * @param claimAge Claim age; below 62 pays nothing.
 * @param fra Full retirement age.
 * @returns Monthly benefit.
 */
export function ssAtClaimAge(monthlyAtFRA: number, claimAge: number, fra = 67): number {
  if (claimAge < 62) return 0;
  const age = Math.min(claimAge, 70);
  const months = (age - fra) * 12;
  if (months >= 0) return monthlyAtFRA * (1 + months * (2 / 3 / 100));
  const early = -months;
  const reduction = Math.min(early, 36) * (5 / 9 / 100) + Math.max(0, early - 36) * (5 / 12 / 100);
  return monthlyAtFRA * Math.max(0, 1 - reduction);
}

/**
 * Full retirement age in words.
 * @param fra Fractional years.
 * @returns e.g. "67" or "66 and 6 months".
 */
export function fraLabel(fra: number): string {
  const months = Math.round(fra * 12);
  return months % 12 ? `${Math.floor(months / 12)} and ${months % 12} months` : `${months / 12}`;
}

/** One person's Social Security record and claim choice. */
export interface ClaimRecord {
  /** Own benefit at full retirement age (monthly, today's dollars). */
  pia: number;
  claimAge: number;
  fra: number;
}

/**
 * Monthly spousal top-up on a partner's record: half the partner's
 * full-retirement-age benefit, less the person's own full-retirement-age
 * benefit. Delayed credits do not count against it (SSA compares against the
 * primary insurance amount), and waiting past full retirement age adds nothing. Starting early reduces it by 25/36% a month for 36 months and
 * 5/12% beyond.
 * @param own The person receiving the top-up.
 * @param partnerPia Partner's benefit at full retirement age.
 * @param startAge Receiver's age when the top-up starts: the later of their own claim and the partner's.
 * @returns Monthly top-up in today's dollars, 0 if their own benefit is larger.
 */
export function spousalTopUp(own: ClaimRecord, partnerPia: number, startAge: number): number {
  if (startAge < 62) return 0;
  const excess = Math.max(0, 0.5 * partnerPia - own.pia);
  const early = Math.max(0, (own.fra - startAge) * 12);
  const reduction = Math.min(early, 36) * (25 / 36 / 100) + Math.max(0, early - 36) * (5 / 12 / 100);
  return excess * (1 - reduction);
}

/**
 * Age at which a person's spousal top-up can start: nothing is paid until both
 * partners have claimed.
 * @param ownClaim Receiver's claim age.
 * @param partnerClaim Partner's claim age.
 * @param ownAge Receiver's age today.
 * @param partnerAge Partner's age today.
 * @returns Receiver's age at the start.
 */
export function spousalStartAge(ownClaim: number, partnerClaim: number, ownAge: number, partnerAge: number): number {
  return Math.max(ownClaim, partnerClaim - partnerAge + ownAge);
}

/**
 * Monthly survivor benefit a spouse at full retirement age could receive from
 * this worker's record: the worker's own benefit, but at least 82.5% of the
 * full-retirement-age amount.
 * @param monthlyAtFRA Worker's benefit at full retirement age.
 * @param claimAge Worker's claim age.
 * @param fra Worker's full retirement age.
 * @returns Monthly survivor benefit in the same dollars as the input.
 */
export function survivorBenefit(monthlyAtFRA: number, claimAge: number, fra = 67): number {
  return Math.max(ssAtClaimAge(monthlyAtFRA, claimAge, fra), 0.825 * monthlyAtFRA);
}

/** Youngest age a survivor benefit can be paid (ignoring disability and child-in-care). */
export const SURVIVOR_MIN_AGE = 60;

/**
 * Monthly survivor benefit actually payable to a widow or widower. It starts
 * from the deceased's full-retirement-age amount (plus any delayed credits they
 * earned), is reduced up to 28.5% when the survivor takes it before their own
 * survivor full retirement age, and, if the deceased claimed early, is limited
 * to their reduced benefit but not below 82.5% of the full amount.
 * @param deceased Record of the person who died; `claimAge` is their planned claim.
 * @param ageAtDeath Their age in the year they died.
 * @param survivorAge Survivor's age when the benefit starts.
 * @param survivorFra Survivor's full retirement age for survivor benefits.
 * @returns Monthly amount in today's dollars; 0 before age 60.
 */
export function survivorPayable(deceased: ClaimRecord, ageAtDeath: number, survivorAge: number, survivorFra = 67): number {
  if (survivorAge < SURVIVOR_MIN_AGE) return 0;
  const claimed = deceased.claimAge <= ageAtDeath;
  // Unclaimed at death: delayed credits accrue only up to the death.
  const actual = ssAtClaimAge(deceased.pia, claimed ? deceased.claimAge : Math.max(deceased.fra, Math.min(70, ageAtDeath)), deceased.fra);
  const full = Math.max(deceased.pia, actual);
  const earlyShare = Math.max(0, survivorFra - survivorAge) / (survivorFra - SURVIVOR_MIN_AGE);
  const aged = full * (1 - 0.285 * earlyShare);
  return actual < deceased.pia ? Math.min(aged, Math.max(actual, 0.825 * deceased.pia)) : aged;
}

/**
 * Gross annual benefit for one simulated year.
 * @param monthlyAtFRA Benefit at full retirement age in today's dollars.
 * @param claimAge Claim age.
 * @param age Age this year.
 * @param yearsSinceBase Years from today, for the cost-of-living adjustment.
 * @param ssCOLA Annual cost-of-living adjustment.
 * @param fra Full retirement age.
 * @returns Annual benefit in that year's dollars.
 */
export function annualSSForYear(
  monthlyAtFRA: number,
  claimAge: number,
  age: number,
  yearsSinceBase: number,
  ssCOLA: number,
  fra = 67,
): number {
  if (age < claimAge) return 0;
  // Simplification: the cost-of-living adjustment compounds from today.
  return ssAtClaimAge(monthlyAtFRA, claimAge, fra) * 12 * Math.pow(1 + ssCOLA, yearsSinceBase);
}
