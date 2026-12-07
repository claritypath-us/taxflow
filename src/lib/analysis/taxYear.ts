import { interpret, generateSuggestions, type Suggestion } from '../tax-core/interpreter';
import type { TaxResult, TaxRules, ScenarioInputs as TaxLevers } from '../tax-core/types/taxRules';
import { acaNetPremium, type AcaResult } from '../sim/aca';
import { irmaaNoSurchargeCeiling } from '../sim/irmaa';
import { primaryAge, profileToTaxLevers, spouseAge } from '../profile/adapters';
import type { TaxProfile } from '../profile/types';

/** One-year analysis: federal/state result plus marketplace health-premium effects. */
export interface YearAnalysis {
  levers: TaxLevers;
  result: TaxResult;
  /** Present when the household buys marketplace coverage this year. */
  aca: (AcaResult & { benchmark: number; headroom: number }) | null;
  /** Income tax + net marketplace premium: what the year really costs. */
  allInCost: number;
}

/**
 * Analyze one tax year for a profile.
 * @param p Profile.
 * @param rules Rules for the profile's tax year.
 * @param overrides Lever overrides for what-if runs.
 * @returns Tax result and health-premium interplay.
 */
export function analyzeYear(p: TaxProfile, rules: TaxRules, overrides: TaxLevers = {}): YearAnalysis {
  let levers = profileToTaxLevers(p, overrides);
  let result = interpret(rules, levers);
  const age = primaryAge(p);
  const wantsAca = p.health.coverage === 'marketplace' && p.health.annualPremium > 0 && age < p.health.coveredUntilAge;
  let aca: YearAnalysis['aca'] = null;
  if (wantsAca) {
    const size = (spouseAge(p) > 0 ? 2 : 1) + p.household.dependents;
    const calc = acaNetPremium(p.health.annualPremium, result.magi, size, p.taxYear, 0.025, p.health.enhancedSubsidies);
    // Premiums are deductible medical expense, so re-run with the net premium included.
    levers = { ...levers, medical_expenses: Number(levers['medical_expenses'] ?? 0) + calc.netPremium };
    result = interpret(rules, levers);
    const again = acaNetPremium(p.health.annualPremium, result.magi, size, p.taxYear, 0.025, p.health.enhancedSubsidies);
    aca = { ...again, benchmark: p.health.annualPremium, headroom: again.cliffMagi > 0 ? again.cliffMagi - result.magi : Infinity };
  }
  return { levers, result, aca, allInCost: result.totalTax + (aca?.netPremium ?? 0) };
}

/** Extra dollars to try in a what-if (all optional, default 0). */
export interface WhatIf {
  pretax401k?: number;
  hsa?: number;
  ira?: number;
  charity?: number;
  /** Extra long-term gains realized (negative = harvested losses). */
  longTermGains?: number;
  /** Extra Roth conversion. */
  conversion?: number;
}

/** Result of a what-if versus the profile as entered. */
export interface WhatIfResult {
  base: YearAnalysis;
  next: YearAnalysis;
  deltaTax: number;
  deltaPremium: number;
  deltaTotal: number;
  deltaMagi: number;
}

/**
 * Compare the profile against the same year with extra moves applied.
 * @param p Profile.
 * @param rules Tax rules.
 * @param w Moves to try.
 * @returns Both analyses and the deltas.
 */
export function whatIf(p: TaxProfile, rules: TaxRules, w: WhatIf): WhatIfResult {
  const base = analyzeYear(p, rules);
  const bl = base.levers;
  const n = (k: string): number => Number(bl[k] ?? 0);
  const next = analyzeYear(p, rules, {
    pretax_401k: n('pretax_401k') + (w.pretax401k ?? 0),
    hsa_contribution: n('hsa_contribution') + (w.hsa ?? 0),
    ira_contribution: n('ira_contribution') + (w.ira ?? 0),
    charitable_contributions: n('charitable_contributions') + (w.charity ?? 0),
    capital_gains: n('capital_gains') + (w.longTermGains ?? 0),
    retirement_income: n('retirement_income') + (w.conversion ?? 0),
    // Contributions funded from wages reduce wages; from savings they don't — keep wages untouched.
  });
  const dPrem = (next.aca?.netPremium ?? 0) - (base.aca?.netPremium ?? 0);
  return {
    base, next,
    deltaTax: next.result.totalTax - base.result.totalTax,
    deltaPremium: dPrem,
    deltaTotal: next.allInCost - base.allInCost,
    deltaMagi: next.result.magi - base.result.magi,
  };
}

