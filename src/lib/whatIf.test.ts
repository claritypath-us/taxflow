import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { blankProfile, normalizeProfile, PLAN_YEAR, type TaxProfile } from './profile/types';
import { profileToScenario } from './profile/adapters';
import { annualPremium, type HealthQuotes } from './sim/healthPremium';
import { simulatePath } from './sim/simulatePath';
import { evaluate, leversFromPlan, leversToStrategy, medicareSwitchAge, runBaseline, search, subsidyRoom } from './sim/whatIf';

const rules = yaml.load(fs.readFileSync('public/tax-configs/tax-2026.yml', 'utf8')) as TaxRules;
const quotes: HealthQuotes = { magi: 42000, premiumMonthly: 500, limitMagi: 84600, fullPremiumMonthly: 2700, inSpending: true };

/** Couple aged 60 on a marketplace plan (illustrative). */
function couple(): TaxProfile {
  const p = blankProfile('t');
  p.household = { ...p.household, birthYear: PLAN_YEAR - 60, spouseBirthYear: PLAN_YEAR - 60, filingStatus: 'married_filing_jointly', state: 'GA', retirementState: 'GA', retired: true, retireAge: 59 };
  p.benefits = { ...p.benefits, ssMonthlyAtFRA: 3000, spouseSSMonthlyAtFRA: 1500 };
  p.accounts = { ...p.accounts, taxDeferred: 1200000, roth: 100000, taxable: 700000, taxableBasis: 500000 };
  p.plan = { ...p.plan, annualSpending: 80000 };
  p.health = { ...p.health, coverage: 'marketplace', source: 'typed', quotes };
  p.plans.rothStrategy = { mode: 'none' };
  return p;
}

describe('health premium from the user\'s quotes', () => {
  it('returns the quotes themselves and jumps to full price above the limit', () => {
    expect(annualPremium(quotes, 42000)).toBeCloseTo(6000, 6);
    expect(annualPremium(quotes, 84601)).toBe(32400);
    // Just under the limit: 9.96% of 84,600 less the share owed at 42,000, on top of $500 a month.
    const under = annualPremium(quotes, 84600);
    expect(under / 12).toBeGreaterThan(900);
    expect(under / 12).toBeLessThan(1050);
  });

  it('never falls as income rises', () => {
    let prev = 0;
    for (let m = 20000; m < 100000; m += 500) {
      const p = annualPremium(quotes, m);
      expect(p).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = p;
    }
  });
});

describe('premiums in the plan', () => {
  const s = profileToScenario(couple());

  it('anchors the first year to the stated income and premium, and stops at 65', () => {
    const y = simulatePath(s, rules, { startYear: 2026 }).years;
    expect(Math.abs(y[0].marketplaceMagi - 42000)).toBeLessThan(500);
    expect(Math.abs(y[0].healthPremium - 6000)).toBeLessThan(150);
    expect(y.find(v => v.age === 64)!.healthPremium).toBeGreaterThan(0);
    expect(y.find(v => v.age === 65)!.healthPremium).toBe(0);
  });

  it('charges full price once a conversion crosses the limit, and keepSubsidy prevents it', () => {
    const strategy = { mode: 'fixed-annual', amount: 70000, startAge: 60, endAge: 64 } as const;
    const over = simulatePath({ ...s, strategy }, rules, { startYear: 2026 }).years[0];
    expect(over.marketplaceMagi).toBeGreaterThan(84600);
    expect(over.healthPremium).toBeCloseTo(32400, 0);
    const kept = simulatePath({ ...s, strategy: { ...strategy, keepSubsidy: true } }, rules, { startYear: 2026 }).years;
    for (const y of kept.filter(v => v.age < 65)) {
      expect(y.marketplaceMagi).toBeLessThanOrEqual(y.subsidyLimit);
      expect(y.marketplaceMagi).toBeGreaterThan(y.subsidyLimit * 0.95);
      expect(y.spendingShortfall).toBeLessThan(10);
    }
  });

  it('takes the extra cost from the taxable account before touching pre-tax money', () => {
    const strategy = { mode: 'fixed-annual', amount: 70000, startAge: 60, endAge: 60 } as const;
    const y = simulatePath({ ...s, strategy }, rules, { startYear: 2026 }).years[0];
    expect(y.withdrawal.taxable).toBeGreaterThan(100000);
    expect(y.withdrawal.taxDeferred).toBe(0);
    expect(y.spendingShortfall).toBe(0);
  });

  it('pays for the premium out of savings', () => {
    const strategy = { mode: 'fixed-annual', amount: 70000, startAge: 60, endAge: 60 } as const;
    const priced = simulatePath({ ...s, strategy }, rules, { startYear: 2026 }).years[0].close;
    const free = simulatePath({ ...s, strategy, healthQuotes: undefined, baselineMagi: undefined }, rules, { startYear: 2026 }).years[0].close;
    expect(free.taxable - priced.taxable).toBeGreaterThan(20000);
  });

  it('is off without quotes, and older profiles load with blank quotes', () => {
    const p = couple();
    p.health = { coverage: 'marketplace' } as never;
    const old = normalizeProfile(p);
    expect(old.health.quotes.fullPremiumMonthly).toBe(0);
    const path = simulatePath(profileToScenario(old), rules, { startYear: 2026 });
    expect(path.lifetimeHealth).toBe(0);
    expect(path.years[0].subsidyLimit).toBe(0);
  });
});

