/**
 * Social Security claim-age comparison. Every claim age runs through the same
 * year-by-year plan simulator, so savings draws, taxes, RMDs, and IRMAA
 * all respond to when benefits start.
 */
import type { TaxRules } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import type { YearState } from '../types/yearState';
import { simulatePath } from './simulatePath';
import { spousalStartAge, spousalTopUp, ssAtClaimAge, survivorBenefit } from './socialSecurity';
import { longevity, MAX_AGE, type Longevity, type LongevityOutlook, type Sex } from './longevity';

/** Calendar year benefits are reduced if the trust fund is not replenished. */
export const TRUST_FUND_YEAR = 2033;
/** Share of scheduled benefits cut then (2026 Trustees Report: 78% payable). */
export const TRUST_FUND_CUT = 0.22;

/** Assumptions local to the Social Security tab; none are written to the profile. */
export interface ClaimAssumptions {
  annualSpending: number;
  /** Added to every account's expected return, e.g. -0.02. */
  returnShift: number;
  trustFundCut: boolean;
  /** Income-tax rate heirs would pay on inherited pre-tax money. */
  heirTaxRate: number;
  /** Apply the saved Roth conversion strategy. */
  includeRoth: boolean;
  /** Couples: share of spending that continues after the first death. */
  survivorSpendingPct?: number;
}

/** Health inputs for life expectancy. */
export interface HouseholdHealth {
  sex: Sex;
  outlook: LongevityOutlook;
  spouseSex?: Sex;
  spouseOutlook?: LongevityOutlook;
}

/** One year of one claim age, in today's dollars. */
export interface ClaimYear {
  age: number;
  socialSecurity: number;
  otherIncome: number;
  rmd: number;
  savingsDraw: number;
  /** Total account balances at year end. */
  savings: number;
  /** What heirs would net if death came at the end of this year, less any unfunded spending so far. */
  wealth: number;
  cumulativeSS: number;
  cumulativeTax: number;
  cumulativeRMD: number;
  cumulativeIRMAA: number;
  shortfall: number;
}

/** Monthly amounts for a married couple in today's dollars. */
export interface CoupleBenefit {
  /** Spousal top-up paid to you on your spouse's record. */
  yourTopUp: number;
  spouseOwn: number;
  /** Spousal top-up paid to your spouse on your record. */
  spouseTopUp: number;
  household: number;
}

/**
 * Whether the scenario has a spouse whose benefits should be considered.
 * @param s Scenario.
 * @returns True when married and the spouse's age is known.
 */
export function isCouple(s: ScenarioInputs): boolean {
  return s.spouseAge > 0 && s.filingStatus.startsWith('married');
}

/**
 * Both partners' monthly benefits for a pair of claim ages.
 * @param s Scenario holding both records.
 * @param claimAge Primary claim age.
 * @returns Amounts, or null when unmarried.
 */
export function coupleBenefit(s: ScenarioInputs, claimAge: number): CoupleBenefit | null {
  if (!isCouple(s)) return null;
  const me = { pia: s.ssMonthlyAtFRA, claimAge, fra: s.ssFRA ?? 67 };
  const them = { pia: s.spouseSSMonthlyAtFRA, claimAge: s.spouseSSClaimAge, fra: s.spouseSSFRA ?? 67 };
  const yourTopUp = spousalTopUp(me, them.pia, spousalStartAge(claimAge, them.claimAge, s.currentAge, s.spouseAge));
  const spouseTopUp = spousalTopUp(them, me.pia, spousalStartAge(them.claimAge, claimAge, s.spouseAge, s.currentAge));
  const spouseOwn = ssAtClaimAge(them.pia, them.claimAge, them.fra);
  return { yourTopUp, spouseOwn, spouseTopUp, household: ssAtClaimAge(me.pia, claimAge, me.fra) + yourTopUp + spouseOwn + spouseTopUp };
}

