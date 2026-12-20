// ─── Filing Statuses ─────────────────────────────────────────────────────────

export type FilingStatus = 'single' | 'married_filing_jointly' | 'head_of_household' | 'married_filing_separately';

// ─── Shared Primitives ────────────────────────────────────────────────────────

export interface Bracket {
  floor: number;
  ceiling: number | null;
  rate: number;
}

export interface PhaseOut {
  threshold: number;
  rate: number;
  /** Lowest value the phased-down amount can reach (e.g. the $10,000 SALT floor). Default 0. */
  floor?: number;
}

export interface PhaseOutRange {
  floor: number;
  ceiling: number;
}

// ─── Meta ─────────────────────────────────────────────────────────────────────

export interface TaxMeta {
  tax_year: number;
  label: string;
  description: string;
  last_updated: string;
}

// ─── Federal ──────────────────────────────────────────────────────────────────

export type ByFilingStatus<T> = Partial<Record<FilingStatus, T>>;

/** A temporary senior deduction that phases out with income (OBBBA §70103: $6,000, 2025–2028). */
export interface EnhancedSeniorDeduction {
  /** Per qualifying person aged 65+. */
  amount: number;
  /** MAGI above which the combined deduction is reduced. */
  phase_out_threshold: number;
  /** Reduction per dollar of MAGI over the threshold. */
  phase_out_rate: number;
  /** Last tax year the deduction exists. */
  last_year?: number;
}

export interface SeniorBonus {
  /** Additional standard deduction per person aged 65+. */
  amount: number;
  phase_out_threshold: number;
  phase_out_rate: number;
  /** Extra phased deduction on top of `amount`. */
  enhanced?: EnhancedSeniorDeduction;
}

/** The SALT cap after a temporary increase ends. */
export interface SaltReversion {
  /** Last tax year the higher cap applies. */
  last_year: number;
  cap: ByFilingStatus<number>;
}

export interface SaltRules {
  cap: ByFilingStatus<number>;
  /** Phases the CAP down by `rate` per dollar of MAGI over `threshold`, not below `floor`. */
  phase_out: ByFilingStatus<PhaseOut>;
  reverts?: SaltReversion;
}

export interface MortgageInterestRules {
  cap: number | null;
}

export interface CharityRules {
  cap_pct_agi: number | null;
}

export interface ItemizedDeductions {
  salt: SaltRules;
  mortgage_interest: MortgageInterestRules;
  charity: CharityRules;
}

export interface IraRules {
  limit: number;
  limit_50_plus: number;
  phase_out: ByFilingStatus<PhaseOutRange>;
}

export interface ChildTaxCreditPhaseOut {
  threshold: number;
  rate_per_1000: number;
}

export interface ChildTaxCreditRules {
  amount_per_child: number;
  phase_out: ByFilingStatus<ChildTaxCreditPhaseOut>;
}

export interface NiitRules {
  rate: number;
  threshold: ByFilingStatus<number>;
  base: string; // 'lesser_of_net_investment_income_or_magi_excess'
}

export interface AmtWarning {
  trigger_if_any_present: string[];
}

/** Self-employment (SECA) tax. */
export interface SelfEmploymentRules {
  /** Social Security wage base: the 12.4% part stops here (wages count first). */
  ss_wage_base: number;
}

export interface FederalRules {
  standard_deduction: ByFilingStatus<number>;
  senior_bonus: ByFilingStatus<SeniorBonus>;
  brackets: ByFilingStatus<Bracket[]>;
  itemized_deductions: ItemizedDeductions;
  ira: IraRules;
  capital_gains: ByFilingStatus<Bracket[]>;
  credits: {
    child_tax_credit: ChildTaxCreditRules;
  };
  surtaxes: {
    niit: NiitRules;
  };
  warnings: {
    amt: AmtWarning;
  };
  self_employment?: SelfEmploymentRules;
}

// ─── Levers ───────────────────────────────────────────────────────────────────

export type LeverType = 'slider' | 'integer' | 'toggle' | 'dropdown';

export interface Lever {
  id: string;
  label: string;
  type: LeverType;
  min?: number;
  max?: number;
  step?: number;
  default: number | string | boolean;
  options?: string[];
  help?: string;
}

// ─── States ───────────────────────────────────────────────────────────────────

export interface SubJurisdiction {
  trigger_lever?: string;
  brackets: ByFilingStatus<Bracket[]>;
}

export interface RetirementExclusionTier {
  min_age: number;
  amount_per_person: number;
}

/** State exclusion for pension / IRA / 401k distributions (and conversions). */
export interface RetirementExclusion {
  /** All retirement income is exempt (e.g. Illinois). */
  full?: boolean;
  tiers?: RetirementExclusionTier[];
  /** Exclusion disappears above this AGI (approximation of state phase-outs). */
  income_cap?: number;
}

export interface StateRules {
  /** Set false for the (rare) state that taxes Social Security. Default: exempt. */
  social_security_exempt?: boolean;
  retirement_exclusion?: RetirementExclusion;
  brackets?: ByFilingStatus<Bracket[]>;
  flat_rate?: number;
  note?: string;
  sub_jurisdictions?: Record<string, SubJurisdiction>;
}

// ─── Root TaxRules ────────────────────────────────────────────────────────────

export interface TaxRules {
  meta: TaxMeta;
  federal: FederalRules;
  levers: Lever[];
  states: Record<string, StateRules>;
}

// ─── Scenario Inputs ──────────────────────────────────────────────────────────

export type ScenarioInputs = Record<string, number | string | boolean>;

// ─── Tax Result ───────────────────────────────────────────────────────────────

export interface BracketBreakdown {
  bracket: string;
  rate: number;
  income: number;
  tax: number;
}

export interface DeductionBreakdown {
  salt?: number;
  salt_cap_applied?: number;
  mortgage_interest?: number;
  charity?: number;
  medical?: number;
  ira?: number;
  above_the_line?: number;
  total_itemized: number;
}

export interface TaxResult {
  grossIncome: number;
  agi: number;
  /** IRMAA MAGI: AGI plus tax-exempt interest. */
  magi: number;
  /** Net capital gain (+) or loss (−) after ST/LT netting, before the $3,000 limit. */
  netCapitalGain: number;
  /** Net capital loss actually deducted against ordinary income (max $3,000). */
  capitalLossDeduction: number;
  /** Net capital loss carried to next year. */
  capitalLossCarryforward: number;
  /** Social Security received but not taxable. Not part of IRMAA MAGI. */
  untaxedSocialSecurity: number;
  taxableIncome: number;
  /** Taxable income taxed at ordinary rates (excludes qualified dividends and long-term gains). */
  ordinaryTaxableIncome: number;
  taxableSocialSecurity: number;
  stateTaxableIncome: number;
  deductionType: 'standard' | 'itemized';
  deductionAmount: number;
  standardDeduction: number;
  deductionBreakdown: DeductionBreakdown;
  federalTax: number;
  federalBracketBreakdown: BracketBreakdown[];
  capitalGainsTax: number;
  capitalGainsBracketBreakdown: BracketBreakdown[];
  credits: Record<string, number>;
  surtaxes: Record<string, number>;
  warnings: string[];
  stateTax: number;
  subJurisdictionTax: number;
  totalTax: number;
  effectiveFederalRate: number;
  effectiveTotalRate: number;
  marginalRate: number;
  /** Self-employment tax on business income (in totalTax and federalOwed, not federalTax). */
  seTax: number;
  // Withholding vs. liability
  federalWithheld: number;
  stateWithheld: number;
  federalOwed: number;  // positive = you owe, negative = refund
  stateOwed: number;
}
