import type { ScenarioInputs as TaxLevers } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import { fraFor } from '../sim/socialSecurity';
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
  const { household: h, income: i, accounts: a, deductions: d, health: hl } = p;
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
    self_employed_health_insurance: hl.selfEmployedHealthInsurance ? hl.annualPremium : 0,
    iso_options_exercised: i.isoExercised,
    has_amt_preference_items: i.amtPreferenceItems,
    federal_withheld: d.federalWithheld,
    state_withheld: d.stateWithheld,
  };
  return { ...levers, ...overrides };
}

/**
 * Map the profile onto the multi-year Roth simulator's scenario.
 * @param p Profile.
 * @returns Scenario inputs for `simulatePath()` / `compare()`.
 */
export function profileToScenario(p: TaxProfile): ScenarioInputs {
  const { household: h, benefits: b, accounts: a, deductions: d, health: hl, plan: pl } = p;
  const age = primaryAge(p);
  const sAge = spouseAge(p);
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
    includeACA: hl.coverage === 'marketplace',
    privateInsurancePremium: hl.annualPremium,
    privateInsuranceUntilAge: hl.coveredUntilAge,
    acaEnhancedSubsidies: hl.enhancedSubsidies,
  };
}

/** Calendar year the plan simulation starts in. */
export function planStartYear(p: TaxProfile): number {
  return p.taxYear || PLAN_YEAR;
}
