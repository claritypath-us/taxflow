import type { ScenarioInputs as TaxLevers } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import { fraFor } from '../sim/socialSecurity';
import { quotesReady } from '../sim/healthPremium';
import { resolveLookup, type RateFile } from '../sim/marketplaceRates';
import { PLAN_YEAR, type TaxProfile } from './types';

/**
 * Age of the primary taxpayer in the profile's tax year.
 * @param p Profile.
 * @returns Age in whole years.
 */
export function primaryAge(p: TaxProfile): number {
  return p.taxYear - p.household.birthYear;
}

/**
 * Spouse age, or 0 when there is no spouse.
 * @param p Profile.
 * @returns Age in whole years.
 */
export function spouseAge(p: TaxProfile): number {
  return p.household.spouseBirthYear > 0 ? p.taxYear - p.household.spouseBirthYear : 0;
}

/**
 * Map the profile onto the single-year tax interpreter's lever record.
 * @param p Profile.
 * @param overrides Lever values that replace the profile's (what-if analysis).
 * @returns Lever record for `interpret()`.
 */
export function profileToTaxLevers(p: TaxProfile, overrides: TaxLevers = {}): TaxLevers {
  const { household: h, income: i, accounts: a, deductions: d } = p;
  const levers: TaxLevers = {
    filing_status: h.filingStatus,
    age: primaryAge(p),
    spouse_age: spouseAge(p),
    state: h.state,
    sub_jurisdiction: h.subJurisdiction,
    num_children: h.dependents,
    wages_income: i.wages,
    bonus: i.bonus,
    business_income: i.selfEmployment,
    investment_income: i.interest,
    qualified_dividends: i.qualifiedDividends,
    short_term_capital_gains: i.shortTermGains,
    short_term_losses: i.shortTermLosses,
    capital_gains: i.longTermGains,
    long_term_losses: i.longTermLosses,
    social_security_benefits: i.socialSecurityReceived,
    rental_income: i.rental,
    tax_exempt_interest: i.taxExemptInterest,
    retirement_income: i.pension + i.retirementDistributions + i.rothConversionsThisYear,
    ira_contribution: a.iraContribution,
    has_workplace_plan: a.hasWorkplacePlan,
    pretax_401k: a.pretax401k,
    hsa_contribution: a.hsaContribution,
    state_local_tax: d.propertyTax,
    mortgage_interest: d.mortgageInterest,
    charitable_contributions: d.charity,
    medical_expenses: d.outOfPocketMedical,
    iso_options_exercised: i.isoExercised,
    has_amt_preference_items: i.amtPreferenceItems,
    federal_withheld: d.federalWithheld,
    state_withheld: d.stateWithheld,
  };
  return { ...levers, ...overrides };
}

/**
 * Whether premiums come from published prices, which cover one state.
 * @param p Profile.
 */
export function usesLookup(p: TaxProfile): boolean {
  return p.household.state === 'GA' && p.health.source === 'lookup';
}

/**
 * Map the profile onto the multi-year Roth simulator's scenario.
 * @param p Profile.
 * @param rates Published marketplace prices, once loaded.
 * @returns Scenario inputs for `simulatePath()` / `compare()`.
 */
export function profileToScenario(p: TaxProfile, rates: RateFile | null = null): ScenarioInputs {
  const { household: h, benefits: b, accounts: a, deductions: d, plan: pl, health: hl } = p;
  const sAge = spouseAge(p);
  const buys = hl.coverage === 'marketplace';
  const lookup = usesLookup(p);
  const healthLookup = buys && lookup && rates
    ? resolveLookup(
      rates, hl.choice,
      { people: 1 + (sAge > 0 || h.filingStatus === 'married_filing_jointly' ? 1 : 0) + h.dependents, eligible: h.filingStatus !== 'married_filing_separately' },
      { magi: hl.quotes.magi, inSpending: hl.quotes.inSpending },
    ) : undefined;
  const quotes = buys && !lookup && quotesReady(hl.quotes) ? hl.quotes : undefined;
  const age = primaryAge(p);
  return {
    currentAge: age,
    spouseAge: sAge,
    filingStatus: h.filingStatus,
    currentState: h.state,
    retirementState: h.retirementState === 'none' && h.state !== 'none' ? h.state : h.retirementState,

    currentWages: h.retired ? 0 : p.income.wages + p.income.bonus + p.income.selfEmployment,
    taxDeferred: a.taxDeferred,
    taxFree: a.roth,
    taxable: a.taxable + a.cash,
    taxableBasis: a.taxableBasis + a.cash,

    retireAge: h.retired ? Math.min(h.retireAge, age) : Math.max(h.retireAge, age + 1),
    ssMonthlyAtFRA: b.ssMonthlyAtFRA,
    ssClaimAge: b.ssClaimAge,
    ssFRA: fraFor(h.birthYear),
    spouseSSFRA: h.spouseBirthYear > 0 ? fraFor(h.spouseBirthYear) : 67,
    spouseSSMonthlyAtFRA: b.spouseNoWorkRecord ? 0 : b.spouseSSMonthlyAtFRA,
    spouseSSClaimAge: b.spouseSSClaimAge,
    pensionAnnual: b.pensionAnnual || p.income.pension,
    pensionStartAge: b.pensionAnnual ? b.pensionStartAge : Math.min(b.pensionStartAge, age),

    annualSpending: pl.annualSpending,
    inflation: pl.inflation,
    ssCOLA: b.ssCOLA,

    returnTaxDeferred: a.returnTaxDeferred,
    returnTaxFree: a.returnRoth,
    returnTaxable: a.returnTaxable,
    withdrawalOrder: a.withdrawalOrder,

    strategy: p.plans.rothStrategy,
    planUntilAge: pl.planUntilAge,
    taxLawMode: pl.taxLawMode,
    includeIRMAA: pl.includeIRMAA,
    discountRate: pl.discountRate,

    taxableInterestYield: a.taxableInterestYield,
    taxableDividendYield: a.taxableDividendYield,
    otherPassiveIncome: b.otherPassiveIncome || p.income.rental,
    otherIncomeEndAge: b.otherIncomeEndAge,
    propertyTaxAnnual: d.propertyTax,
    mortgageInterestAnnual: d.mortgageInterest,
    mortgageEndAge: d.mortgageEndAge,
    charityAnnual: d.charity,
    outOfPocketMedical: d.outOfPocketMedical,
    healthLookup,
    healthQuotes: quotes,
    baselineMagi: (healthLookup ?? quotes)?.magi || undefined,
  };
}

/** Calendar year the plan simulation starts in. */
export function planStartYear(p: TaxProfile): number {
  return p.taxYear || PLAN_YEAR;
}
