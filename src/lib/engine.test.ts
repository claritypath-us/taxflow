import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { interpret } from './tax-core/interpreter';
import { simulatePath } from './sim/simulatePath';
import { compare } from './sim/compare';
import { rmdStartAge, calcRMD } from './sim/rmd';
import { acaNetPremium } from './sim/aca';
import { profileFromTemplate } from './profile/fixtures';
import { analyzeYear, magiBreakdown } from './analysis/taxYear';
import { profileToScenario, profileToTaxLevers } from './profile/adapters';

const load = (y: number): TaxRules =>
  yaml.load(fs.readFileSync(`public/tax-configs/tax-${y}.yml`, 'utf8')) as TaxRules;
const rules = load(2026);

describe('tax interpreter', () => {
  it('parses all rule years incl. state retirement exclusions', () => {
    for (const y of [2024, 2025, 2026]) {
      const r = load(y);
      expect(r.states.GA.retirement_exclusion?.tiers?.length).toBe(2);
      expect(r.states.IL.retirement_exclusion?.full).toBe(true);
    }
  });

  it('exempts Social Security and applies GA retirement exclusion', () => {
    const base = { filing_status: 'single', age: 66, state: 'GA' };
    const noEx = interpret(rules, { ...base, wages_income: 100000 });
    const ex = interpret(rules, { ...base, retirement_income: 100000 });
    expect(ex.stateTax).toBeLessThan(noEx.stateTax);
    const ss = interpret(rules, { ...base, social_security_benefits: 40000, retirement_income: 60000 });
    expect(ss.taxableSocialSecurity).toBeGreaterThan(0);
    expect(ss.stateTaxableIncome).toBeLessThan(ss.taxableIncome);
  });

  it('deducts medical expenses only above 7.5% of AGI', () => {
    const l = { filing_status: 'single', age: 40, wages_income: 100000, state: 'none' };
    expect(interpret(rules, { ...l, medical_expenses: 7000 }).deductionBreakdown.medical).toBe(0);
    expect(interpret(rules, { ...l, medical_expenses: 20000 }).deductionBreakdown.medical).toBe(12500);
  });

  it('lets excess deductions shelter capital gains', () => {
    const r = interpret(rules, { filing_status: 'single', age: 40, capital_gains: 50000, state: 'none' });
    expect(r.federalTax + r.capitalGainsTax).toBeLessThan(50000 * 0.15);
  });
});

describe('RMD and ACA', () => {
  it('starts RMDs at 75 for 1960+ births', () => {
    expect(rmdStartAge(1966)).toBe(75);
    expect(rmdStartAge(1955)).toBe(73);
    expect(calcRMD(1_000_000, 74, rmdStartAge(1966))).toBe(0);
    expect(calcRMD(1_000_000, 75, rmdStartAge(1966))).toBeGreaterThan(0);
  });

  it('shows the 400% FPL cliff without enhanced credits', () => {
    const under = acaNetPremium(12000, 60000, 1, 2026, 0.025, false);
    const over = acaNetPremium(12000, 70000, 1, 2026, 0.025, false);
    expect(under.subsidy).toBeGreaterThan(0);
    expect(over.subsidy).toBe(0);
    expect(acaNetPremium(12000, 70000, 1, 2026, 0.025, true).subsidy).toBeGreaterThan(0);
  });
});

describe('unified profile → engines', () => {
  const p = profileFromTemplate('retired-hnw');

  it('derives ages from birth year', () => {
    expect(profileToScenario(p).currentAge).toBe(60);
  });

  it('single-year tax is finite and positive', () => {
    const r = interpret(rules, profileToTaxLevers(p));
    expect(Number.isFinite(r.totalTax)).toBe(true);
    expect(r.totalTax).toBeGreaterThan(0);
  });

  it('simulates the full horizon with ACA premiums before 65 only', () => {
    const path = simulatePath(profileToScenario(p), rules, { startYear: 2026 });
    expect(path.years.length).toBe(95 - 60 + 1);
    expect(path.years.every(y => Number.isFinite(y.totalTax))).toBe(true);
    expect(path.years[0].acaNetPremium).toBeGreaterThan(0);
    expect(path.years.find(y => y.age === 66)!.acaNetPremium).toBe(0);
    expect(path.years.find(y => y.age === 74)!.rmd).toBe(0);
    expect(path.years.find(y => y.age === 75)!.rmd).toBeGreaterThan(0);
  });

  it('compares strategy against no conversion', () => {
    const c = compare(profileToScenario(p), rules, { startYear: 2026 });
    expect(c.withStrategy.totalConverted).toBeGreaterThan(0);
    expect(c.withoutStrategy.totalConverted).toBe(0);
  });
});

describe('MAGI buckets (ACA worksheet reconciliation)', () => {
  const base = { filing_status: 'married_filing_jointly', age: 59, state: 'none' };

  it('limits a net capital loss to $3,000 and carries the rest forward', () => {
    // interest 10,000 + dividends 20,000; ST losses 50,000 vs LT gains 30,000 → net −20,000
    const r = interpret(rules, {
      ...base, investment_income: 10000, qualified_dividends: 20000,
      short_term_losses: 50000, capital_gains: 30000,
    });
    expect(r.netCapitalGain).toBe(-20000);
    expect(r.capitalLossDeduction).toBe(3000);
    expect(r.capitalLossCarryforward).toBe(17000);
    expect(r.agi).toBe(27000);
    expect(r.magi).toBe(27000);
  });

  it('uses $1,500 for married filing separately', () => {
    const r = interpret(rules, { ...base, filing_status: 'married_filing_separately', short_term_losses: 10000 });
    expect(r.capitalLossDeduction).toBe(1500);
    expect(r.capitalLossCarryforward).toBe(8500);
  });

  it('adds tax-exempt interest and untaxed Social Security to MAGI', () => {
    const r = interpret(rules, { ...base, investment_income: 10000, tax_exempt_interest: 5000, social_security_benefits: 20000 });
    expect(r.magi).toBeCloseTo(r.agi + 5000 + r.untaxedSocialSecurity, 6);
    expect(r.untaxedSocialSecurity).toBeGreaterThan(0);
  });

  it('breakdown lines reconcile to MAGI', () => {
    const p = profileFromTemplate('retired-hnw');
    p.income = { ...p.income, shortTermLosses: 40000, longTermGains: 10000, socialSecurityReceived: 12000, taxExemptInterest: 4000 };
    const a = analyzeYear(p, rules);
    const lines = magiBreakdown(a);
    const agiLine = lines.find(l => l.label.startsWith('Adjusted'))!;
    const sumToAgi = lines.slice(0, lines.indexOf(agiLine)).reduce((s, l) => s + l.amount, 0);
    expect(sumToAgi).toBeCloseTo(agiLine.amount, 4);
    const magiLine = lines.at(-1)!;
    expect(lines.slice(lines.indexOf(agiLine) + 1, -1).reduce((s, l) => s + l.amount, agiLine.amount)).toBeCloseTo(magiLine.amount, 4);
  });
});
