import type { TaxRules } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import type { SimulationPath } from '../types/path';
import type { YearState } from '../types/yearState';
import { simulateYear, type HealthAnchor, type YearReturns } from './simulateYear';
import { coverageIn } from './healthPremium';
import { blendedInflationRate } from './inflation';

/** Income-tax rate heirs are assumed to pay on inherited pre-tax money. */
export const HEIR_TAX_RATE = 0.22;

export interface ReturnPath {
  taxDeferred: number[];
  taxFree: number[];
  taxable: number[];
}

export interface SimulatePathOptions {
  startYear?: number; // calendar year that maps to scenario.currentAge — default = current year
  returnPath?: ReturnPath;
  // Override the conversion strategy without mutating the scenario object.
  // Used by compare.ts to run a 'no conversion' counterfactual against the same scenario.
  strategyOverride?: ScenarioInputs['strategy'];
  /**
   * Already-simulated leading years to continue from. Valid only when the
   * scenario differs from the one that produced them in later years alone.
   */
  resumeFrom?: YearState[];
}

// Synthesize a pre-sim MAGI for IRMAA's Y-2 lookback in the first 2 simulation years.
// Rough proxy: wages + a sliver of taxable-account yield. Only matters for users who
// hit Medicare within the first 2 years of the sim window.
function synthesizePreSimMAGI(scenario: ScenarioInputs): number {
  return scenario.currentWages + scenario.taxable * 0.02;
}

/**
 * First-year premium already inside annual spending, and the gap between the
 * household's stated MAGI and what the plan works out (see `baselineMagi`).
 */
function healthAnchor(scenario: ScenarioInputs, ctx: Parameters<typeof simulateYear>[2]): HealthAnchor {
  const none: HealthAnchor = { magiShift: 0, premium: 0 };
  const now = coverageIn(scenario, ctx.startYear, ctx.startYear, blendedInflationRate(scenario.inflation));
  if (!now) return none;
  const firstMagi = (h: HealthAnchor): number =>
    simulateYear(null, { ...scenario, strategy: { mode: 'none' } }, ctx, undefined, undefined, h).marketplaceMagi;
  const l = scenario.healthLookup;
  let premium = 0;
  if (l) { if (l.inSpending) premium = now.premium(l.magi || firstMagi(none)); }
  else if (scenario.healthQuotes?.inSpending) premium = scenario.healthQuotes.premiumMonthly * 12;
  const magiShift = scenario.baselineMagi ? scenario.baselineMagi - firstMagi({ magiShift: 0, premium }) : 0;
  return { magiShift, premium };
}

export function simulatePath(
  scenario: ScenarioInputs,
  rules: TaxRules,
  opts: SimulatePathOptions = {},
): SimulationPath {
  const startYear = opts.startYear ?? new Date().getFullYear();
  const ctx = { baseRules: rules, baseYear: rules.meta.tax_year, startYear };

  const effectiveScenario = opts.strategyOverride != null
    ? { ...scenario, strategy: opts.strategyOverride }
    : scenario;

  const years: YearState[] = [...(opts.resumeFrom ?? [])];
  let prev: YearState | null = years[years.length - 1] ?? null;
  const horizon = Math.max(1, effectiveScenario.planUntilAge - effectiveScenario.currentAge + 1);

  const health = healthAnchor(effectiveScenario, ctx);
  const seedMAGI = synthesizePreSimMAGI(effectiveScenario);
  const magiHistory: number[] = years.map(y => y.magi); // index = sim year (0-based)

  for (let i = years.length; i < horizon; i++) {
    let overrideReturns: YearReturns | undefined;
    if (opts.returnPath) {
      overrideReturns = {
        taxDeferred: opts.returnPath.taxDeferred[i] ?? effectiveScenario.returnTaxDeferred,
        taxFree: opts.returnPath.taxFree[i] ?? effectiveScenario.returnTaxFree,
        taxable: opts.returnPath.taxable[i] ?? effectiveScenario.returnTaxable,
      };
    }
    const magiLookback = i >= 2 ? magiHistory[i - 2] : seedMAGI;
    const ys = simulateYear(prev, effectiveScenario, ctx, overrideReturns, magiLookback, health);
    years.push(ys);
    magiHistory.push(ys.magi);
    prev = ys;
  }

  // ── Aggregates ────────────────────────────────────────────────────────────
  let lifetimeFederalTax = 0;
  let lifetimeStateTax = 0;
  let lifetimeIRMAA = 0;
  let lifetimeTax = 0;
  let lifetimeTaxNPV = 0;
  let lifetimeHealth = 0;
  let lifetimeHealthNPV = 0;
  let totalConverted = 0;
  let totalRMD = 0;
  let largestSingleYearTax = 0;
  let largestSingleYearTaxAge = effectiveScenario.currentAge;
  let yearsUntilDepletion: number | null = null;

  const discount = effectiveScenario.discountRate ?? 0;

  for (let i = 0; i < years.length; i++) {
    const y = years[i];
    lifetimeFederalTax += y.federalTax;
    lifetimeStateTax += y.stateTax;
    lifetimeIRMAA += y.irmaaPartB + y.irmaaPartD;
    lifetimeTax += y.totalTax;
    // NPV in *real* (today's) dollars: deflate nominal back via inflationFactor, then discount.
    const realTax = y.totalTax / y.inflationFactor;
    lifetimeTaxNPV += realTax / Math.pow(1 + discount, i);
    lifetimeHealth += y.healthPremium;
    lifetimeHealthNPV += y.healthPremium / y.inflationFactor / Math.pow(1 + discount, i);
    totalConverted += y.conversion;
    totalRMD += y.rmd;
    if (y.totalTax > largestSingleYearTax) {
      largestSingleYearTax = y.totalTax;
      largestSingleYearTaxAge = y.age;
    }
    const totalBal = y.close.taxDeferred + y.close.taxFree + y.close.taxable;
    if (yearsUntilDepletion == null && totalBal < 1000 && y.spendingShortfall > 0) {
      yearsUntilDepletion = y.age - effectiveScenario.currentAge;
    }
  }

  const last = years[years.length - 1];
  const endingTotalBalance = last.close.taxDeferred + last.close.taxFree + last.close.taxable;
  return {
    inputs: effectiveScenario,
    years,
    lifetimeFederalTax,
    lifetimeStateTax,
    lifetimeIRMAA,
    lifetimeTax,
    lifetimeTaxNPV,
    lifetimeHealth,
    lifetimeHealthNPV,
    totalConverted,
    totalRMD,
    endingTaxDeferred: last.close.taxDeferred,
    endingTaxFree: last.close.taxFree,
    endingTaxable: last.close.taxable,
    endingTotalBalance,
    endingTotalBalanceReal: endingTotalBalance / last.inflationFactor,
    endingNetOfHeirTaxReal: (endingTotalBalance - last.close.taxDeferred * HEIR_TAX_RATE) / last.inflationFactor,
    yearsUntilDepletion,
    largestSingleYearTax,
    largestSingleYearTaxAge,
  };
}