describe('what-if', () => {
  const s = profileToScenario(couple());
  const saved = simulatePath(s, rules, { startYear: 2026 });
  const levers = leversFromPlan(s, saved, 75);

  it('has no gain, cost or payback when nothing is converted', () => {
    const o = evaluate(s, levers, runBaseline(s, levers, rules, 2026), rules, 2026);
    expect(o.gain).toBe(0);
    expect(o.paybackAge).toBeNull();
  });

  it('splits amounts at Medicare and uses the younger spouse', () => {
    expect(medicareSwitchAge({ ...s, spouseAge: 58 })).toBe(67);
    const st = leversToStrategy({ ...levers, before: 10000, after: 50000, startAge: 60, endAge: 70 }, 65);
    const y = simulatePath({ ...s, strategy: st }, rules, { startYear: 2026 }).years;
    expect(y[4].conversion).toBe(10000);
    expect(y[5].conversion).toBe(50000);
  });

  it('round-trips the sliders through the saved strategy', () => {
    const l = { ...levers, before: 10000, after: 50000, startAge: 60, endAge: 70, keepSubsidy: true };
    const s2 = { ...s, strategy: leversToStrategy(l, 65) };
    const back = leversFromPlan(s2, simulatePath(s2, rules, { startYear: 2026 }), 75);
    expect(back).toMatchObject({ before: 10000, after: 50000, startAge: 60, endAge: 70, keepSubsidy: true });
  });

  it('finds the exact conversion that reaches the subsidy limit', () => {
    const room = subsidyRoom(s, levers, rules, 2026);
    const none = runBaseline(s, levers, rules, 2026);
    const premium = (before: number): number => evaluate(s, { ...levers, before, startAge: 60, endAge: 64 }, none, rules, 2026).path.years[0].healthPremium;
    expect(premium(room - 100)).toBeLessThan(13000);
    expect(premium(room + 200)).toBeCloseTo(32400, 0);
  });

  it('explains the gain: causes add up, with nothing left over when all money grows alike', () => {
    const l = { ...levers, before: 180000, after: 0, startAge: 60, endAge: 62, liveUntil: 84 };
    for (const lv of [l, { ...l, spouseUntil: 75 }, { ...l, endAge: 70, after: 40000 }]) {
      const o = evaluate(s, lv, runBaseline(s, lv, rules, 2026), rules, 2026);
      expect(o.parts.reduce((t, p) => t + p.effect, 0)).toBeCloseTo(o.gain, -3);
      expect(o.parts.find(p => p.id === 'other')).toBeUndefined();
      expect(o.parts.find(p => p.id === 'health')!.paid).toBeCloseTo(-o.extraHealth, 2);
    }
  });

  it('files as single after the spouse dies, which makes converting worth more', () => {
    const l = { ...levers, before: 180000, after: 0, startAge: 60, endAge: 62, liveUntil: 84 };
    const gain = (spouseUntil: number): number => {
      const lv = { ...l, spouseUntil };
      return evaluate(s, lv, runBaseline(s, lv, rules, 2026), rules, 2026).gain;
    };
    expect(gain(75)).toBeGreaterThan(gain(0));
    expect(gain(84)).toBe(gain(0));
    const y = runBaseline(s, { ...l, spouseUntil: 75 }, rules, 2026).years;
    expect(y[16].spendingNeeded / y[16].inflationFactor).toBeCloseTo(0.75 * y[15].spendingNeeded / y[15].inflationFactor, 0);
  });

  it('search: best point tops the curve, options match a direct run, under-limit keeps the subsidy', () => {
    const r = search(s, levers, rules, 2026, 'before');
    const top = Math.max(...r.curve.map(p => p.gain));
    expect(r.best.gain).toBeGreaterThanOrEqual(top - Math.max(250, top * 0.005));
    expect(r.options.map(o => o.id)).toEqual(['wait', 'under', 'over']);
    const none = runBaseline(s, levers, rules, 2026);
    for (const o of r.options) expect(evaluate(s, o.levers, none, rules, 2026).gain).toBeCloseTo(o.gain, 2);
    const over = r.options.find(o => o.id === 'over')!;
    const under = r.options.find(o => o.id === 'under')!;
    expect(over.extraHealth).toBeGreaterThan(under.extraHealth);
  });
});
