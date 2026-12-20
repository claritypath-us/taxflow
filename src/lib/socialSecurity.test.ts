import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import yaml from 'js-yaml';
import type { TaxRules } from './tax-core/types/taxRules';
import { fraFor, spousalStartAge, spousalTopUp, ssAtClaimAge, survivorBenefit, survivorPayable } from './sim/socialSecurity';
import { longevity } from './sim/longevity';
import { analyzeClaims, analyzePairs, claimAges, claimAgesFor, coupleBenefit, stressClaims, type ClaimAssumptions } from './sim/claimAnalysis';
import { simulatePath } from './sim/simulatePath';
import { defaultMCConfig } from './sim/returns';
import { profileFromTemplate } from './profile/fixtures';
import { profileToScenario } from './profile/adapters';

const rules = yaml.load(fs.readFileSync('public/tax-configs/tax-2026.yml', 'utf8')) as TaxRules;

/** A single 62-year-old retiree living on savings. */
function retiree() {
  const p = profileFromTemplate('retired-hnw');
  p.household = { ...p.household, birthYear: 1964, retired: true, retireAge: 61 };
  p.benefits = { ...p.benefits, ssMonthlyAtFRA: 3000 };
  p.accounts = { ...p.accounts, taxDeferred: 700000, roth: 100000, taxable: 300000, taxableBasis: 200000, cash: 0 };
  p.health = { ...p.health, coverage: 'medicare' };
  p.plan = { ...p.plan, annualSpending: 70000 };
  return p;
}

const assumptions: ClaimAssumptions = {
  annualSpending: 70000, returnShift: 0, trustFundCut: false, heirTaxRate: 0.22, includeRoth: false,
};

describe('Social Security rules', () => {
  it('derives full retirement age from birth year', () => {
    expect(fraFor(1954)).toBe(66);
    expect(fraFor(1957)).toBeCloseTo(66.5);
    expect(fraFor(1964)).toBe(67);
  });

  it('reduces early claims and credits delayed ones', () => {
    expect(ssAtClaimAge(1000, 62)).toBeCloseTo(700);
    expect(ssAtClaimAge(1000, 70)).toBeCloseTo(1240);
    expect(ssAtClaimAge(1000, 70, 66)).toBeCloseTo(1320);
    expect(survivorBenefit(1000, 62)).toBeCloseTo(825);
  });

  it('withholds benefits for high earners before full retirement age', () => {
    const p = retiree();
    p.household = { ...p.household, retired: false, retireAge: 65 };
    p.income.wages = 200000;
    p.benefits.ssClaimAge = 62;
    const path = simulatePath(profileToScenario(p), rules, { startYear: 2026 });
    expect(path.years[0].ssGross).toBe(0);
    const after = path.years.find(y => y.age === 68);
    // Three years withheld are credited back, so the benefit matches claiming at 65.
    expect(after && after.ssGross / Math.pow(1.025, 6)).toBeCloseTo(36000 * (13 / 15), 0);
  });

  it('pays the delayed-retirement credit in the simulation', () => {
    const p = retiree();
    p.benefits.ssClaimAge = 70;
    const path = simulatePath(profileToScenario(p), rules, { startYear: 2026 });
    const at70 = path.years.find(y => y.age === 70);
    expect(at70 && at70.ssGross / Math.pow(1.025, 8)).toBeCloseTo(36000 * 1.24, 0);
  });
});

describe('life expectancy', () => {
  it('rises with the age already reached and sums to one', () => {
    const young = longevity(40, 'male', 'average');
    const old = longevity(80, 'male', 'average');
    expect(old.median).toBeGreaterThan(young.median);
    expect(young.deaths.reduce((s, d) => s + d.p, 0)).toBeCloseTo(1, 6);
    expect(longevity(62, 'female', 'average').median).toBeGreaterThan(longevity(62, 'male', 'average').median);
    expect(longevity(62, 'male', 'above').median).toBeGreaterThan(longevity(62, 'male', 'below').median);
  });
});

