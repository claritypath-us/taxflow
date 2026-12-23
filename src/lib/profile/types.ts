import type { FilingStatus } from '../tax-core/types/taxRules';
import type { ConversionStrategy, InflationBreakdown, AccountType, TaxLawMode } from '../types/scenario';
import { defaultInflationBreakdown } from '../types/scenario';
import type { HealthQuotes } from '../sim/healthPremium';
import type { PlanChoice } from '../sim/marketplaceRates';
import type { LongevityOutlook, Sex } from '../sim/longevity';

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
  /** Life table used for life expectancy. */
  sex: Sex;
  /** Health relative to the population, for life expectancy. */
  longevityOutlook: LongevityOutlook;
  /** Spouse's life table and health, for how long either of you may outlive the other. */
  spouseSex: Sex;
  spouseLongevityOutlook: LongevityOutlook;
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
  /** Realized short-term losses as a positive number (include prior-year carryforward). */
  shortTermLosses: number;
  longTermGains: number;
  /** Realized long-term losses as a positive number (include prior-year carryforward). */
  longTermLosses: number;
  /** Social Security benefits received this year (gross). */
  socialSecurityReceived: number;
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
  /** Spouse has no work record: spousal and survivor benefits only. */
  spouseNoWorkRecord: boolean;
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
  /** Unreimbursed medical, including health premiums paid with after-tax money. */
  outOfPocketMedical: number;
  federalWithheld: number;
  stateWithheld: number;
}

/** Section 6 — health insurance. */
export interface HealthSection {
  coverage: HealthCoverage;
  /** Where premiums come from: published prices (Georgia only) or the typed quotes. */
  source: 'lookup' | 'typed';
  /** County, ZIP code and plan for the price lookup. */
  choice: PlanChoice;
  /** Typed quotes (0 = not entered). `magi` and `inSpending` also apply to the lookup. */
  quotes: HealthQuotes;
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
      birthYear: 0, spouseBirthYear: 0, filingStatus: 'single', state: 'none',
      subJurisdiction: 'none', retirementState: 'none', dependents: 0, retired: false, retireAge: 65,
      sex: 'unspecified', longevityOutlook: 'average', spouseSex: 'unspecified', spouseLongevityOutlook: 'average',
    },
    income: {
      wages: 0, bonus: 0, selfEmployment: 0, interest: 0, qualifiedDividends: 0, shortTermGains: 0, shortTermLosses: 0,
      longTermGains: 0, longTermLosses: 0, socialSecurityReceived: 0, rental: 0, taxExemptInterest: 0, pension: 0, retirementDistributions: 0,
      rothConversionsThisYear: 0, isoExercised: false, amtPreferenceItems: false,
    },
    benefits: {
      ssMonthlyAtFRA: 0, ssClaimAge: 67, spouseSSMonthlyAtFRA: 0, spouseSSClaimAge: 67, spouseNoWorkRecord: false, ssCOLA: 0.025,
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
      coverage: 'employer',
      source: 'lookup',
      choice: { county: '', zip: '', planId: '' },
      quotes: { magi: 0, premiumMonthly: 0, limitMagi: 0, fullPremiumMonthly: 0, inSpending: true },
    },
    plan: {
      annualSpending: 0, inflation: defaultInflationBreakdown(), planUntilAge: 95, discountRate: 0.03,
      taxLawMode: 'freeze-current', includeIRMAA: true, otherNetWorth: 0,
    },
    plans: {
      rothStrategy: { mode: 'fill-bracket', targetMarginalRate: 0.24, startAge: 65, endAge: 72, annualCap: 0, avoidIRMAA: true },
    },
  };
}

/**
 * True once the profile has the minimum facts the optimizers need.
 * @param p Profile.
 * @returns Whether birth year is plausible.
 */
export function profileReady(p: TaxProfile): boolean {
  return p.household.birthYear >= 1920 && p.household.birthYear <= PLAN_YEAR - 18;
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
    health: {
      ...base.health, ...raw.health,
      // Profiles saved before the price lookup keep using the numbers already typed.
      source: raw.health?.source ?? (raw.health?.quotes?.fullPremiumMonthly ? 'typed' : 'lookup'),
      choice: { ...base.health.choice, ...raw.health?.choice },
      quotes: { ...base.health.quotes, ...raw.health?.quotes },
    },
    plan: { ...base.plan, ...raw.plan, inflation: raw.plan?.inflation ?? base.plan.inflation },
    plans: { ...base.plans, ...raw.plans },
    id: raw.id ?? base.id,
    schema: PROFILE_SCHEMA,
  };
  return merged;
}
