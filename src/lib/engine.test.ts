import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { interpret } from './tax-core/interpreter';
import { simulatePath } from './sim/simulatePath';
import { compare } from './sim/compare';
import { rmdStartAge, calcRMD } from './sim/rmd';
import { irmaaSurcharge } from './sim/irmaa';
import { projectRules } from './sim/projectRules';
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

describe('RMD', () => {
  it('starts RMDs at 75 for 1960+ births', () => {
    expect(rmdStartAge(1966)).toBe(75);
    expect(rmdStartAge(1955)).toBe(73);
    expect(calcRMD(1_000_000, 74, rmdStartAge(1966))).toBe(0);
    expect(calcRMD(1_000_000, 75, rmdStartAge(1966))).toBeGreaterThan(0);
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

  it('simulates the full horizon', () => {
    const path = simulatePath(profileToScenario(p), rules, { startYear: 2026 });
    expect(path.years.length).toBe(95 - 60 + 1);
    expect(path.years.every(y => Number.isFinite(y.totalTax))).toBe(true);
    expect(path.years.find(y => y.age === 74)!.rmd).toBe(0);
    expect(path.years.find(y => y.age === 75)!.rmd).toBeGreaterThan(0);
  });

  it('compares strategy against no conversion', () => {
    const c = compare(profileToScenario(p), rules, { startYear: 2026 });
    expect(c.withStrategy.totalConverted).toBeGreaterThan(0);
    expect(c.withoutStrategy.totalConverted).toBe(0);
  });
});

describe('MAGI buckets (worksheet reconciliation)', () => {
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

  it('IRMAA MAGI adds tax-exempt interest but not untaxed Social Security', () => {
    const r = interpret(rules, { ...base, investment_income: 10000, tax_exempt_interest: 5000, social_security_benefits: 20000 });
    expect(r.magi).toBeCloseTo(r.agi + 5000, 6);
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

describe('2025–2026 law (OBBBA) and fixes from the Dec 2026 audit', () => {
  const r2025 = load(2025);

  it('uses the OBBBA 2025 standard deduction', () => {
    expect(r2025.federal.standard_deduction.single).toBe(15750);
    expect(r2025.federal.standard_deduction.married_filing_jointly).toBe(31500);
  });

  it('adds the $6,000 senior deduction per person and phases it out at 6%', () => {
    const lo = interpret(rules, { filing_status: 'married_filing_jointly', age: 67, spouse_age: 66, retirement_income: 60000, state: 'none' });
    expect(lo.standardDeduction).toBe(32200 + 2 * 1650 + 2 * 6000);
    // MAGI 200,000 → 50,000 over → $3,000 less of the $12,000; the age add-on is untouched.
    const hi = interpret(rules, { filing_status: 'married_filing_jointly', age: 67, spouse_age: 66, retirement_income: 200000, state: 'none' });
    expect(hi.standardDeduction).toBeCloseTo(32200 + 2 * 1650 + 12000 - 3000, 6);
    const gone = interpret(rules, { filing_status: 'married_filing_jointly', age: 67, spouse_age: 66, retirement_income: 500000, state: 'none' });
    expect(gone.standardDeduction).toBe(32200 + 2 * 1650);
  });

  it('drops the $6,000 senior deduction after 2028', () => {
    const later = projectRules(rules, 2029, 0, 'freeze-current');
    const r = interpret(later, { filing_status: 'single', age: 70, retirement_income: 50000, state: 'none' });
    expect(r.standardDeduction).toBe(16100 + 2050);
  });

  it('phases the SALT cap down to $10,000 above $505,000 and reverts after 2029', () => {
    const l = { filing_status: 'married_filing_jointly', age: 50, state_local_tax: 60000, state: 'none' };
    expect(interpret(rules, { ...l, wages_income: 300000 }).deductionBreakdown.salt_cap_applied).toBe(40400);
    // 100,000 over → cap 40,400 − 30,000 = 10,400
    expect(interpret(rules, { ...l, wages_income: 605000 }).deductionBreakdown.salt_cap_applied).toBeCloseTo(10400, 6);
    expect(interpret(rules, { ...l, wages_income: 900000 }).deductionBreakdown.salt_cap_applied).toBe(10000);
    const r2030 = projectRules(rules, 2030, 0, 'freeze-current');
    expect(interpret(r2030, { ...l, wages_income: 300000 }).deductionBreakdown.salt_cap_applied).toBe(10000);
  });

  it('phases the child tax credit out once for the household, not per child', () => {
    const r = interpret(rules, { filing_status: 'married_filing_jointly', age: 45, wages_income: 430000, num_children: 2, state: 'none' });
    // AGI 430,000: 30 × $50 = $1,500 off 2 × $2,200
    expect(r.credits.child_tax_credit).toBe(4400 - 1500);
  });

  it('counts self-employment tax, capped at the Social Security wage base', () => {
    const r = interpret(rules, { filing_status: 'single', age: 45, business_income: 100000, state: 'none' });
    expect(r.seTax).toBeCloseTo(100000 * 0.9235 * 0.153, 6);
    expect(r.totalTax).toBeCloseTo(r.federalTax + r.seTax, 6);
    const big = interpret(rules, { filing_status: 'single', age: 45, wages_income: 184500, business_income: 100000, state: 'none' });
    expect(big.seTax).toBeCloseTo(100000 * 0.9235 * 0.029, 6);
  });

  it('subtracts above-the-line adjustments from Social Security provisional income', () => {
    const l = { filing_status: 'single', age: 64, wages_income: 40000, social_security_benefits: 20000, state: 'none' };
    expect(interpret(rules, { ...l, pretax_401k: 20000 }).taxableSocialSecurity)
      .toBeLessThan(interpret(rules, l).taxableSocialSecurity);
  });

  it('uses the separate-filer IRMAA tiers', () => {
    expect(irmaaSurcharge(150000, 'married_filing_separately', 2025, 0, 70, null).tier).toBe(4);
    expect(irmaaSurcharge(100000, 'married_filing_separately', 2025, 0, 70, null).tier).toBe(0);
    expect(irmaaSurcharge(400000, 'married_filing_separately', 2025, 0, 70, null).tier).toBe(5);
  });

  it('fill-bracket conversions fill ordinary income to the bracket top despite dividends', () => {
    const p = profileFromTemplate('retired-hnw');
    const s = profileToScenario(p);
    s.strategy = { mode: 'fill-bracket', targetMarginalRate: 0.22, startAge: s.currentAge, endAge: s.currentAge, annualCap: 0, avoidIRMAA: false };
    s.includeIRMAA = false;
    const y = simulatePath(s, rules, { startYear: 2026 }).years[0];
    expect(y.conversion).toBeGreaterThan(0);
    const r = interpret(rules, {
      filing_status: s.filingStatus, age: y.age, spouse_age: y.spouseAge ?? 0, state: s.currentState,
      wages_income: y.wages, retirement_income: y.pension + y.rmd + y.conversion + y.withdrawal.taxDeferred,
      taxable_social_security: y.ssTaxable, investment_income: y.open.taxable * (s.taxableInterestYield ?? 0),
      qualified_dividends: y.open.taxable * (s.taxableDividendYield ?? 0), rental_income: 0, capital_gains: y.realizedGains,
      state_local_tax: (s.propertyTaxAnnual ?? 0) + 0.04 * y.wages, mortgage_interest: 0, charitable_contributions: s.charityAnnual ?? 0,
      medical_expenses: s.outOfPocketMedical ?? 0,
    });
    expect(r.marginalRate).toBeLessThanOrEqual(0.22);
    expect(y.agi).toBeCloseTo(r.agi, -1);
  });

  it('nets heir tax on pre-tax money out of the Roth comparison', () => {
    const p = profileFromTemplate('retired-hnw');
    const c = compare(profileToScenario(p), rules, { startYear: 2026 });
    for (const path of [c.withStrategy, c.withoutStrategy]) {
      const gross = path.endingTotalBalanceReal;
      const share = path.endingTaxDeferred / path.endingTotalBalance;
      expect(path.endingNetOfHeirTaxReal).toBeCloseTo(gross * (1 - 0.22 * share), 0);
    }
    // Converting shrinks the pre-tax balance, so it gains more once heirs' tax is counted.
    expect(c.delta.endingNetOfHeirTaxReal).toBeGreaterThan(c.delta.endingTotalBalanceReal);
  });
});