/** Everything about claiming at one age. */
export interface ClaimOption {
  claimAge: number;
  /** Primary earner's monthly benefit in today's dollars, before any trust-fund cut. */
  monthly: number;
  survivorMonthly: number;
  /** Couple's monthly benefits in today's dollars once both have claimed; null when unmarried. */
  couple: CoupleBenefit | null;
  /** Year-by-year detail with both partners alive. */
  years: ClaimYear[];
  /**
   * Money left if you live to each age in `ClaimAnalysis.life.deaths`. For
   * couples it is measured at the second death and averaged over your spouse's
   * lifespan.
   */
  outcome: number[];
  /** `outcome` averaged over how long you are likely to live. */
  expectedWealth: number;
  /** First age with spending that could not be funded. */
  depletionAge: number | null;
}

/** Full comparison across claim ages. */
export interface ClaimAnalysis {
  options: ClaimOption[];
  life: Longevity;
  /** Spouse's survival distribution; null when unmarried. */
  spouseLife: Longevity | null;
  /** Claim age with the highest longevity-weighted wealth. */
  bestClaimAge: number;
  /** Winning claim age for each possible age at death. */
  bestByDeathAge: Array<{ age: number; claimAge: number }>;
}

/**
 * Claim ages still open to someone of `currentAge`.
 * @param currentAge Age today.
 * @returns Whole ages from 62 (or today) through 70; empty past 70.
 */
export function claimAges(currentAge: number): number[] {
  const out: number[] = [];
  for (let a = Math.max(62, currentAge); a <= 70; a++) out.push(a);
  return out;
}

/**
 * Scenario for one claim age.
 * @param base Scenario derived from the profile.
 * @param a Tab assumptions.
 * @param claimAge Primary claim age.
 * @param until Last simulated age.
 * @returns Scenario inputs for the simulator.
 */
export function claimScenario(base: ScenarioInputs, a: ClaimAssumptions, claimAge: number, until = MAX_AGE): ScenarioInputs {
  return {
    ...base,
    ssClaimAge: claimAge,
    annualSpending: a.annualSpending,
    returnTaxDeferred: base.returnTaxDeferred + a.returnShift,
    returnTaxFree: base.returnTaxFree + a.returnShift,
    returnTaxable: base.returnTaxable + a.returnShift,
    ssCutPct: a.trustFundCut ? TRUST_FUND_CUT : 0,
    ssCutYear: TRUST_FUND_YEAR,
    strategy: a.includeRoth ? base.strategy : { mode: 'none' },
    planUntilAge: Math.max(until, base.currentAge),
    survivorSpendingPct: a.survivorSpendingPct,
  };
}

/** Convert simulator years to today's-dollar running totals. */
function toClaimYears(years: YearState[], heirTaxRate: number): ClaimYear[] {
  let ss = 0, tax = 0, rmd = 0, irmaa = 0, short = 0;
  return years.map(y => {
    const real = (n: number): number => n / y.inflationFactor;
    ss += real(y.ssGross);
    tax += real(y.federalTax + y.stateTax);
    rmd += real(y.rmd);
    irmaa += real(y.irmaaPartB + y.irmaaPartD);
    short += real(y.spendingShortfall);
    const savings = real(y.close.taxDeferred + y.close.taxFree + y.close.taxable);
    return {
      age: y.age,
      socialSecurity: real(y.ssGross),
      otherIncome: real(y.wages + y.pension),
      rmd: real(y.rmd),
      savingsDraw: real(y.withdrawal.taxable + y.withdrawal.taxDeferred + y.withdrawal.taxFree),
      savings,
      wealth: savings - real(y.close.taxDeferred) * heirTaxRate - short,
      cumulativeSS: ss,
      cumulativeTax: tax,
      cumulativeRMD: rmd,
      cumulativeIRMAA: irmaa,
      shortfall: real(y.spendingShortfall),
    };
  });
}

/**
 * Simulate one claim age, weighting outcomes by who lives how long.
 *
 * Single: one path, read at each age at death. Couple: one path with both alive,
 * plus a branch for each partner dying first; the money left is read at the
 * second death. Lifespans are independent. A `step` above 1 samples only some
 * first-death years, which is faster but puts small steps in `outcome`.
 * @param scenario Scenario for this claim age, with no death set.
 * @param rules Tax rules.
 * @param a Tab assumptions.
 * @param life Your survival distribution.
 * @param spouseLife Spouse's, or null when unmarried.
 * @param startYear Calendar year of the current ages.
 * @param step Spacing of simulated first-death years.
 * @returns Detail years and the money left by your age at death.
 */
