import type { TaxRules, ScenarioInputs as TaxInputs } from '../tax-core/types/taxRules';
import { interpret } from '../tax-core/interpreter';
import type { ScenarioInputs, AccountType } from '../types/scenario';
import type { YearState, AccountBalances, WithdrawalBreakdown } from '../types/yearState';
import { calcRMD, rmdStartAge } from './rmd';
import { acaNetPremium, fplFor } from './aca';
import { annualSSForYear, taxableSSPortion } from './socialSecurity';
import { projectRules } from './projectRules';
import { resolveConversion, bracketCeilingFor } from './conversionStrategy';
import { irmaaSurcharge, irmaaNoSurchargeCeiling } from './irmaa';
import { blendedInflationRate, expenseInflationFactor } from './inflation';

interface SimContext {
  baseRules: TaxRules;
  baseYear: number;          // calendar year of the rules' tax_year (e.g. 2025)
  startYear: number;         // calendar year of scenario.currentAge (e.g. 2026)
}

export interface YearReturns {
  taxDeferred: number;
  taxFree: number;
  taxable: number;
}

const ZERO_WD: WithdrawalBreakdown = { taxDeferred: 0, taxFree: 0, taxable: 0 };

/** Income and deduction components for one simulated tax year. */
interface TaxParts {
  wages: number;
  retirementIncome: number;   // pension + RMD + conversion + tax-deferred withdrawals
  taxableSS: number;
  interest: number;           // taxable-account interest / non-qualified dividends
  qualifiedDividends: number;
  rental: number;
  realizedGains: number;
  stateLocalTax: number;
  mortgageInterest: number;
  charity: number;
  medical: number;
}

// Build the interpreter lever record for this year.
function buildTaxInputs(
  scenario: ScenarioInputs,
  parts: TaxParts,
  state: string,
  age: number,
  spouseAge: number | null,
): TaxInputs {
  return {
    filing_status: scenario.filingStatus,
    age,
    spouse_age: spouseAge ?? 0,
    wages_income: parts.wages,
    retirement_income: parts.retirementIncome,
    taxable_social_security: parts.taxableSS,
    investment_income: parts.interest,
    qualified_dividends: parts.qualifiedDividends,
    rental_income: parts.rental,
    capital_gains: parts.realizedGains,
    state_local_tax: parts.stateLocalTax,
    mortgage_interest: parts.mortgageInterest,
    charitable_contributions: parts.charity,
    medical_expenses: parts.medical,
    state,
  };
}

// Withdraw `amount` from one account, returning actual withdrawn and updated balance/basis.
function drawFrom(
  account: AccountType,
  amount: number,
  bal: AccountBalances,
): { drawn: number; realized: number; newBal: AccountBalances } {
  if (amount <= 0) return { drawn: 0, realized: 0, newBal: bal };
  let drawn = 0;
  let realized = 0;
  const newBal = { ...bal };
  if (account === 'taxable') {
    drawn = Math.min(amount, newBal.taxable);
    if (newBal.taxable > 0) {
      // FIFO is overkill — use proportional basis.
      const basisFraction = newBal.basis / newBal.taxable;
      realized = drawn * (1 - basisFraction);
      newBal.basis = Math.max(0, newBal.basis - drawn * basisFraction);
    }
    newBal.taxable -= drawn;
  } else if (account === 'taxDeferred') {
    drawn = Math.min(amount, newBal.taxDeferred);
    newBal.taxDeferred -= drawn;
  } else {
    drawn = Math.min(amount, newBal.taxFree);
    newBal.taxFree -= drawn;
  }
  return { drawn, realized, newBal };
}

