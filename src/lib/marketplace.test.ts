import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { blankProfile, normalizeProfile, type TaxProfile } from './profile/types';
import { profileToScenario } from './profile/adapters';
import { coverageIn, lookupPremium } from './sim/healthPremium';
import { benchmarkPlan, localPlans, needsZip, rateYears, resolveLookup, type RateFile } from './sim/marketplaceRates';
import { simulatePath } from './sim/simulatePath';
import { incomeLimit, subsidyRulesFor } from './sim/subsidyRules';

const file = JSON.parse(fs.readFileSync('public/aca/ga.json', 'utf8')) as RateFile;
const rules = yaml.load(fs.readFileSync('public/tax-configs/tax-2026.yml', 'utf8')) as TaxRules;
const FULTON = '13121';
const fulton = { county: FULTON, zip: '30305', planId: '' };
const couple = { people: 2, eligible: true };

/** Georgia couple aged 60 (illustrative). */
function profile(): TaxProfile {
  const p = blankProfile('t');
  p.household = { ...p.household, birthYear: 1966, spouseBirthYear: 1966, filingStatus: 'married_filing_jointly', state: 'GA', retirementState: 'GA', retired: true, retireAge: 59 };
  p.accounts = { ...p.accounts, taxDeferred: 1200000, roth: 100000, taxable: 700000, taxableBasis: 500000 };
  p.plan = { ...p.plan, annualSpending: 80000 };
  p.health = { ...p.health, coverage: 'marketplace', choice: fulton, quotes: { ...p.health.quotes, magi: 42000 } };
  p.plans.rothStrategy = { mode: 'none' };
  return p;
}

describe('published Georgia prices', () => {
  it('has every county, and at least two silver plans in each, both years', () => {
    expect(file.counties.length).toBe(159);
    expect(rateYears(file)).toEqual([2026, 2027]);
    for (const y of rateYears(file)) {
      for (const c of file.counties) {
        const partial = Object.values(file.years[y].areas).map(a => a[c.code]).find(Array.isArray) as string[] | undefined;
        const plans = localPlans(file, y, { county: c.code, zip: partial?.[0] ?? '', planId: '' });
        expect(plans.filter(p => p.metal === 'Silver').length, `${c.name} ${y}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('uses the federal age curve', () => {
    expect(file.ageCurve[21]).toBe(1);
    expect(file.ageCurve[40]).toBeCloseTo(1.278, 3);
    expect(file.ageCurve[60]).toBeCloseTo(2.714, 3);
    expect(file.ageCurve[64]).toBeCloseTo(3, 3);
  });

  it('limits plans to the ZIP codes they serve', () => {
    expect(needsZip(file, FULTON)).toBe(true);
    const a = localPlans(file, 2027, fulton).map(p => p.id);
    const b = localPlans(file, 2027, { ...fulton, zip: '30349' }).map(p => p.id);
    expect(a).not.toEqual(b);
    expect(resolveLookup(file, { ...fulton, zip: '' }, couple, { magi: 0, inSpending: true })).toBeUndefined();
  });

  it('reprices a real plan to the published cent for age 60', () => {
    // Georgia Access 2027 rate file, plan 89942 "KP GA Signature Silver HMO $5000 $40", area 3, age 60: $1,611.17.
    const p = localPlans(file, 2027, fulton).find(x => Math.abs(x.price * file.ageCurve[60] - 1611.17) < 0.5);
    expect(p?.name).toContain('KP GA Signature Silver HMO $5000');
  });

  it('sets the subsidy from the second-cheapest silver plan', () => {
    const plans = localPlans(file, 2027, fulton);
    const silver = plans.filter(p => p.metal === 'Silver').map(p => p.price * p.ehb).sort((x, y) => x - y);
    const b = benchmarkPlan(plans)!;
    expect(b.price * b.ehb).toBe(silver[1]);
  });
});

describe('subsidy rules', () => {
  it('matches the published income limits', () => {
    expect(incomeLimit(subsidyRulesFor(2026), 1)).toBe(62600);
    expect(incomeLimit(subsidyRulesFor(2026), 2)).toBe(84600);
    expect(incomeLimit(subsidyRulesFor(2027), 3)).toBe(109280);
    expect(incomeLimit(subsidyRulesFor(2027), 4)).toBe(132000);
  });

  it('charges exactly the legal share of income for the benchmark plan', () => {
    const l = resolveLookup(file, fulton, couple, { magi: 0, inSpending: true })!;
    const p27 = l.prices.find(p => p.year === 2027)!;
    const b = benchmarkPlan(localPlans(file, 2027, fulton))!;
    const extras = b.price * (1 - b.ehb) * 12 * 2 * file.ageCurve[60]; // benefits a subsidy cannot pay for
    expect(lookupPremium(l, p27, [60, 60], 80000)).toBeCloseTo(80000 * 0.1022 + extras, 4);
    expect(lookupPremium(l, p27, [60, 60], p27.limit + 1)).toBeCloseTo(b.price * 24 * file.ageCurve[60], 4);
  });

  it('gives no subsidy to separate filers', () => {
    const l = resolveLookup(file, fulton, { people: 2, eligible: false }, { magi: 0, inSpending: true })!;
    const p = l.prices[1];
    expect(lookupPremium(l, p, [60], 50000)).toBe(lookupPremium(l, p, [60], 500000));
  });
});

describe('lookup in the plan', () => {
  it('uses the stated income, real 2026 and 2027 prices, and age increases until 65', () => {
    const s = profileToScenario(profile(), file);
    const y = simulatePath(s, rules, { startYear: 2026 }).years;
    expect(Math.abs(y[0].marketplaceMagi - 42000)).toBeLessThan(500);
    expect(y[0].subsidyLimit).toBe(84600);
    expect(y[1].subsidyLimit).toBe(86560);
    expect(y[4].healthPremium).toBeGreaterThan(0);
    expect(y[5].healthPremium).toBe(0);
    const full = (year: number): number => coverageIn(s, year, 2026, 0.025)!.premium(1e6);
    expect(full(2028) / full(2027)).toBeGreaterThan(1.03 * 1.02); // inflation plus one year older
  });

  it('prices only the partner still under 65', () => {
    const p = profile();
    p.household.birthYear = 1962;
    const s = profileToScenario(p, file);
    expect(coverageIn(s, 2026, 2026, 0.025)!.people).toBe(1);
    expect(coverageIn(s, 2027, 2026, 0.025)!.people).toBe(0.5);
  });

  it('is used only for Georgia; typed numbers win when chosen', () => {
    const typed = profile();
    typed.health.source = 'typed';
    expect(profileToScenario(typed, file).healthLookup).toBeUndefined();
    const elsewhere = profile();
    elsewhere.household.state = 'FL';
    expect(profileToScenario(elsewhere, file).healthLookup).toBeUndefined();
    expect(profileToScenario(profile(), null).healthLookup).toBeUndefined();
  });

  it('keeps typed numbers for profiles saved before the lookup existed', () => {
    const old = profile();
    old.health = { coverage: 'marketplace', quotes: { magi: 42000, premiumMonthly: 500, limitMagi: 84600, fullPremiumMonthly: 2700, inSpending: true } } as never;
    expect(normalizeProfile(old).health.source).toBe('typed');
    old.health = { coverage: 'marketplace' } as never;
    expect(normalizeProfile(old).health.source).toBe('lookup');
  });
});