function runClaim(
  scenario: ScenarioInputs,
  rules: TaxRules,
  a: ClaimAssumptions,
  life: Longevity,
  spouseLife: Longevity | null,
  startYear: number,
  step: number,
): { years: ClaimYear[]; outcome: number[] } {
  const joint = simulatePath(scenario, rules, { startYear }).years;
  const convert = (y: YearState[]): ClaimYear[] => toClaimYears(y, a.heirTaxRate);
  const jointYears = convert(joint);
  if (!spouseLife) return { years: jointYears, outcome: life.deaths.map((_, i) => jointYears[i]?.wealth ?? 0) };

  /** Continue the joint path after `who` dies in year index `i`. */
  const branch = (who: 'you' | 'spouse', i: number): ClaimYear[] => {
    if (i >= joint.length - 1) return jointYears;
    const s = who === 'you'
      ? { ...scenario, deathAge: scenario.currentAge + i }
      : { ...scenario, spouseDeathAge: scenario.spouseAge + i };
    return convert(simulatePath(s, rules, { startYear, resumeFrom: joint.slice(0, i + 1) }).years);
  };
  const mine: ClaimYear[][] = [];
  const theirs: ClaimYear[][] = [];
  for (let from = 0; from < joint.length; from += step) {
    const mid = Math.min(joint.length - 1, from + Math.floor((step - 1) / 2));
    mine.push(branch('you', mid));
    theirs.push(branch('spouse', mid));
  }
  const outcome = life.deaths.map((_, i) => spouseLife.deaths.reduce((sum, d, k) => {
    const path = k === i ? jointYears : k < i ? theirs[Math.floor(k / step)] : mine[Math.floor(i / step)];
    return sum + d.p * (path[Math.max(i, k)]?.wealth ?? 0);
  }, 0));

  return { years: jointYears, outcome };
}

/**
 * Compare every open claim age with expected (not random) returns.
 * @param base Scenario derived from the profile.
 * @param rules Tax rules.
 * @param a Tab assumptions.
 * @param health Life tables and health for you and your spouse.
 * @param startYear Calendar year of the current age.
 * @param step Spacing of simulated first-death years for couples.
 * @returns The comparison, or null when no claim age is left to choose.
 */
export function analyzeClaims(
  base: ScenarioInputs,
  rules: TaxRules,
  a: ClaimAssumptions,
  health: HouseholdHealth,
  startYear: number,
  step = 1,
): ClaimAnalysis | null {
  const ages = claimAges(base.currentAge);
  if (ages.length === 0) return null;
  const life = longevity(base.currentAge, health.sex, health.outlook);
  const spouseLife = isCouple(base)
    ? longevity(base.spouseAge, health.spouseSex ?? 'unspecified', health.spouseOutlook ?? 'average')
    : null;
  // Long enough for whichever partner could live longest, on your age scale.
  const until = spouseLife ? base.currentAge + Math.max(life.deaths.length, spouseLife.deaths.length) - 1 : MAX_AGE;
  const options: ClaimOption[] = ages.map(claimAge => {
    const scenario = claimScenario(base, a, claimAge, until);
    const { years, outcome } = runClaim(scenario, rules, a, life, spouseLife, startYear, step);
    return {
      claimAge,
      monthly: ssAtClaimAge(base.ssMonthlyAtFRA, claimAge, base.ssFRA),
      survivorMonthly: survivorBenefit(base.ssMonthlyAtFRA, claimAge, base.ssFRA),
      couple: coupleBenefit(base, claimAge),
      years,
      outcome,
      expectedWealth: life.deaths.reduce((s, d, i) => s + d.p * outcome[i], 0),
      depletionAge: years.find(y => y.shortfall > 1)?.age ?? null,
    };
  });
  const best = options.reduce((m, o) => (o.expectedWealth > m.expectedWealth ? o : m));
  const bestByDeathAge = life.deaths.map((d, i) => ({
    age: d.age,
    claimAge: options.reduce((m, o) => (o.outcome[i] > m.outcome[i] ? o : m)).claimAge,
  }));
  return { options, life, spouseLife, bestClaimAge: best.claimAge, bestByDeathAge };
}