export function simulateYear(
  prev: YearState | null,
  scenario: ScenarioInputs,
  ctx: SimContext,
  overrideReturns?: YearReturns,
  magiLookback?: number, // MAGI from 2 years prior, used for IRMAA tier lookup
): YearState {
  const age = prev == null ? scenario.currentAge : prev.age + 1;
  const spouseAge = scenario.spouseAge > 0 ? scenario.spouseAge + (age - scenario.currentAge) : null;
  const year = ctx.startYear + (age - scenario.currentAge);
  const yearsSinceBase = age - scenario.currentAge;
  // Spending/wages/pension grow with the category-weighted basket; each
  // category compounds at its own rate (expenseInflationFactor).
  const inflationFactor = expenseInflationFactor(scenario.inflation, yearsSinceBase);
  // Tax brackets & IRMAA thresholds are indexed to a single blended rate.
  const blendRate = blendedInflationRate(scenario.inflation);

  const open: AccountBalances = prev == null
    ? { taxDeferred: scenario.taxDeferred, taxFree: scenario.taxFree, taxable: scenario.taxable, basis: scenario.taxableBasis }
    : { ...prev.close };

  // Project the tax rules to this calendar year (handles TCJA sunset + inflation of brackets)
  const rules = projectRules(ctx.baseRules, year, blendRate, scenario.taxLawMode);
  const fs = scenario.filingStatus;
  const isWorking = age < scenario.retireAge;
  const state = isWorking ? scenario.currentState : scenario.retirementState;

  // ── Mandatory inflows ─────────────────────────────────────────────────────
  const wages = isWorking ? scenario.currentWages * inflationFactor : 0;
  const pension = age >= scenario.pensionStartAge ? scenario.pensionAnnual * inflationFactor : 0;
  const ssPrimary = annualSSForYear(scenario.ssMonthlyAtFRA, scenario.ssClaimAge, age, yearsSinceBase, scenario.ssCOLA);
  const ssSpouse = spouseAge != null
    ? annualSSForYear(scenario.spouseSSMonthlyAtFRA, scenario.spouseSSClaimAge, spouseAge, yearsSinceBase, scenario.ssCOLA)
    : 0;
  const ssGross = ssPrimary + ssSpouse;
  const birthYear = ctx.startYear - scenario.currentAge;
  const rmd = calcRMD(open.taxDeferred, age, rmdStartAge(birthYear));

  // Taxable-account yield is taxed every year even when reinvested (HNW tax drag).
  const interest = open.taxable * (scenario.taxableInterestYield ?? 0);
  const qualDiv = open.taxable * (scenario.taxableDividendYield ?? 0);
  const rental = age < (scenario.otherIncomeEndAge ?? 120) ? (scenario.otherPassiveIncome ?? 0) * inflationFactor : 0;
  const propertyTax = (scenario.propertyTaxAnnual ?? 0) * inflationFactor;
  const mortgageInt = age < (scenario.mortgageEndAge ?? 0) ? (scenario.mortgageInterestAnnual ?? 0) : 0;
  const charity = (scenario.charityAnnual ?? 0) * inflationFactor;
  const oopMedical = (scenario.outOfPocketMedical ?? 0) * inflationFactor;
  const wantsACA = (scenario.includeACA ?? false) && age < (scenario.privateInsuranceUntilAge ?? 65);
  const acaPremium = wantsACA ? (scenario.privateInsurancePremium ?? 0) * inflationFactor : 0;
  const householdSize = scenario.spouseAge > 0 ? 2 : 1;
  const acaFor = (magiNow: number) => acaPremium > 0
    ? acaNetPremium(acaPremium, magiNow, householdSize, year, blendRate, scenario.acaEnhancedSubsidies ?? false)
    : { netPremium: 0, subsidy: 0, cliffMagi: 0, eligible: false };

  // ── Conversion (depends on ordinary income BEFORE conversion) ─────────────
  const initialSSTaxable = taxableSSPortion(ssGross, wages + pension + rmd + interest + qualDiv + rental, 0, fs);
  const stdDed = rules.federal.standard_deduction[fs] ?? 0;
  const ordinaryBeforeConversion = wages + pension + initialSSTaxable + rmd + interest + rental;
  const taxableIncomeBeforeConversion = Math.max(0, ordinaryBeforeConversion - stdDed);
  let conversion = resolveConversion(
    scenario.strategy,
    age,
    ordinaryBeforeConversion,
    taxableIncomeBeforeConversion,
    rules,
    fs,
    Math.max(0, open.taxDeferred - rmd),
  );

  // ── Full-year solver for a given conversion amount ─────────────────────────
  // Recomputable so the fill-bracket strategy can correct itself if the
  // conversion (plus the ordinary withdrawals that fund spending + tax) would
  // spill into a higher bracket or trip an IRMAA tier.
  function computeYear(conv: number) {
    const spendingNeeded = scenario.annualSpending * inflationFactor;

    const wd: WithdrawalBreakdown = { ...ZERO_WD };
    let realized = 0;
    // Provisional income for SS taxation includes conversions, interest, dividends and gains.
    const provisional = () => wages + pension + rmd + conv + wd.taxDeferred + interest + qualDiv + rental + realized;
    let ssTaxable = taxableSSPortion(ssGross, provisional(), 0, fs);
    let workingBal: AccountBalances = { ...open };
    // Apply conversion to balances now (it doesn't generate cash)
    workingBal.taxDeferred -= conv;
    workingBal.taxFree += conv;
    // Apply RMD to balances (cash leaves taxDeferred)
    workingBal.taxDeferred -= rmd;

    let aca = acaFor(0);
    const partsNow = (): TaxParts => ({
      wages,
      retirementIncome: pension + rmd + conv + wd.taxDeferred,
      taxableSS: ssTaxable,
      interest,
      qualifiedDividends: qualDiv,
      rental,
      realizedGains: realized,
      stateLocalTax: propertyTax + (prev?.stateTax ?? 0.04 * wages),
      mortgageInterest: mortgageInt,
      charity,
      medical: oopMedical + aca.netPremium,
    });

    let taxInputs = buildTaxInputs(scenario, partsNow(), state, age, spouseAge);
    let taxResult = interpret(rules, taxInputs);
    aca = acaFor(taxResult.magi);

    // ── IRMAA (Medicare surcharge) — based on MAGI from 2 years prior ─────────
    const irmaa = (scenario.includeIRMAA && magiLookback != null && magiLookback >= 0)
      ? irmaaSurcharge(magiLookback, fs, year, blendRate, age, spouseAge)
      : { tier: 0, tierLabel: scenario.includeIRMAA ? 'Pre-Medicare' : 'IRMAA off', partBAnnual: 0, partDAnnual: 0, totalAnnual: 0, payers: 0, magiUsed: magiLookback ?? 0 };

    let cashIn = wages + pension + ssGross + rmd + rental;
    let needed = spendingNeeded + taxResult.totalTax + irmaa.totalAnnual + aca.netPremium - cashIn;

    // Discretionary withdrawals per scenario.withdrawalOrder — loop until
    // cash need is satisfied (or all accounts are dry) so the gross-up
    // converges instead of mis-reporting a shortfall.
    let shortfall = 0;

    if (needed > 0) {
      for (let pass = 0; pass < 8 && needed > 0; pass++) {
        let progressed = false;
        for (const acc of scenario.withdrawalOrder) {
          if (needed <= 0) break;
          // Gross up estimate based on marginal rate at this point
          let grossNeeded: number;
          if (acc === 'taxDeferred') {
            const mr = taxResult.marginalRate || 0.22;
            grossNeeded = needed / Math.max(0.01, 1 - mr);
          } else if (acc === 'taxable') {
            const basisFrac = workingBal.taxable > 0 ? workingBal.basis / workingBal.taxable : 1;
            const effCG = 0.15 * (1 - basisFrac); // approximate cap-gains rate on the gain portion
            grossNeeded = needed / Math.max(0.5, 1 - effCG);
          } else {
            grossNeeded = needed;
          }
          const { drawn, realized: rg, newBal } = drawFrom(acc, grossNeeded, workingBal);
          if (drawn <= 0) continue;
          workingBal = newBal;
          wd[acc] += drawn;
          realized += rg;
          // Recompute tax with updated income (withdrawals feed SS taxation and ACA MAGI)
          ssTaxable = taxableSSPortion(ssGross, provisional(), 0, fs);
          taxInputs = buildTaxInputs(scenario, partsNow(), state, age, spouseAge);
          taxResult = interpret(rules, taxInputs);
          aca = acaFor(taxResult.magi);
          cashIn = wages + pension + ssGross + rmd + rental + wd.taxable + wd.taxDeferred + wd.taxFree;
          needed = spendingNeeded + taxResult.totalTax + irmaa.totalAnnual + aca.netPremium - cashIn;
          progressed = true;
        }
        if (!progressed) break;
      }
      if (needed > 0) shortfall = needed;
    }

    // Re-iterate SS taxable in case discretionary tax-deferred wd changed provisional income
    const newSSTaxable = taxableSSPortion(ssGross, provisional(), 0, fs);
    if (Math.abs(newSSTaxable - ssTaxable) > 1) {
      ssTaxable = newSSTaxable;
      taxInputs = buildTaxInputs(scenario, partsNow(), state, age, spouseAge);
      taxResult = interpret(rules, taxInputs);
      aca = acaFor(taxResult.magi);
    }

    // ── Apply growth at year-end ──────────────────────────────────────────────
    const r = overrideReturns ?? {
      taxDeferred: scenario.returnTaxDeferred,
      taxFree: scenario.returnTaxFree,
      taxable: scenario.returnTaxable,
    };
    const close: AccountBalances = {
      taxDeferred: workingBal.taxDeferred * (1 + r.taxDeferred),
      taxFree: workingBal.taxFree * (1 + r.taxFree),
      taxable: workingBal.taxable * (1 + r.taxable),
      // Reinvested interest/dividends were taxed this year, so they raise basis.
      basis: workingBal.basis + (workingBal.taxable > 0 ? interest + qualDiv : 0),
    };

    const ys: YearState = {
      year,
      age,
      spouseAge,
      open,
      wages,
      pension,
      ssGross,
      ssTaxable,
      rmd,
      conversion: conv,
      withdrawal: wd,
      realizedGains: realized,
      interestAndDividends: interest + qualDiv,
      agi: taxResult.grossIncome, // proxy — interpreter doesn't return AGI separately
      magi: taxResult.magi,
      taxableIncome: taxResult.taxableIncome,
      federalTax: taxResult.federalTax + (taxResult.surtaxes['niit'] ?? 0),
      stateTax: taxResult.stateTax + taxResult.subJurisdictionTax,
      irmaaPartB: irmaa.partBAnnual,
      irmaaPartD: irmaa.partDAnnual,
      irmaaTier: irmaa.tier,
      irmaaTierLabel: irmaa.tierLabel,
      irmaaMagiUsed: irmaa.magiUsed,
      acaNetPremium: aca.netPremium,
      acaSubsidy: aca.subsidy,
      totalTax: taxResult.totalTax + irmaa.totalAnnual + aca.netPremium,
      marginalRate: taxResult.marginalRate,
      effectiveRate: taxResult.effectiveTotalRate,
      spendingNeeded,
      spendingShortfall: shortfall,
      close,
      inflationFactor,
    };

    return { ys, marginalRate: taxResult.marginalRate, taxableIncome: taxResult.taxableIncome, magi: taxResult.magi };
  }

  let result = computeYear(conversion);

  // ── Fill-bracket self-correction ───────────────────────────────────────────
  // The resolver sizes the conversion against pre-conversion income only, but
  // spending + the conversion's own tax are often funded by additional taxable
  // withdrawals. If those push taxable income past the target bracket (or past
  // the no-IRMAA tier), pull the conversion back so the marginal rate stays
  // where the strategy promised it would.
  if (scenario.strategy.mode === 'fill-bracket') {
    const target = scenario.strategy.targetMarginalRate;
    const ceiling = bracketCeilingFor(rules, fs, target);
    if (ceiling != null && result.marginalRate > target + 1e-9 && conversion > 0) {
      const spill = result.taxableIncome - ceiling;
      if (spill > 0) {
        conversion = Math.max(0, conversion - spill);
        result = computeYear(conversion);
      }
    }
    // ACA cliff: when the household sits under 400% FPL without the conversion, don't
    // let the conversion push MAGI over it (that would forfeit the whole premium credit).
    const avoidACA = scenario.strategy.avoidACACliff !== false;
    if (avoidACA && acaPremium > 0 && !(scenario.acaEnhancedSubsidies ?? false) && conversion > 0) {
      const cliff = fplFor(householdSize, year, blendRate) * 4;
      for (let i = 0; i < 3 && conversion > 0 && result.magi > cliff; i++) {
        if (i === 0 && computeYear(0).magi > cliff) break; // already over without converting
        conversion = Math.max(0, conversion - (result.magi - cliff));
        result = computeYear(conversion);
      }
    }
    const avoidIRMAA = (scenario.strategy as { avoidIRMAA?: boolean }).avoidIRMAA !== false;
    if (avoidIRMAA && scenario.includeIRMAA && conversion > 0) {
      const medicareWithin2Years = age + 2 >= 65 || (spouseAge != null && spouseAge + 2 >= 65);
      if (medicareWithin2Years) {
        const tier0Ceiling = irmaaNoSurchargeCeiling(fs, year + 2, blendRate);
        if (tier0Ceiling != null && result.magi > tier0Ceiling) {
          conversion = Math.max(0, conversion - (result.magi - tier0Ceiling));
          result = computeYear(conversion);
        }
      }
    }
  }

  return result.ys;
}