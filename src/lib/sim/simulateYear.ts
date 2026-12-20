import type { TaxRules, ScenarioInputs as TaxInputs } from '../tax-core/types/taxRules';
import { interpret } from '../tax-core/interpreter';
import type { ScenarioInputs, AccountType } from '../types/scenario';
import type { YearState, AccountBalances, WithdrawalBreakdown } from '../types/yearState';
import { calcRMD, rmdStartAge } from './rmd';
import { acaNetPremium, fplFor } from './aca';
import {
  annualSSForYear, fraFor, spousalStartAge, spousalTopUp, survivorPayable, taxableSSPortion, EARNINGS_TEST_LIMIT_2026,
} from './socialSecurity';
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

/**
 * The survivor's benefit on the late partner's record for one year, in that
 * year's dollars. Assumed claimed as soon as allowed (the death, or age 60).
 * @param scenario Scenario with the death age set.
 * @param meAlive Whether the primary is the survivor.
 * @param age Primary-timeline age this year.
 * @param startYear Calendar year of the current ages.
 * @returns Annual amount before any earnings test.
 */
function survivorAnnual(scenario: ScenarioInputs, meAlive: boolean, age: number, startYear: number): number {
  const elapsed = age - scenario.currentAge;
  const me = { pia: scenario.ssMonthlyAtFRA, claimAge: scenario.ssClaimAge, fra: scenario.ssFRA ?? 67 };
  const them = { pia: scenario.spouseSSMonthlyAtFRA, claimAge: scenario.spouseSSClaimAge, fra: scenario.spouseSSFRA ?? 67 };
  const deceased = meAlive ? them : me;
  const deceasedNow = meAlive ? scenario.spouseAge : scenario.currentAge;
  const survivorNow = meAlive ? scenario.currentAge : scenario.spouseAge;
  const ageAtDeath = (meAlive ? scenario.spouseDeathAge : scenario.deathAge) ?? 0;
  const startAge = Math.max(60, survivorNow + (ageAtDeath - deceasedNow) + 1);
  if (survivorNow + elapsed < startAge) return 0;
  // The survivor schedule for full retirement age runs two birth years behind the retirement one.
  const fra = fraFor(startYear - survivorNow - 2);
  return survivorPayable(deceased, ageAtDeath, startAge, fra) * 12 * Math.pow(1 + scenario.ssCOLA, elapsed);
}

