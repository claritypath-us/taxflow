// Health insurance premiums before Medicare. Two sources, never a guess:
//  - published marketplace prices for the user's county and plan (HealthLookup), or
//  - numbers the user typed from their own marketplace account (HealthQuotes).
// Either way the subsidy follows the law: a benchmark premium minus a set share of
// income, and nothing at all above the income limit.

import type { ScenarioInputs } from '../types/scenario';
import { expectedContribution, SUBSIDY_YEARS, type SubsidyYear } from './subsidyRules';

/** Facts typed from the user's marketplace account, household totals. */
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

/** One coverage year of published prices, monthly for one person aged 21. */
export interface HealthPrice {
  year: number;
  plan: number;
  /** Benchmark premium that sets the subsidy; 0 = the household cannot get one. */
  benchmark: number;
  /** Income limit for this household's size. */
  limit: number;
  shares: SubsidyYear['shares'];
}

/** Published prices for the user's county and plan. */
export interface HealthLookup {
  /** Oldest first; other years are projected from the nearest one. */
  prices: HealthPrice[];
  /** Price relative to age 21, by age 0-64. */
  ageCurve: number[];
  /** Share of the plan's premium a subsidy may pay for. */
  planEhb: number;
  /** Income the user stated, or 0 to use the plan's own figure. */
  magi: number;
  inSpending: boolean;
}

/** What health coverage costs in one simulated year. */
export interface Coverage {
  /** Highest income with a subsidy, in that year's dollars. */
  limit: number;
  /** Yearly premium after the subsidy at an income. */
  premium: (magi: number) => number;
  /** Share of the people covered at the start who are still covered (0-1). */
  people: number;
}

/** Age at which marketplace coverage ends. */
export const MEDICARE_AGE = 65;

/**
 * Whether typed quotes are complete enough to model premiums.
 * @param q Quotes, possibly blank.
 * @returns True when the full price, limit and income are all filled in.
 */
export function quotesReady(q: HealthQuotes | undefined): q is HealthQuotes {
  return q != null && q.magi > 0 && q.limitMagi > 0 && q.fullPremiumMonthly > 0 && q.fullPremiumMonthly >= q.premiumMonthly;
}

/** Whether a scenario includes premiums before Medicare. */
export function hasHealthCosts(s: ScenarioInputs): boolean {
  return s.healthLookup != null || quotesReady(s.healthQuotes);
}

/** Income limit for the subsidy in the latest priced year, or null when premiums are not modeled. */
export function currentIncomeLimit(s: ScenarioInputs): number | null {
  if (s.healthLookup) return s.healthLookup.prices[s.healthLookup.prices.length - 1].limit;
  return quotesReady(s.healthQuotes) ? s.healthQuotes.limitMagi : null;
}

/**
 * Yearly premium from typed quotes, after any subsidy.
 * @param q The user's quotes.
 * @param magi Marketplace MAGI for the year.
 * @param ix Growth in prices and in the limit since the quotes, and the share of people still covered.
 * @returns Yearly premium in that year's dollars.
 */
export function annualPremium(q: HealthQuotes, magi: number, ix = { price: 1, limit: 1, people: 1 }): number {
  const { shares } = SUBSIDY_YEARS[0];
  const full = q.fullPremiumMonthly * 12;
  const limit = q.limitMagi * ix.limit;
  const scale = ix.price * ix.people;
  if (magi > limit) return full * scale;
  // Today's subsidy plus what the household owed itself gives the benchmark premium.
  const subsidyToday = full - q.premiumMonthly * 12;
  const benchmark = q.magi <= q.limitMagi ? subsidyToday + expectedContribution(q.magi, q.limitMagi, shares) : full;
  const subsidy = Math.max(0, benchmark * scale - expectedContribution(magi, limit, shares));
  return Math.max(0, full * scale - subsidy);
}

/**
 * Yearly premium from published prices, after any subsidy.
 * @param l Prices for the user's county and plan.
 * @param price Prices for the nearest published year.
 * @param ages Ages of the people covered this year.
 * @param magi Marketplace MAGI for the year.
 * @param ix Growth in prices and in the limit since that published year.
 * @returns Yearly premium in that year's dollars.
 */
export function lookupPremium(l: HealthLookup, price: HealthPrice, ages: number[], magi: number, ix = { price: 1, limit: 1 }): number {
  const scale = 12 * ix.price * ages.reduce((t, a) => t + l.ageCurve[Math.min(a, l.ageCurve.length - 1)], 0);
  const full = price.plan * scale;
  const limit = price.limit * ix.limit;
  // Below the poverty level the subsidy generally stops too. That is a warning on screen, not
  // a price here: people plan income to stay above it, and full price would distort the plan.
  if (magi > limit) return full;
  const subsidy = Math.max(0, price.benchmark * scale - expectedContribution(magi, limit, price.shares));
  return full - Math.min(subsidy, full * l.planEhb);
}

/**
 * Coverage for one simulated year from whichever source the scenario has.
 * @param s Scenario.
 * @param year Calendar year.
 * @param startYear Calendar year of the scenario's current ages.
 * @param rate Blended inflation, which indexes the income limit.
 * @param alive Which partners are alive.
 * @returns Coverage, or null when nobody is on a marketplace plan.
 */
export function coverageIn(
  s: ScenarioInputs, year: number, startYear: number, rate: number, alive = { me: true, spouse: true },
): Coverage | null {
  if (!hasHealthCosts(s)) return null;
  const n = year - startYear;
  const waiting = (age: number): boolean => age < MEDICARE_AGE;
  const start = [s.currentAge, s.spouseAge].filter(a => a > 0 && waiting(a)).length;
  const ages: number[] = [];
  if (alive.me && waiting(s.currentAge + n)) ages.push(s.currentAge + n);
  if (alive.spouse && s.spouseAge > 0 && waiting(s.spouseAge + n)) ages.push(s.spouseAge + n);
  if (!start || !ages.length) return null;
  const people = ages.length / start;
  const care = 1 + s.inflation.healthcare.rate;

  const l = s.healthLookup;
  if (l) {
    const nearest = l.prices.reduce((a, b) => (Math.abs(b.year - year) < Math.abs(a.year - year) ? b : a));
    const ix = { price: Math.pow(care, year - nearest.year), limit: Math.pow(1 + rate, year - nearest.year) };
    return { limit: nearest.limit * ix.limit, people, premium: magi => lookupPremium(l, nearest, ages, magi, ix) };
  }
  const q = s.healthQuotes as HealthQuotes;
  const ix = { price: Math.pow(care, n), limit: Math.pow(1 + rate, n), people };
  return { limit: q.limitMagi * ix.limit, people, premium: magi => annualPremium(q, magi, ix) };
}