/** One line of the MAGI build-up table. */
export interface MagiLine {
  label: string;
  amount: number;
  /** 'sub' lines are components; 'total' lines are running totals. */
  kind: 'add' | 'sub' | 'total';
}

/**
 * Itemize how AGI and ACA/IRMAA MAGI are reached, so a user can reconcile
 * the app against their own worksheet bucket by bucket.
 * @param a Year analysis.
 * @returns Ordered lines ending in MAGI.
 */
export function magiBreakdown(a: YearAnalysis): MagiLine[] {
  const l = a.levers;
  const n = (k: string): number => Number(l[k] ?? 0);
  const r = a.result;
  const capApplied = r.netCapitalGain >= 0 ? r.netCapitalGain : -r.capitalLossDeduction;
  const lines: MagiLine[] = [
    { label: 'Wages, bonus & RSUs', amount: n('wages_income') + n('bonus'), kind: 'add' },
    { label: 'Self-employment / business', amount: n('business_income'), kind: 'add' },
    { label: 'Taxable interest & ordinary dividends', amount: n('investment_income'), kind: 'add' },
    { label: 'Qualified dividends', amount: n('qualified_dividends'), kind: 'add' },
    { label: r.netCapitalGain < 0 ? 'Net capital loss applied (limit $3,000)' : 'Net capital gain', amount: capApplied, kind: 'add' },
    { label: 'Rental / passive', amount: n('rental_income'), kind: 'add' },
    { label: 'Pension, IRA/401k distributions & Roth conversions', amount: n('retirement_income'), kind: 'add' },
    { label: 'Taxable Social Security', amount: r.taxableSocialSecurity, kind: 'add' },
    { label: 'Above-the-line adjustments (401k, HSA, IRA, SE health, ½ SE tax)', amount: -(r.deductionBreakdown.above_the_line ?? 0), kind: 'sub' },
    { label: 'Adjusted gross income (AGI)', amount: r.agi, kind: 'total' },
    { label: 'Tax-exempt interest', amount: n('tax_exempt_interest'), kind: 'add' },
    { label: 'Untaxed Social Security', amount: r.untaxedSocialSecurity, kind: 'add' },
    { label: 'MAGI (ACA & Medicare IRMAA)', amount: r.magi, kind: 'total' },
  ];
  return lines;
}

/** One state's tax on the same income. */
export interface StateRow {
  code: string;
  note: string;
  tax: number;
  savingVsCurrent: number;
}

/**
 * Tax the same year's income in every modeled state (plus 'none').
 * @param p Profile.
 * @param rules Tax rules.
 * @returns Rows sorted from lowest to highest state tax.
 */
export function compareStates(p: TaxProfile, rules: TaxRules): StateRow[] {
  const current = analyzeYear(p, rules).result.stateTax + analyzeYear(p, rules).result.subJurisdictionTax;
  return Object.keys(rules.states)
    .map(code => {
      const r = interpret(rules, { ...profileToTaxLevers(p), state: code, sub_jurisdiction: 'none' });
      const tax = r.stateTax;
      return { code, note: rules.states[code].note ?? '', tax, savingVsCurrent: current - tax };
    })
    .sort((a, b) => a.tax - b.tax);
}

/** A recommendation shown on the Tax Returns tab. */
export interface Insight {
  id: string;
  title: string;
  body: string;
  /** Estimated annual dollar benefit (0 = informational). */
  value: number;
  tone: 'good' | 'warn' | 'info';
}

const money = (n: number): string => `$${Math.round(n).toLocaleString()}`;

/** 2026 HSA limits (IRS Rev. Proc. 2025-19): self-only / family, +$1,000 at 55. */
const HSA_LIMIT = { single: 4400, family: 8750, catchUp: 1000 };
/** 2026 federal estate-tax basic exclusion per person (OBBBA). */
const ESTATE_EXEMPTION = 15_000_000;

/**
 * Build the ranked list of optimization insights for one year.
 * @param p Profile.
 * @param rules Tax rules.
 * @returns Insights, highest value first.
 */