describe('claim-age comparison', () => {
  const base = profileToScenario(retiree());
  const result = analyzeClaims(base, rules, assumptions, { sex: 'unspecified', outlook: 'average' }, 2026)!;

  it('offers only ages still open', () => {
    expect(claimAges(55)).toEqual([62, 63, 64, 65, 66, 67, 68, 69, 70]);
    expect(claimAges(68)).toEqual([68, 69, 70]);
    expect(claimAges(71)).toEqual([]);
  });

  it('favors claiming early for short lives and later for long lives', () => {
    const at = (age: number) => result.bestByDeathAge.find(w => w.age === age)!.claimAge;
    expect(at(68)).toBe(62);
    expect(at(100)).toBeGreaterThan(67);
  });

  it('draws less from savings at first when claiming early', () => {
    const [early] = result.options;
    const late = result.options[result.options.length - 1];
    expect(early.years[0].savingsDraw).toBeLessThan(late.years[0].savingsDraw);
    expect(late.monthly).toBeGreaterThan(early.monthly);
  });

  it('lowers the outcome when benefits are cut', () => {
    const cut = analyzeClaims(base, rules, { ...assumptions, trustFundCut: true }, { sex: 'unspecified', outlook: 'average' }, 2026)!;
    expect(cut.options[0].expectedWealth).toBeLessThan(result.options[0].expectedWealth);
  });

  it('stress-tests every claim age on shared market paths', () => {
    const rows = stressClaims(base, rules, assumptions, { ...defaultMCConfig(), runs: 20 }, 90, 2026);
    expect(rows).toHaveLength(9);
    expect(rows.reduce((s, r) => s + r.winShare, 0)).toBeCloseTo(1);
  });
});

describe('spousal benefits', () => {
  const own = (pia: number, claimAge: number) => ({ pia, claimAge, fra: 67 });

  it('tops the lower earner up to half, reduced for an early start', () => {
    expect(spousalTopUp(own(0, 67), 3000, 67)).toBeCloseTo(1500);
    expect(spousalTopUp(own(0, 62), 3000, 62)).toBeCloseTo(975);
    expect(spousalTopUp(own(1000, 67), 3000, 67)).toBeCloseTo(500);
    expect(spousalTopUp(own(2000, 67), 3000, 67)).toBe(0);
  });

  it('adds nothing for waiting, and nets out delayed credits', () => {
    expect(spousalTopUp(own(0, 70), 3000, 70)).toBeCloseTo(1500);
    expect(spousalTopUp(own(1000, 70), 3000, 70)).toBeCloseTo(260);
  });

  it('waits until both partners have claimed', () => {
    // Spouse is 2 years younger, claims at 62; the worker claims at 70 (spouse is then 68).
    expect(spousalStartAge(62, 70, 58, 60)).toBe(68);
  });

  /** A couple where the spouse has no work record. */
  const married = () => {
    const p = retiree();
    p.household = { ...p.household, filingStatus: 'married_filing_jointly', spouseBirthYear: 1964 };
    p.benefits = { ...p.benefits, spouseSSMonthlyAtFRA: 0, spouseSSClaimAge: 62, ssClaimAge: 67 };
    return profileToScenario(p);
  };

  it('pays the top-up in the simulation from the worker\'s claim', () => {
    const path = simulatePath(married(), rules, { startYear: 2026 });
    const real = (age: number) => (path.years.find(y => y.age === age)?.ssGross ?? -1) / Math.pow(1.025, age - 62);
    expect(real(66)).toBe(0);
    expect(real(67)).toBeCloseTo((3000 + 1500) * 12, 0);
  });

  it('reports the household benefit and compares every pair of claim ages', () => {
    expect(coupleBenefit(married(), 67)?.household).toBeCloseTo(4500);
    const pairs = analyzePairs(married(), rules, assumptions, { sex: 'unspecified', outlook: 'average' }, 2026);
    // Your 62-70 against a no-record spouse's 62-67: nothing is gained past full retirement age.
    expect(pairs).toHaveLength(54);
  });

  it('ignores the spouse for single filers', () => {
    expect(coupleBenefit(profileToScenario(retiree()), 67)).toBeNull();
  });

  it('saves cash left after spending instead of dropping it', () => {
    const p = retiree();
    p.plan.annualSpending = 0;
    p.benefits.ssClaimAge = 62;
    p.plans.rothStrategy = { mode: 'none' };
    const [first] = simulatePath(profileToScenario(p), rules, { startYear: 2026 }).years;
    expect(first.close.taxable).toBeGreaterThan(first.open.taxable * 1.06 + 20000);
  });
});