/** Outcome of one pair of claim ages. */
export interface ClaimPair {
  claimAge: number;
  spouseClaimAge: number;
  expectedWealth: number;
}

/**
 * Compare every combination of the two claim ages, weighted by both lifespans.
 * @param base Scenario derived from the profile.
 * @param rules Tax rules.
 * @param a Assumptions.
 * @param health Life tables and health for you and your spouse.
 * @param startYear Calendar year of the current ages.
 * @returns One entry per pair; for someone unmarried, one per claim age with
 *   `spouseClaimAge` 0. Empty when there is no claim age left.
 */
export function analyzePairs(
  base: ScenarioInputs,
  rules: TaxRules,
  a: ClaimAssumptions,
  health: HouseholdHealth,
  startYear: number,
): ClaimPair[] {
  const couple = isCouple(base);
  return (couple ? claimAges(base.spouseAge) : [0]).flatMap(spouseClaimAge => {
    const scenario = couple ? { ...base, spouseSSClaimAge: spouseClaimAge } : base;
    const result = analyzeClaims(scenario, rules, a, health, startYear);
    return (result?.options ?? []).map(o => ({ claimAge: o.claimAge, spouseClaimAge, expectedWealth: o.expectedWealth }));
  });
}

/** Savings at one age, for a claim choice and for waiting until 70. */
export interface UpsideRow {
  age: number;
  /** Savings if you claim at the chosen ages, today's dollars. */
  chosen: number;
  /** Savings if both wait until 70. */
  waiting: number;
}

/** What claiming earlier leaves invested. */
export interface Upside {
  rows: UpsideRow[];
  /** Social Security collected before you turn 70 under the chosen ages. */
  collectedBefore70: number;
  /** First age at which waiting has more in savings; null if it never does by 100. */
  caughtUpAge: number | null;
}

/** Ages at which the two savings balances are compared. */
const UPSIDE_AGES = [70, 75, 80, 85, 90, 95];

/**
 * Savings over time when benefits start at the chosen ages, against both
 * waiting until 70. Spending is the same, so whatever Social Security covers is
 * not withdrawn and keeps growing. Assumes both partners stay alive and earn the
 * expected returns. Unfunded spending counts against the balance.
 * @param base Scenario derived from the profile.
 * @param rules Tax rules.
 * @param a Assumptions.
 * @param claimAge Your claim age.
 * @param spouseClaimAge Spouse's claim age; ignored when unmarried.
 * @param startYear Calendar year of the current ages.
 * @returns Balances at milestone ages and the catch-up age.
 */
export function claimUpside(
  base: ScenarioInputs,
  rules: TaxRules,
  a: ClaimAssumptions,
  claimAge: number,
  spouseClaimAge: number,
  startYear: number,
): Upside {
  const run = (mine: number, theirs: number): ClaimYear[] => {
    const s = isCouple(base) ? { ...base, spouseSSClaimAge: theirs } : base;
    return toClaimYears(simulatePath(claimScenario(s, a, mine, 100), rules, { startYear }).years, a.heirTaxRate);
  };
  const net = (years: ClaimYear[]): number[] => {
    let short = 0;
    return years.map(y => y.savings - (short += y.shortfall));
  };
  const early = run(claimAge, spouseClaimAge);
  // A spouse who has already claimed keeps that claim age in the "wait" comparison.
  const spouseAlreadyClaimed = base.spouseSSClaimAge < base.spouseAge;
  const late = run(70, spouseAlreadyClaimed ? base.spouseSSClaimAge : 70);
  const chosen = net(early);
  const waiting = net(late);
  const behind = early.findIndex((y, i) => y.age >= 62 && waiting[i] - chosen[i] > 1);
  return {
    rows: UPSIDE_AGES.flatMap(age => {
      const i = early.findIndex(y => y.age === age);
      return i < 0 ? [] : [{ age, chosen: chosen[i], waiting: waiting[i] }];
    }),
    collectedBefore70: early.filter(y => y.age < 70).reduce((s, y) => s + y.socialSecurity, 0),
    caughtUpAge: behind < 0 ? null : early[behind].age,
  };
}
