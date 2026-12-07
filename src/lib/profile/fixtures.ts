import { blankProfile, PLAN_YEAR, type TaxProfile } from './types';

/** Illustrative profiles for automated tests only. Never imported by the app. */
/** Template ids offered when creating a profile. */
export type TemplateId = 'blank' | 'working-family' | 'retired-hnw';

/**
 * Build a profile from a template.
 * @param id Template id.
 * @param name Optional name override.
 * @returns A new, unsaved profile.
 */
export function profileFromTemplate(id: TemplateId, name?: string): TaxProfile {
  const p = blankProfile(name ?? id);
  if (id === 'working-family') {
    p.household = { ...p.household, birthYear: PLAN_YEAR - 48, spouseBirthYear: PLAN_YEAR - 46, filingStatus: 'married_filing_jointly', state: 'GA', retirementState: 'GA', dependents: 1, retireAge: 65 };
    p.income = { ...p.income, wages: 240000, bonus: 20000, interest: 2000, qualifiedDividends: 6000, longTermGains: 8000 };
    p.benefits = { ...p.benefits, ssMonthlyAtFRA: 3400, spouseSSMonthlyAtFRA: 2400 };
    p.accounts = { ...p.accounts, taxDeferred: 900000, roth: 120000, taxable: 250000, taxableBasis: 170000, hasWorkplacePlan: true, pretax401k: 23500, hsaContribution: 8550, iraContribution: 0 };
    p.deductions = { ...p.deductions, propertyTax: 9000, mortgageInterest: 12000, mortgageEndAge: 60, charity: 6000, federalWithheld: 38000, stateWithheld: 11000 };
    p.plan = { ...p.plan, annualSpending: 110000 };
    p.plans.rothStrategy = { mode: 'fill-bracket', targetMarginalRate: 0.24, startAge: 65, endAge: 72, annualCap: 0, avoidIRMAA: true };
  } else if (id === 'retired-hnw') {
    p.household = { ...p.household, birthYear: PLAN_YEAR - 60, spouseBirthYear: 0, filingStatus: 'single', state: 'GA', retirementState: 'GA', retired: true, retireAge: 59 };
    p.income = { ...p.income, interest: 18000, qualifiedDividends: 40000, longTermGains: 60000, taxExemptInterest: 12000 };
    p.benefits = { ...p.benefits, ssMonthlyAtFRA: 3800, ssClaimAge: 70 };
    p.accounts = { ...p.accounts, taxDeferred: 3200000, roth: 400000, taxable: 3000000, taxableBasis: 1800000, hsaBalance: 90000, cash: 250000, taxableInterestYield: 0.02, taxableDividendYield: 0.015, withdrawalOrder: ['taxable', 'taxDeferred', 'taxFree'] };
    p.deductions = { ...p.deductions, propertyTax: 14000, charity: 30000, outOfPocketMedical: 6000 };
    p.health = { coverage: 'marketplace', annualPremium: 12000, coveredUntilAge: 65, enhancedSubsidies: false, selfEmployedHealthInsurance: false };
    p.plan = { ...p.plan, annualSpending: 180000, otherNetWorth: 1500000 };
    p.plans.rothStrategy = { mode: 'fill-bracket', targetMarginalRate: 0.24, startAge: 60, endAge: 72, annualCap: 0, avoidIRMAA: true };
  }
  return p;
}