describe('death of a spouse', () => {
  const worker = (claimAge: number) => ({ pia: 3000, claimAge, fra: 67 });

  it('passes the worker\'s benefit to the survivor', () => {
    expect(survivorPayable(worker(70), 80, 70)).toBeCloseTo(3720);
    expect(survivorPayable(worker(62), 80, 67)).toBeCloseTo(2475); // floor of 82.5%
    expect(survivorPayable(worker(67), 80, 60)).toBeCloseTo(3000 * 0.715);
    expect(survivorPayable(worker(70), 69, 67)).toBeCloseTo(3000 * 1.16); // died before claiming
    expect(survivorPayable(worker(70), 64, 67)).toBeCloseTo(3000);
    expect(survivorPayable(worker(67), 80, 59)).toBe(0);
  });

  /** Couple born 1964 and 1964, where the spouse has no work record. */
  const couple = () => {
    const p = retiree();
    p.household = { ...p.household, filingStatus: 'married_filing_jointly', spouseBirthYear: 1964 };
    p.benefits = { ...p.benefits, spouseSSMonthlyAtFRA: 900, spouseNoWorkRecord: true, ssClaimAge: 70, spouseSSClaimAge: 67 };
    p.plans.rothStrategy = { mode: 'none' };
    return profileToScenario(p);
  };

  it('ignores a leftover amount when the spouse has no record, and stops their slider at full retirement age', () => {
    expect(couple().spouseSSMonthlyAtFRA).toBe(0);
    expect(claimAgesFor(couple(), 'spouse').at(-1)).toBe(67);
    expect(claimAgesFor(couple(), 'you').at(-1)).toBe(70);
  });

  it('switches the household to the survivor the year after a death', () => {
    const both = simulatePath(couple(), rules, { startYear: 2026 }).years;
    const widowed = simulatePath({ ...couple(), deathAge: 75 }, rules, { startYear: 2026 }).years;
    const at = (years: typeof both, age: number) => years.find(y => y.age === age)!;
    const real = (years: typeof both, age: number) => at(years, age).ssGross / Math.pow(1.025, age - 62);
    expect(at(widowed, 75).ssGross).toBeCloseTo(at(both, 75).ssGross);
    expect(real(both, 76)).toBeCloseTo((3720 + 1500) * 12, 0);
    expect(real(widowed, 76)).toBeCloseTo(3720 * 12, 0);
    expect(at(widowed, 76).spendingNeeded).toBeCloseTo(at(both, 76).spendingNeeded * 0.75);
  });

  it('resumes a path exactly where it left off', () => {
    const s = { ...couple(), deathAge: 75 };
    const whole = simulatePath(s, rules, { startYear: 2026 }).years;
    const resumed = simulatePath(s, rules, { startYear: 2026, resumeFrom: whole.slice(0, 14) }).years;
    expect(resumed).toEqual(whole);
  });

  it('makes delaying worth more the longer the spouse is likely to live', () => {
    const lead = (spouseOutlook: 'below' | 'above') => {
      const health = { sex: 'male', outlook: 'average', spouseSex: 'female', spouseOutlook } as const;
      const r = analyzeClaims(couple(), rules, assumptions, health, 2026)!;
      const value = (age: number) => r.options.find(o => o.claimAge === age)!.expectedWealth;
      return value(70) - value(62);
    };
    expect(lead('above')).toBeGreaterThan(lead('below'));
  });

  it('shows the chosen death in the detail years without changing the weighted result', () => {
    const health = { sex: 'unspecified', outlook: 'average' } as const;
    const run = (death: ClaimAssumptions['death']) => analyzeClaims(couple(), rules, { ...assumptions, death }, health, 2026)!.options[0];
    const together = run(null);
    const alone = run({ who: 'you', age: 75 });
    expect(alone.expectedWealth).toBeCloseTo(together.expectedWealth);
    expect(alone.years[20].socialSecurity).toBeLessThan(together.years[20].socialSecurity);
  });
});
