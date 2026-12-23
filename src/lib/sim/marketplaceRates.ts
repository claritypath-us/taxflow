import type { HealthLookup, HealthPrice } from './healthPremium';
import { incomeLimit, subsidyRulesFor } from './subsidyRules';

/** One plan in the packed price file. */
export interface RatePlan {
  name: string;
  issuer: string;
  metal: string;
  /** Share of the premium that is for essential benefits (the part a subsidy can pay). */
  ehb: number;
  /** Key into `RateYear.areas`. */
  area: string;
  /** Pricing area -> monthly price at age 21. */
  rates: Record<string, number>;
}

/** One coverage year of prices. */
export interface RateYear {
  plans: Record<string, RatePlan>;
  /** Service area -> county code -> 1 (whole county) or ZIP codes covered; '*' = whole state. */
  areas: Record<string, Record<string, 1 | string[]>>;
}

/** Contents of public/aca/ga.json (built by scripts/build-ga-rates.mjs). */
export interface RateFile {
  state: string;
  source: string;
  counties: Array<{ code: string; name: string; area: number }>;
  ageCurve: number[];
  years: Record<string, RateYear>;
}

/** Where the household lives and which plan it has. */
export interface PlanChoice {
  /** Five-digit county code; '' = not chosen. */
  county: string;
  /** Needed only where insurers cover part of a county. */
  zip: string;
  /** Plan id; '' = the benchmark plan. */
  planId: string;
}

/** A plan sold at the household's address. */
export interface LocalPlan {
  id: string;
  name: string;
  issuer: string;
  metal: string;
  ehb: number;
  /** Monthly price at age 21. */
  price: number;
}

/** Published coverage years, oldest first. */
export function rateYears(file: RateFile): number[] {
  return Object.keys(file.years).map(Number).sort((a, b) => a - b);
}

/**
 * Whether some insurers cover only part of a county, so the ZIP code matters.
 * @param file Price file.
 * @param county County code.
 */
export function needsZip(file: RateFile, county: string): boolean {
  return Object.values(file.years).some(y => Object.values(y.areas).some(a => Array.isArray(a[county])));
}

/**
 * Plans sold at an address in a year, cheapest first.
 * @param file Price file.
 * @param year Coverage year.
 * @param c County and ZIP code. Plans limited to other ZIP codes are left out.
 */
export function localPlans(file: RateFile, year: number, c: PlanChoice): LocalPlan[] {
  const data = file.years[year];
  const area = file.counties.find(x => x.code === c.county)?.area;
  if (!data || area == null) return [];
  return Object.entries(data.plans)
    .filter(([, p]) => {
      const where = data.areas[p.area];
      const here = where['*'] ?? where[c.county];
      return p.rates[area] > 0 && (here === 1 || (Array.isArray(here) && here.includes(c.zip)));
    })
    .map(([id, p]) => ({ id, name: p.name, issuer: p.issuer, metal: p.metal, ehb: p.ehb, price: p.rates[area] }))
    .sort((a, b) => a.price - b.price);
}

/**
 * The plan that sets the subsidy: the second-cheapest silver plan, counting only
 * the essential-benefits part of each premium.
 * @param plans Plans sold at the address.
 */
export function benchmarkPlan(plans: LocalPlan[]): LocalPlan | null {
  const silver = plans.filter(p => p.metal === 'Silver').sort((a, b) => a.price * a.ehb - b.price * b.ehb);
  return silver[1] ?? silver[0] ?? null;
}

/**
 * Turn an address and plan into the numbers the simulator needs.
 * @param file Price file.
 * @param c County, ZIP code and plan.
 * @param household Persons on the tax return, and whether they may get a subsidy
 *   (married couples filing separately generally may not).
 * @param stated Income the user stated (0 = none) and whether spending includes the premium.
 * @returns Prices, or undefined until an address with plans is chosen.
 */
export function resolveLookup(
  file: RateFile, c: PlanChoice, household: { people: number; eligible: boolean }, stated: { magi: number; inSpending: boolean },
): HealthLookup | undefined {
  if (needsZip(file, c.county) && c.zip.length !== 5) return undefined;
  const local = rateYears(file).map(year => {
    const plans = localPlans(file, year, c);
    return { year, plans, benchmark: benchmarkPlan(plans) };
  }).filter(y => y.benchmark != null);
  if (!local.length) return undefined;

  // The newest year the plan is sold; other years without it follow the benchmark's price change.
  const home = [...local].reverse().find(y => y.plans.some(p => p.id === c.planId)) ?? local[local.length - 1];
  const chosen = home.plans.find(p => p.id === c.planId) ?? home.benchmark!;
  const prices: HealthPrice[] = local.map(y => {
    const rules = subsidyRulesFor(y.year);
    const same = y.plans.find(p => p.id === chosen.id);
    return {
      year: y.year,
      plan: same?.price ?? chosen.price * (y.benchmark!.price / home.benchmark!.price),
      benchmark: household.eligible ? y.benchmark!.price * y.benchmark!.ehb : 0,
      limit: incomeLimit(rules, household.people),
      shares: rules.shares,
    };
  });
  return { prices, ageCurve: file.ageCurve, planEhb: chosen.ehb, ...stated };
}