// Build the interpreter lever record for this year.
function buildTaxInputs(
  scenario: ScenarioInputs,
  filingStatus: ScenarioInputs['filingStatus'],
  parts: TaxParts,
  state: string,
  age: number,
  spouseAge: number | null,
): TaxInputs {
  return {
    filing_status: filingStatus,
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

/**
 * Primary earner's benefit, including the earnings test: wages above the exempt
 * amount before full retirement age withhold $1 per $2, and the benefit is
 * recalculated at full retirement age to credit the withheld months. The plan's
 * household wages are treated as the primary earner's.
 */
function primaryBenefit(scenario: ScenarioInputs, age: number, startYear: number): number {
  const fra = scenario.ssFRA ?? 67;
  const { ssClaimAge: claim, ssMonthlyAtFRA: pia, ssCOLA, currentAge } = scenario;
  if (age < claim) return 0;
  const rate = blendedInflationRate(scenario.inflation);
  let monthsWithheld = 0;
  const withheldAt = (a: number): number => {
    if (a >= Math.floor(fra) || a >= scenario.retireAge) return 0;
    const n = a - currentAge;
    const wages = scenario.currentWages * expenseInflationFactor(scenario.inflation, n);
    const limit = EARNINGS_TEST_LIMIT_2026 * Math.pow(1 + rate, startYear + n - 2026);
    const benefit = annualSSForYear(pia, claim, a, n, ssCOLA, fra);
    const withheld = Math.min(benefit, Math.max(0, (wages - limit) / 2));
    if (benefit > 0) monthsWithheld += (12 * withheld) / benefit;
    return withheld;
  };
  for (let a = Math.max(claim, currentAge); a < age; a++) withheldAt(a);
  const thisYear = withheldAt(age);
  const credited = monthsWithheld > 0 && age >= fra ? Math.min(fra, claim + monthsWithheld / 12) : claim;
  return Math.max(0, annualSSForYear(pia, credited, Math.max(age, credited), age - currentAge, ssCOLA, fra) - thisYear);
}

/**
 * Annual spousal top-ups for both partners. Zero unless married with a spouse
 * in the plan, and until both have claimed.
 */
function spousalBenefits(scenario: ScenarioInputs, age: number, spouseAge: number | null): { primary: number; spouse: number } {
  if (spouseAge == null || !scenario.filingStatus.startsWith('married')) return { primary: 0, spouse: 0 };
  const me = { pia: scenario.ssMonthlyAtFRA, claimAge: scenario.ssClaimAge, fra: scenario.ssFRA ?? 67 };
  const them = { pia: scenario.spouseSSMonthlyAtFRA, claimAge: scenario.spouseSSClaimAge, fra: scenario.spouseSSFRA ?? 67 };
  const cola = 12 * Math.pow(1 + scenario.ssCOLA, age - scenario.currentAge);
  const myStart = spousalStartAge(me.claimAge, them.claimAge, scenario.currentAge, scenario.spouseAge);
  const theirStart = spousalStartAge(them.claimAge, me.claimAge, scenario.spouseAge, scenario.currentAge);
  return {
    primary: age >= myStart ? spousalTopUp(me, them.pia, myStart) * cola : 0,
    spouse: spouseAge >= theirStart ? spousalTopUp(them, me.pia, theirStart) * cola : 0,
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
  // A death takes effect the year after: the survivor files single, spends less
  // and owns the accounts.
  const meAlive = spouseAge == null || scenario.deathAge == null || age <= scenario.deathAge;
  const themAlive = spouseAge != null && (scenario.spouseDeathAge == null || spouseAge <= scenario.spouseDeathAge);
  const widowed = spouseAge != null && (!meAlive || !themAlive);
  const fs = widowed ? 'single' : scenario.filingStatus;
  const taxAge = meAlive ? age : (spouseAge as number);
  const taxSpouseAge = widowed ? null : spouseAge;
  const spendingShare = widowed ? scenario.survivorSpendingPct ?? 0.75 : 1;
  const personShare = widowed ? 0.5 : 1;
  const isWorking = meAlive && age < scenario.retireAge;
  const state = age < scenario.retireAge ? scenario.currentState : scenario.retirementState;

  // ── Mandatory inflows ─────────────────────────────────────────────────────
  const wages = isWorking ? scenario.currentWages * inflationFactor : 0;
  const pension = meAlive && age >= scenario.pensionStartAge ? scenario.pensionAnnual * inflationFactor : 0;
  let ssPrimary = meAlive ? primaryBenefit(scenario, age, ctx.startYear) : 0;
  let ssSpouse = spouseAge != null && themAlive
    ? annualSSForYear(scenario.spouseSSMonthlyAtFRA, scenario.spouseSSClaimAge, spouseAge, yearsSinceBase, scenario.ssCOLA, scenario.spouseSSFRA)
    : 0;
  const ssCut = year >= (scenario.ssCutYear ?? Infinity) ? (scenario.ssCutPct ?? 0) : 0;
  const spousal = widowed ? { primary: 0, spouse: 0 } : spousalBenefits(scenario, age, spouseAge);
  if (widowed && scenario.filingStatus.startsWith('married')) {
    // The survivor receives the larger of their own benefit and the survivor benefit.
    let survivor = survivorAnnual(scenario, meAlive, age, ctx.startYear);
    if (meAlive && age < Math.floor(scenario.ssFRA ?? 67)) {
      const limit = EARNINGS_TEST_LIMIT_2026 * Math.pow(1 + blendRate, ctx.startYear + yearsSinceBase - 2026);
      survivor = Math.max(0, survivor - Math.max(0, (wages - limit) / 2));
    }
    if (meAlive) ssPrimary = Math.max(ssPrimary, survivor);
    else ssSpouse = Math.max(ssSpouse, survivor);
  }
  const ssGross = (ssPrimary + ssSpouse + spousal.primary + spousal.spouse) * (1 - ssCut);
  const birthYear = ctx.startYear - (meAlive ? scenario.currentAge : scenario.spouseAge);
  const rmd = calcRMD(open.taxDeferred, taxAge, rmdStartAge(birthYear));

  // Taxable-account yield is taxed every year even when reinvested (HNW tax drag).
  const interest = open.taxable * (scenario.taxableInterestYield ?? 0);
  const qualDiv = open.taxable * (scenario.taxableDividendYield ?? 0);
  const rental = age < (scenario.otherIncomeEndAge ?? 120) ? (scenario.otherPassiveIncome ?? 0) * inflationFactor : 0;
  const propertyTax = (scenario.propertyTaxAnnual ?? 0) * inflationFactor;
  const mortgageInt = age < (scenario.mortgageEndAge ?? 0) ? (scenario.mortgageInterestAnnual ?? 0) : 0;
  const charity = (scenario.charityAnnual ?? 0) * inflationFactor;
  const oopMedical = (scenario.outOfPocketMedical ?? 0) * inflationFactor * personShare;
  const wantsACA = (scenario.includeACA ?? false) && taxAge < (scenario.privateInsuranceUntilAge ?? 65);
  const acaPremium = wantsACA ? (scenario.privateInsurancePremium ?? 0) * inflationFactor * personShare : 0;
  const householdSize = scenario.spouseAge > 0 && !widowed ? 2 : 1;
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
    taxAge,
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
    const spendingNeeded = scenario.annualSpending * inflationFactor * spendingShare;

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

    let taxInputs = buildTaxInputs(scenario, fs, partsNow(), state, taxAge, taxSpouseAge);
    let taxResult = interpret(rules, taxInputs);
    // Marketplace MAGI includes the untaxed part of Social Security; IRMAA MAGI does not.
    const acaMagi = () => taxResult.magi + Math.max(0, ssGross - ssTaxable);
    aca = acaFor(acaMagi());

    // ── IRMAA (Medicare surcharge) — based on MAGI from 2 years prior ─────────
    const irmaa = (scenario.includeIRMAA && magiLookback != null && magiLookback >= 0)
      ? irmaaSurcharge(magiLookback, fs, year, blendRate, taxAge, taxSpouseAge)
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
          taxInputs = buildTaxInputs(scenario, fs, partsNow(), state, taxAge, taxSpouseAge);
          taxResult = interpret(rules, taxInputs);
          aca = acaFor(acaMagi());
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
      taxInputs = buildTaxInputs(scenario, fs, partsNow(), state, taxAge, taxSpouseAge);
      taxResult = interpret(rules, taxInputs);
      aca = acaFor(acaMagi());
    }

    // Cash left after spending, taxes and premiums (surplus wages, benefits,
    // unspent RMDs) is saved to the taxable account.
    const cash = wages + pension + ssGross + rmd + rental + wd.taxable + wd.taxDeferred + wd.taxFree;
    const surplus = Math.max(0, cash - spendingNeeded - taxResult.totalTax - irmaa.totalAnnual - aca.netPremium);
    workingBal.taxable += surplus;
    workingBal.basis += surplus;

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

    return { ys, marginalRate: taxResult.marginalRate, taxableIncome: taxResult.taxableIncome, magi: taxResult.magi, acaMagi: acaMagi() };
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
      for (let i = 0; i < 3 && conversion > 0 && result.acaMagi > cliff; i++) {
        if (i === 0 && computeYear(0).acaMagi > cliff) break; // already over without converting
        conversion = Math.max(0, conversion - (result.acaMagi - cliff));
        result = computeYear(conversion);
      }
    }
    const avoidIRMAA = (scenario.strategy as { avoidIRMAA?: boolean }).avoidIRMAA !== false;
    if (avoidIRMAA && scenario.includeIRMAA && conversion > 0) {
      const medicareWithin2Years = taxAge + 2 >= 65 || (taxSpouseAge != null && taxSpouseAge + 2 >= 65);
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