export function buildInsights(p: TaxProfile, rules: TaxRules): Insight[] {
  const out: Insight[] = [];
  const a = analyzeYear(p, rules);
  const r = a.result;
  const age = primaryAge(p);
  const fs = p.household.filingStatus;
  const mr = r.marginalRate;

  // Generic suggestions from the engine (IRA headroom, itemizing, NIIT, CG tiers).
  for (const s of generateSuggestions(rules, a.levers, r) as Suggestion[]) {
    out.push({ id: `eng-${s.action}`, title: s.action, body: s.text, value: s.saving, tone: s.saving > 0 ? 'good' : 'info' });
  }

  // ACA cliff / subsidy
  if (a.aca) {
    if (!p.health.enhancedSubsidies && a.aca.cliffMagi > 0) {
      if (a.aca.headroom >= 0) {
        out.push({
          id: 'aca-headroom', tone: 'info', value: 0,
          title: `ACA subsidy cliff: ${money(a.aca.headroom)} of MAGI room`,
          body: `Your MAGI of ${money(r.magi)} is under the ${money(a.aca.cliffMagi)} cliff (400% of poverty). Staying under keeps a ${money(a.aca.subsidy)} premium credit. Roth conversions and gain harvesting should stay inside this room until you reach 65.`,
        });
      } else {
        const recover = Math.max(0, a.aca.benchmark - 0.0996 * a.aca.cliffMagi);
        out.push({
          id: 'aca-over', tone: 'warn', value: recover,
          title: `Over the ACA cliff by ${money(-a.aca.headroom)}`,
          body: `MAGI of ${money(r.magi)} exceeds ${money(a.aca.cliffMagi)}, so the entire ${money(a.aca.benchmark)} premium credit is lost. Cutting MAGI by ${money(-a.aca.headroom)} (HSA, pre-tax 401(k), loss harvesting, deferring gains, muni funds) could win back roughly ${money(recover)}.`,
        });
      }
    } else if (a.aca.subsidy > 0) {
      out.push({ id: 'aca-sub', tone: 'info', value: 0, title: `Premium credit: ${money(a.aca.subsidy)}`, body: 'Credit is MAGI-based; each extra dollar of MAGI reduces it gradually under the enhanced rules.' });
    }
  }

  // 0% long-term gain space
  const cg = [...(rules.federal.capital_gains[fs] ?? [])].sort((x, y) => x.floor - y.floor);
  const zero = cg.find(b => b.rate === 0);
  if (zero?.ceiling != null) {
    const ordinaryTaxable = Math.max(0, r.taxableIncome - r.capitalGainsBracketBreakdown.reduce((s, b) => s + b.income, 0));
    const space = zero.ceiling - ordinaryTaxable - r.capitalGainsBracketBreakdown.filter(b => b.rate === 0).reduce((s, b) => s + b.income, 0);
    if (space > 1000 && p.accounts.taxable > p.accounts.taxableBasis) {
      const gainFraction = 1 - p.accounts.taxableBasis / Math.max(1, p.accounts.taxable);
      out.push({
        id: 'harvest-0', tone: 'good', value: Math.round(Math.min(space, 60000) * 0.15),
        title: `${money(space)} of 0% capital-gain room`,
        body: `You can realize about ${money(space)} of long-term gains at a 0% federal rate (≈ ${money(space / Math.max(0.01, gainFraction))} of sales at your ${(gainFraction * 100).toFixed(0)}% embedded gain). Resetting basis now removes future tax. Check the ACA cliff before doing this.`,
      });
    }
  }

  // Roth conversion room to the top of the current bracket
  const brackets = [...(rules.federal.brackets[fs] ?? [])].sort((x, y) => x.floor - y.floor);
  const ord = r.federalBracketBreakdown.reduce((s, b) => s + b.income, 0);
  const top = brackets.find(b => b.ceiling != null && ord < b.ceiling && ord >= b.floor);
  if (top?.ceiling != null && p.accounts.taxDeferred > 0) {
    const room = top.ceiling - ord;
    if (room > 2000) {
      out.push({
        id: 'roth-room', tone: 'info', value: 0,
        title: `${money(room)} of room left in the ${(top.rate * 100).toFixed(0)}% bracket`,
        body: `Converting up to ${money(room)} from pre-tax to Roth this year costs ${(top.rate * 100).toFixed(0)}%. Open the Roth tab to see the multi-year best fill, including IRMAA and ACA effects.`,
      });
    }
  }

  // IRMAA lookback
  if (age >= 63) {
    const ceil = irmaaNoSurchargeCeiling(fs, p.taxYear + 2, 0.025);
    if (ceil != null) {
      out.push({
        id: 'irmaa', tone: r.magi > ceil ? 'warn' : 'info', value: 0,
        title: r.magi > ceil ? 'This year\'s MAGI triggers Medicare IRMAA in two years' : 'Under the IRMAA threshold',
        body: `Medicare surcharges for ${p.taxYear + 2} look at this year's MAGI. First tier starts near ${money(ceil)} (indexed); yours is ${money(r.magi)}.`,
      });
    }
  }

  // Qualified charitable distributions
  if (age >= 70.5 && p.deductions.charity > 0 && p.accounts.taxDeferred > 0) {
    const qcd = Math.min(p.deductions.charity, 111000);
    out.push({
      id: 'qcd', tone: 'good', value: Math.round(qcd * mr),
      title: 'Give via Qualified Charitable Distributions',
      body: `From 70½ a QCD sends IRA money to charity tax-free and counts toward RMDs, lowering AGI (and IRMAA) even if you take the standard deduction. About ${money(qcd)} of your giving could go this way.`,
    });
  }

  // Donor-advised fund bunching
  if (p.deductions.charity > 0 && r.deductionType === 'standard' && p.accounts.taxable > 0) {
    out.push({
      id: 'daf', tone: 'good', value: Math.round(p.deductions.charity * 0.5 * mr),
      title: 'Bunch gifts through a donor-advised fund',
      body: `Giving ${money(p.deductions.charity)} a year keeps you on the standard deduction. Funding 2–3 years of gifts at once with appreciated shares (no gains tax) can push you over and avoids realizing gains on those shares.`,
    });
  }

  // HSA
  const hsaLimit = (fs === 'married_filing_jointly' ? HSA_LIMIT.family : HSA_LIMIT.single) + (age >= 55 ? HSA_LIMIT.catchUp : 0);
  const hsaRoom = hsaLimit - p.accounts.hsaContribution;
  if (hsaRoom > 0 && age < 65 && p.health.coverage !== 'medicare') {
    out.push({
      id: 'hsa', tone: 'good', value: Math.round(hsaRoom * mr),
      title: `HSA room: ${money(hsaRoom)}`,
      body: `If your plan is HSA-eligible, contributions cut AGI (helping the ACA credit) and grow tax-free. 2026 limit ${money(hsaLimit)}.`,
    });
  }

  // Estate / basis step-up
  const net = p.accounts.taxDeferred + p.accounts.roth + p.accounts.taxable + p.accounts.cash + p.accounts.hsaBalance + p.plan.otherNetWorth;
  const exemption = ESTATE_EXEMPTION * (fs === 'married_filing_jointly' ? 2 : 1);
  if (p.accounts.taxable > p.accounts.taxableBasis) {
    out.push({
      id: 'stepup', tone: 'info', value: 0,
      title: 'Unrealized gains may never be taxed',
      body: `${money(p.accounts.taxable - p.accounts.taxableBasis)} of gains in taxable accounts get a basis step-up at death. Spend high-basis lots first and consider giving appreciated shares to charity. Pre-tax IRAs get no step-up, which is the case for Roth conversions.`,
    });
  }
  if (net > exemption * 0.6) {
    out.push({
      id: 'estate', tone: net > exemption ? 'warn' : 'info', value: 0,
      title: net > exemption ? 'Estate-tax exposure' : 'Approaching the estate-tax exemption',
      body: `Estimated net worth ${money(net)} vs. a ${money(exemption)} federal exemption (2026). Roth conversions pay income tax now, which also shrinks the taxable estate.`,
    });
  }

  return out.sort((x, y) => y.value - x.value);
}

/** Convenience for the UI: all-in marginal cost of the next $10k of ordinary income. */
export function trueMarginalRate(p: TaxProfile, rules: TaxRules): number {
  const w = whatIf(p, rules, { conversion: 10000 });
  return w.deltaTotal / 10000;
}
