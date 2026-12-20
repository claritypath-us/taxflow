import { interpret, generateSuggestions, type Suggestion } from '../tax-core/interpreter';
import type { TaxResult, TaxRules, ScenarioInputs as TaxLevers } from '../tax-core/types/taxRules';
import { irmaaNoSurchargeCeiling } from '../sim/irmaa';
import { primaryAge, profileToTaxLevers } from '../profile/adapters';
import type { TaxProfile } from '../profile/types';

/** One-year analysis: the tax result and the levers that produced it. */
export interface YearAnalysis {
  levers: TaxLevers;
  result: TaxResult;
}

/**
 * Analyze one tax year for a profile.
 * @param p Profile.
 * @param rules Rules for the profile's tax year.
 * @param overrides Lever overrides for what-if runs.
 * @returns Levers and tax result.
 */
export function analyzeYear(p: TaxProfile, rules: TaxRules, overrides: TaxLevers = {}): YearAnalysis {
  const levers = profileToTaxLevers(p, overrides);
  return { levers, result: interpret(rules, levers) };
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
  return {
    base, next,
    deltaTax: next.result.totalTax - base.result.totalTax,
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
 * Itemize how AGI and IRMAA MAGI are reached, so a user can reconcile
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
    { label: 'MAGI (Medicare IRMAA)', amount: r.magi, kind: 'total' },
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
  const levers = profileToTaxLevers(p);
  const here = p.household.state;
  const base = interpret(rules, levers);
  const current = base.stateTax + base.subJurisdictionTax;
  return Object.keys(rules.states)
    .map(code => {
      // The current state keeps its local tax (e.g. NYC) so its row matches the total above.
      const tax = code === here
        ? current
        : interpret(rules, { ...levers, state: code, sub_jurisdiction: 'none' }).stateTax;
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
        body: `You can realize about ${money(space)} of long-term gains at a 0% federal rate (≈ ${money(space / Math.max(0.01, gainFraction))} of sales at your ${(gainFraction * 100).toFixed(0)}% embedded gain). Resetting basis now removes future tax.`,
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
        body: `Converting up to ${money(room)} from pre-tax to Roth this year costs ${(top.rate * 100).toFixed(0)}%. Open the Roth tab to see the multi-year best fill including IRMAA effects.`,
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
      body: `If your plan is HSA-eligible, contributions cut AGI and grow tax-free. 2026 limit ${money(hsaLimit)}.`,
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

/** Convenience for the UI: marginal tax cost of the next $10k of ordinary income. */
export function trueMarginalRate(p: TaxProfile, rules: TaxRules): number {
  const w = whatIf(p, rules, { conversion: 10000 });
  return w.deltaTax / 10000;
}
