import type { FilingStatus } from '../tax-core/types/taxRules';
import type { ConversionStrategy, InflationBreakdown, AccountType, TaxLawMode } from '../types/scenario';
import { defaultInflationBreakdown } from '../types/scenario';

/** Where health coverage comes from before Medicare. */
export type HealthCoverage = 'employer' | 'marketplace' | 'medicare' | 'none';

/** Schema version, bumped when a migration is needed. */
export const PROFILE_SCHEMA = 1;

/** Section 1 — who you are and where you file. */
export interface HouseholdSection {
  /** Primary taxpayer birth year. */
  birthYear: number;
  /** Spouse birth year; 0 = no spouse. */
  spouseBirthYear: number;
  filingStatus: FilingStatus;
  /** State of residence today ('none' = no income tax / not modeled). */
  state: string;
  /** Sub-jurisdiction key, e.g. 'NYC'. */
  subJurisdiction: string;
  /** State you expect to live in after you stop working. */
  retirementState: string;
  /** Qualifying children under 17. */
  dependents: number;
  /** Already retired (no wages in the plan). */
  retired: boolean;
  /** Age you stop (or stopped) working. */
  retireAge: number;
}

/** Section 2 — this year's income, household totals. */
export interface IncomeSection {
  wages: number;
  bonus: number;
  /** Net self-employment / business income (Schedule C). */
  selfEmployment: number;
  /** Interest + non-qualified dividends. */
  interest: number;
  qualifiedDividends: number;
  shortTermGains: number;
  longTermGains: number;
  /** Net rental / royalty / passive income. */
  rental: number;
  /** Municipal-bond (tax-exempt) interest. */
  taxExemptInterest: number;
  /** Pension / annuity paid this year. */
  pension: number;
  /** Taxable IRA / 401(k) distributions taken this year (excl. conversions). */
  retirementDistributions: number;
  /** Roth conversions already done / planned this year. */
  rothConversionsThisYear: number;
  /** Stock-option or RSU events. */
  isoExercised: boolean;
  amtPreferenceItems: boolean;
}

/** Section 3 — Social Security and pensions in the future. */
export interface BenefitsSection {
  ssMonthlyAtFRA: number;
  ssClaimAge: number;
  spouseSSMonthlyAtFRA: number;
  spouseSSClaimAge: number;
  ssCOLA: number;
  /** Future annual pension (today's $) and start age. */
  pensionAnnual: number;
  pensionStartAge: number;
  /** Rental / royalty / other passive income carried through the plan. */
  otherPassiveIncome: number;
  otherIncomeEndAge: number;
}

/** Section 4 — balances, contributions and returns. */
export interface AccountsSection {
  taxDeferred: number;
  roth: number;
  taxable: number;
  taxableBasis: number;
  hsaBalance: number;
  cash: number;
  /** Traditional IRA contribution this year. */
  iraContribution: number;
  hasWorkplacePlan: boolean;
  pretax401k: number;
  hsaContribution: number;
  /** Interest / non-qualified dividend yield of the taxable account. */
  taxableInterestYield: number;
  taxableDividendYield: number;
  returnTaxDeferred: number;
  returnRoth: number;
  returnTaxable: number;
  withdrawalOrder: AccountType[];
}

/** Section 5 — deductions, giving and withholding. */
export interface DeductionsSection {
  /** Property tax + other deductible local tax (state income tax is computed). */
  propertyTax: number;
  mortgageInterest: number;
  mortgageEndAge: number;
  charity: number;
  /** Unreimbursed medical (excl. insurance premiums, which are modeled below). */
  outOfPocketMedical: number;
  federalWithheld: number;
  stateWithheld: number;
}

/** Section 6 — health insurance. */
export interface HealthSection {
  coverage: HealthCoverage;
  /** Household benchmark (second-lowest silver) premium, per year. */
  annualPremium: number;
  /** Premium paid until this age (usually 65 → Medicare). */
  coveredUntilAge: number;
  /** Assume enhanced (no-cliff) premium tax credits. */
  enhancedSubsidies: boolean;
  /** Self-employed health insurance deduction applies. */
  selfEmployedHealthInsurance: boolean;
}

/** Section 7 — spending and planning assumptions. */
export interface PlanSection {
  annualSpending: number;
  inflation: InflationBreakdown;
  planUntilAge: number;
  discountRate: number;
  taxLawMode: TaxLawMode;
  includeIRMAA: boolean;
  /** Net worth held outside the accounts above (home, business) — estate exposure only. */
  otherNetWorth: number;
}

/** Saved preferences for each optimizer tab. */
export interface PlansSection {
  rothStrategy: ConversionStrategy;
  portfolioTickers: string;
  riskFreeRate: number;
}

/** One complete, saved tax profile used by every tab. */
export interface TaxProfile {
  id: string;
  schema: number;
  name: string;
  notes: string;
  createdAt: number;
  updatedAt: number;
  taxYear: number;
  household: HouseholdSection;
  income: IncomeSection;
  benefits: BenefitsSection;
  accounts: AccountsSection;
  deductions: DeductionsSection;
  health: HealthSection;
  plan: PlanSection;
  plans: PlansSection;
}

/** Calendar year used to turn birth years into ages. */
export const PLAN_YEAR = 2026;

/** Generate a unique profile id. */
export function newId(): string {
  return `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Blank starting point shared by every template.
 * @param name Profile display name.
 * @returns A complete profile with neutral defaults.
 */
export function blankProfile(name = 'New profile'): TaxProfile {
  const now = Date.now();
  return {
    id: newId(),
    schema: PROFILE_SCHEMA,
    name,
    notes: '',
    createdAt: now,
    updatedAt: now,
    taxYear: PLAN_YEAR,
    household: {
      birthYear: PLAN_YEAR - 45, spouseBirthYear: 0, filingStatus: 'single', state: 'none',
      subJurisdiction: 'none', retirementState: 'none', dependents: 0, retired: false, retireAge: 65,
    },
    income: {
      wages: 0, bonus: 0, selfEmployment: 0, interest: 0, qualifiedDividends: 0, shortTermGains: 0,
      longTermGains: 0, rental: 0, taxExemptInterest: 0, pension: 0, retirementDistributions: 0,
      rothConversionsThisYear: 0, isoExercised: false, amtPreferenceItems: false,
    },
    benefits: {
      ssMonthlyAtFRA: 0, ssClaimAge: 67, spouseSSMonthlyAtFRA: 0, spouseSSClaimAge: 67, ssCOLA: 0.025,
      pensionAnnual: 0, pensionStartAge: 65, otherPassiveIncome: 0, otherIncomeEndAge: 120,
    },
    accounts: {
      taxDeferred: 0, roth: 0, taxable: 0, taxableBasis: 0, hsaBalance: 0, cash: 0, iraContribution: 0,
      hasWorkplacePlan: false, pretax401k: 0, hsaContribution: 0, taxableInterestYield: 0.02,
      taxableDividendYield: 0.012, returnTaxDeferred: 0.06, returnRoth: 0.07, returnTaxable: 0.06,
      withdrawalOrder: ['taxable', 'taxDeferred', 'taxFree'],
    },
    deductions: {
      propertyTax: 0, mortgageInterest: 0, mortgageEndAge: 0, charity: 0, outOfPocketMedical: 0,
      federalWithheld: 0, stateWithheld: 0,
    },
    health: {
      coverage: 'employer', annualPremium: 0, coveredUntilAge: 65, enhancedSubsidies: false,
      selfEmployedHealthInsurance: false,
    },
    plan: {
      annualSpending: 60000, inflation: defaultInflationBreakdown(), planUntilAge: 95, discountRate: 0.03,
      taxLawMode: 'freeze-current', includeIRMAA: true, otherNetWorth: 0,
    },
    plans: {
      rothStrategy: { mode: 'fill-bracket', targetMarginalRate: 0.24, startAge: 60, endAge: 72, annualCap: 0, avoidIRMAA: true },
      portfolioTickers: 'VTI, VTV, SCHD, VIG, QQQ, AAPL, MSFT',
      riskFreeRate: 0.0425,
    },
  };
}

/** Template ids offered when creating a profile. */
export type TemplateId = 'blank' | 'working-family' | 'retired-hnw';

/** Human-readable template list for the "new profile" menu. */
export const TEMPLATES: Array<{ id: TemplateId; label: string; blurb: string }> = [
  { id: 'blank', label: 'Blank', blurb: 'Start from zeros.' },
  { id: 'working-family', label: 'Working household', blurb: 'Married, two earners, still saving.' },
  { id: 'retired-hnw', label: 'Retired HNW, pre-Medicare', blurb: 'Age 60, retired, buying private health insurance.' },
];

/**
 * Build a profile from a template.
 * @param id Template id.
 * @param name Optional name override.
 * @returns A new, unsaved profile.
 */
export function profileFromTemplate(id: TemplateId, name?: string): TaxProfile {
  const p = blankProfile(name ?? TEMPLATES.find(t => t.id === id)?.label ?? 'New profile');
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

/**
 * Fill any field missing from an older / imported profile with defaults.
 * @param raw Parsed JSON of unknown vintage.
 * @returns A complete profile.
 */
export function normalizeProfile(raw: Partial<TaxProfile>): TaxProfile {
  const base = blankProfile(raw.name ?? 'Imported profile');
  const merged: TaxProfile = {
    ...base,
    ...raw,
    household: { ...base.household, ...raw.household },
    income: { ...base.income, ...raw.income },
    benefits: { ...base.benefits, ...raw.benefits },
    accounts: { ...base.accounts, ...raw.accounts },
    deductions: { ...base.deductions, ...raw.deductions },
    health: { ...base.health, ...raw.health },
    plan: { ...base.plan, ...raw.plan, inflation: raw.plan?.inflation ?? base.plan.inflation },
    plans: { ...base.plans, ...raw.plans },
    id: raw.id ?? base.id,
    schema: PROFILE_SCHEMA,
  };
  return merged;
}
