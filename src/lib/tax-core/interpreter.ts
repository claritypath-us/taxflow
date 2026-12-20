import type {
  TaxRules,
  ScenarioInputs,
  TaxResult,
  BracketBreakdown,
  DeductionBreakdown,
  FilingStatus,
  Bracket,
} from './types/taxRules';
import { taxableSSPortion } from '../sim/socialSecurity';

/** Unreimbursed medical expenses are deductible above this share of AGI (IRC §213). */
const MEDICAL_AGI_FLOOR = 0.075;
/** Net earnings from self-employment are 92.35% of Schedule C profit (IRC §1402(a)(12)). */
const SE_EARNINGS_SHARE = 0.9235;
/** Social Security (12.4%) and Medicare (2.9%) parts of SE tax. */
const SE_SS_RATE = 0.124;
const SE_MEDICARE_RATE = 0.029;
/** SE tax applies only once net SE earnings reach $400. */
const SE_MIN_EARNINGS = 400;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Shared formatter for amounts in labels and suggestions. `toLocaleString()` builds a new one on
 * every call, which dominated multi-year runs in the browser.
 */
const NUMBER = new Intl.NumberFormat();

function applyBrackets(income: number, brackets: Bracket[]): { total: number; breakdown: BracketBreakdown[] } {
  const sorted = [...brackets].sort((a, b) => a.floor - b.floor);
  let remaining = Math.max(0, income);
  let total = 0;
  const breakdown: BracketBreakdown[] = [];

  for (const b of sorted) {
    if (remaining <= 0) break;
    const top = b.ceiling ?? Infinity;
    const taxable = Math.min(remaining, top - b.floor);
    if (taxable <= 0) continue;
    const taxInBracket = taxable * b.rate;
    total += taxInBracket;
    breakdown.push({
      bracket: b.ceiling != null
        ? `$${NUMBER.format(b.floor)} – $${NUMBER.format(b.ceiling)}`
        : `$${NUMBER.format(b.floor)}+`,
      rate: b.rate,
      income: taxable,
      tax: taxInBracket,
    });
    remaining -= taxable;
  }

  return { total, breakdown };
}

function marginalRate(income: number, brackets: Bracket[]): number {
  const sorted = [...brackets].sort((a, b) => a.floor - b.floor);
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (income > sorted[i].floor) return sorted[i].rate;
  }
  return sorted[0]?.rate ?? 0;
}

function getFilingStatus(scenario: ScenarioInputs): FilingStatus {
  const fs = scenario['filing_status'] as string;
  return (fs as FilingStatus) ?? 'single';
}

// ─── Main Interpreter ─────────────────────────────────────────────────────────

/**
 * Compute federal + state tax for one year.
 *
 * Inputs are a flat lever record (see `levers` in the tax-rules YAML plus the
 * extension levers documented below). Planning-grade, not return-grade.
 *
 * Extension levers (all optional, default 0/false):
 *  - `retirement_income`: pensions, annuities, IRA/401k distributions and Roth
 *    conversions. Ordinary income, and eligible for state retirement exclusions.
 *  - `social_security_benefits`: gross SS; the taxable portion is computed here.
 *  - `taxable_social_security`: an already-computed taxable SS amount (used by
 *    the multi-year simulator, which solves SS taxation itself).
 *  - `tax_exempt_interest`: municipal bond interest (MAGI / SS only).
 *  - `pretax_401k`, `hsa_contribution`, `self_employed_health_insurance`:
 *    above-the-line adjustments.
 *  - `medical_expenses`: unreimbursed medical + private premiums, itemized
 *    above 7.5% of AGI.
 *  - `spouse_age`: used for senior bonus and state retirement exclusions.
 *
 * @param rules Tax rules for one tax year.
 * @param scenario Flat lever record.
 * @returns Full tax breakdown.
 */
export function interpret(rules: TaxRules, scenario: ScenarioInputs): TaxResult {
  const fs = getFilingStatus(scenario);
  const num = (k: string): number => Number(scenario[k] ?? 0);

  // ── Gross Income ───────────────────────────────────────────────────────────
  const wagesIncome        = num('wages_income');
  const bonus              = num('bonus');
  const investmentIncome   = num('investment_income');          // interest + non-qual divs
  const businessIncome     = num('business_income');            // net Schedule C
  const qualifiedDividends = num('qualified_dividends');        // preferential rate
  const rentalIncome       = num('rental_income');              // passive, ordinary rate
  const retirementIncome   = num('retirement_income');          // pension / IRA dist / conversions
  const taxExemptInterest  = num('tax_exempt_interest');
  const ssBenefits         = num('social_security_benefits');

  const age = num('age');
  const spouseAge = num('spouse_age');

  // ── Capital gains netting (IRC §1211/§1222) ───────────────────────────────
  // ST and LT are netted within their class, then against each other. A net loss
  // offsets ordinary income only up to $3,000 ($1,500 MFS); the rest carries forward.
  let netST = num('short_term_capital_gains') - num('short_term_losses');
  let netLT = num('capital_gains') - num('long_term_losses');
  if (netST < 0 && netLT > 0) {
    const t = netLT + netST;
    netLT = Math.max(0, t);
    netST = Math.min(0, t);
  } else if (netLT < 0 && netST > 0) {
    const t = netST + netLT;
    netST = Math.max(0, t);
    netLT = Math.min(0, t);
  }
  const netCapital = netST + netLT;
  const lossLimit = fs === 'married_filing_separately' ? 1500 : 3000;
  const capLossDeduction = netCapital < 0 ? Math.min(lossLimit, -netCapital) : 0;
  const capLossCarryforward = netCapital < 0 ? -netCapital - capLossDeduction : 0;
  const shortTermCapGains = Math.max(0, netST);   // taxed as ordinary income
  const capitalGains = Math.max(0, netLT);        // preferential rates

  const otherOrdinaryNoSS = wagesIncome + bonus + investmentIncome + shortTermCapGains - capLossDeduction
    + businessIncome + rentalIncome + retirementIncome;

  // ── Self-employment tax (Schedule SE) ─────────────────────────────────────
  // 12.4% Social Security up to the wage base (W-2 wages use it up first), 2.9% Medicare on all.
  const seEarnings = businessIncome * SE_EARNINGS_SHARE;
  let seTax = 0;
  if (seEarnings >= SE_MIN_EARNINGS) {
    const wageBase = rules.federal.self_employment?.ss_wage_base ?? Infinity;
    const ssRoom = Math.max(0, wageBase - wagesIncome - bonus);
    seTax = Math.min(seEarnings, ssRoom) * SE_SS_RATE + seEarnings * SE_MEDICARE_RATE;
  }

  // ── Above-the-line adjustments (other than the IRA deduction) ─────────────
  const k401 = num('pretax_401k');
  const hsa = num('hsa_contribution');
  const sehi = Math.min(num('self_employed_health_insurance'), Math.max(0, businessIncome));
  const halfSE = seTax / 2;
  const preIraAdjustments = k401 + hsa + sehi + halfSE;

  // Provisional income for Social Security counts income after these adjustments (Pub 915).
  let taxableSS = num('taxable_social_security');
  if (ssBenefits > 0) {
    const otherIncome = otherOrdinaryNoSS + capitalGains + qualifiedDividends - preIraAdjustments;
    taxableSS += taxableSSPortion(ssBenefits, Math.max(0, otherIncome), taxExemptInterest, fs);
  }
  const ordinaryBase = otherOrdinaryNoSS + taxableSS;
  const preferentialBase = capitalGains + qualifiedDividends;
  const grossIncome = ordinaryBase + preferentialBase;
  const magiBeforeIra = grossIncome - preIraAdjustments;

  // ── IRA deduction (phase-out if covered by a workplace plan) ───────────────
  const hasWorkplacePlan = Boolean(scenario['has_workplace_plan'] ?? false);
  const iraContrib = num('ira_contribution');
  const iraRules = rules.federal.ira;
  const iraLimit = age >= 50 ? iraRules.limit_50_plus : iraRules.limit;
  let iraDeduction = Math.min(iraContrib, iraLimit);
  if (hasWorkplacePlan && iraRules.phase_out[fs]) {
    const po = iraRules.phase_out[fs]!;
    if (magiBeforeIra >= po.ceiling) {
      iraDeduction = 0;
    } else if (magiBeforeIra > po.floor) {
      const reduceFraction = Math.min(1, (magiBeforeIra - po.floor) / (po.ceiling - po.floor));
      iraDeduction = Math.round(iraDeduction * (1 - reduceFraction) / 10) * 10;
    }
  }
  const aboveLine = preIraAdjustments + iraDeduction;
  const agi = Math.max(0, grossIncome - aboveLine);
  // The senior deduction, SALT cap, child credit and NIIT phase out on MAGI that, for a
  // US resident without foreign-income exclusions, equals AGI. IRMAA adds tax-exempt interest.
  const phaseOutMagi = agi;
  const untaxedSS = Math.max(0, ssBenefits - (taxableSS - num('taxable_social_security')));
  const magi = agi + taxExemptInterest;
  const taxYear = rules.meta?.tax_year ?? 0;

  // ── Standard Deduction + Senior Bonus ────────────────────────────────────
  const isOver65 = age >= 65;
  const spouseOver65 = spouseAge >= 65;
  let standardDeduction = rules.federal.standard_deduction[fs] ?? 0;
  if ((isOver65 || spouseOver65) && rules.federal.senior_bonus[fs]) {
    const sb = rules.federal.senior_bonus[fs]!;
    let eligible = isOver65 ? 1 : 0;
    if (fs === 'married_filing_jointly' && spouseOver65) eligible += 1;
    const phase = (amount: number, threshold: number, rate: number): number =>
      phaseOutMagi > threshold ? Math.max(0, amount - (phaseOutMagi - threshold) * rate) : amount;
    standardDeduction += phase(sb.amount * eligible, sb.phase_out_threshold, sb.phase_out_rate);
    const en = sb.enhanced;
    if (en && (en.last_year == null || taxYear <= en.last_year)) {
      standardDeduction += phase(en.amount * eligible, en.phase_out_threshold, en.phase_out_rate);
    }
  }

  // ── Itemized Deductions ───────────────────────────────────────────────────
  const stateLocalTax = num('state_local_tax');
  const mortgageInterest = num('mortgage_interest');
  const charitableContribs = num('charitable_contributions');
  const medicalExpenses = num('medical_expenses');

  const saltRules = rules.federal.itemized_deductions.salt;
  const reverted = saltRules.reverts != null && taxYear > saltRules.reverts.last_year;
  let saltCap = (reverted ? saltRules.reverts!.cap[fs] : saltRules.cap[fs]) ?? Infinity;
  const saltPo = reverted ? undefined : saltRules.phase_out[fs];
  if (saltPo && phaseOutMagi > saltPo.threshold) {
    // OBBBA: the cap shrinks by 30% of MAGI over the threshold, but never below the floor.
    saltCap = Math.max(saltPo.floor ?? 0, saltCap - (phaseOutMagi - saltPo.threshold) * saltPo.rate);
  }
  const saltAmount = Math.min(stateLocalTax, saltCap);
  // The $750,000 cap is on acquisition debt, not on interest; entered interest is taken as
  // already limited to qualifying debt.
  const miAmount = mortgageInterest;
  const charityCap = rules.federal.itemized_deductions.charity.cap_pct_agi;
  const charityAmount = charityCap != null ? Math.min(charitableContribs, agi * charityCap) : charitableContribs;
  const medicalAmount = Math.max(0, medicalExpenses - MEDICAL_AGI_FLOOR * agi);

  const belowLineItemized = saltAmount + miAmount + charityAmount + medicalAmount;
  const useItemized = belowLineItemized > standardDeduction;
  const belowLineDeduction = useItemized ? belowLineItemized : standardDeduction;
  const deductionAmount = aboveLine + belowLineDeduction;
  const deductionType: 'standard' | 'itemized' = useItemized ? 'itemized' : 'standard';

  const deductionBreakdown: DeductionBreakdown = {
    salt: stateLocalTax,
    salt_cap_applied: saltAmount,
    mortgage_interest: miAmount,
    charity: charityAmount,
    medical: medicalAmount,
    ira: iraDeduction,
    above_the_line: aboveLine,
    total_itemized: belowLineItemized,
  };

  // ── Taxable Income ────────────────────────────────────────────────────────
  // Deductions absorb ordinary income first; any excess shelters preferential
  // income (IRC §1(h)), which matters in low-ordinary-income early-retirement years.
  const ordinaryAfter = ordinaryBase - deductionAmount;
  const ordinaryIncome = Math.max(0, ordinaryAfter);
  const preferentialIncome = Math.max(0, preferentialBase + Math.min(0, ordinaryAfter));
  const taxableIncome = ordinaryIncome + preferentialIncome;

  // ── Federal Ordinary Income Tax ───────────────────────────────────────────
  const fedBrackets = rules.federal.brackets[fs] ?? [];
  const { total: federalTax, breakdown: federalBracketBreakdown } = applyBrackets(ordinaryIncome, fedBrackets);

  // ── Capital Gains Tax (stacks on top of ordinary income) ──────────────────
  const cgBrackets = rules.federal.capital_gains[fs] ?? [];
  let capitalGainsTax = 0;
  const capitalGainsBracketBreakdown: BracketBreakdown[] = [];
  if (preferentialIncome > 0 && cgBrackets.length > 0) {
    const sorted = [...cgBrackets].sort((a, b) => a.floor - b.floor);
    let cgRemaining = preferentialIncome;
    let cgBase = ordinaryIncome;
    for (const b of sorted) {
      if (cgRemaining <= 0) break;
      const top = b.ceiling ?? Infinity;
      if (cgBase >= top) continue;
      const available = top - Math.max(cgBase, b.floor);
      const taxable = Math.min(cgRemaining, available);
      if (taxable <= 0) continue;
      const tax = taxable * b.rate;
      capitalGainsTax += tax;
      capitalGainsBracketBreakdown.push({
        bracket: b.ceiling != null
          ? `$${NUMBER.format(b.floor)} – $${NUMBER.format(b.ceiling)}`
          : `$${NUMBER.format(b.floor)}+`,
        rate: b.rate,
        income: taxable,
        tax,
      });
      cgBase = Math.max(cgBase, b.floor) + taxable;
      cgRemaining -= taxable;
    }
  }

  // ── Credits ────────────────────────────────────────────────────────────────
  const credits: Record<string, number> = {};
  const numChildren = num('num_children');
  if (numChildren > 0) {
    const ctc = rules.federal.credits.child_tax_credit;
    let ctcAmount = numChildren * ctc.amount_per_child;
    if (ctc.phase_out[fs]) {
      const po = ctc.phase_out[fs]!;
      if (phaseOutMagi > po.threshold) {
        // $50 for each $1,000 (or part of $1,000) over the threshold, for the whole credit (IRC §24(b)).
        const reduction = Math.ceil((phaseOutMagi - po.threshold) / 1000) * po.rate_per_1000;
        ctcAmount = Math.max(0, ctcAmount - reduction);
      }
    }
    credits['child_tax_credit'] = Math.min(ctcAmount, federalTax + capitalGainsTax);
  }
  const totalCredits = Object.values(credits).reduce((a, b) => a + b, 0);
  const netFederalTax = Math.max(0, federalTax + capitalGainsTax - totalCredits);

  // ── Surtaxes ───────────────────────────────────────────────────────────────
  const surtaxes: Record<string, number> = {};
  const niitRules = rules.federal.surtaxes.niit;
  const niitThreshold = niitRules.threshold[fs] ?? Infinity;
  const netInvestmentIncome = Math.max(0, investmentIncome + shortTermCapGains + capitalGains + qualifiedDividends + rentalIncome - capLossDeduction);
  if (phaseOutMagi > niitThreshold && netInvestmentIncome > 0) {
    surtaxes['niit'] = Math.min(netInvestmentIncome, phaseOutMagi - niitThreshold) * niitRules.rate;
  }

  // ── AMT Warning ────────────────────────────────────────────────────────────
  const warnings: string[] = [];
  const amtTriggers = rules.federal.warnings.amt.trigger_if_any_present;
  if (amtTriggers.some(id => scenario[id] === true || Number(scenario[id]) > 0)) {
    warnings.push('AMT may apply — consult a tax professional.');
  }

  // ── State Tax ──────────────────────────────────────────────────────────────
  const stateCode = (scenario['state'] as string) ?? 'none';
  let stateTax = 0;
  let subJurisdictionTax = 0;
  let stateBase = taxableIncome;

  if (stateCode !== 'none' && rules.states[stateCode]) {
    const stateRules = rules.states[stateCode];

    // Most income-tax states exempt Social Security; many exclude retirement income.
    if (stateRules.social_security_exempt !== false) stateBase -= taxableSS;
    const rx = stateRules.retirement_exclusion;
    if (rx && retirementIncome > 0) {
      if (rx.full) {
        stateBase -= retirementIncome;
      } else if (rx.tiers?.length) {
        const perPerson = (a: number): number => {
          let amt = 0;
          for (const t of rx.tiers!) if (a >= t.min_age) amt = Math.max(amt, t.amount_per_person);
          return amt;
        };
        let cap = perPerson(age);
        if (fs === 'married_filing_jointly' && spouseAge > 0) cap += perPerson(spouseAge);
        if (rx.income_cap == null || agi <= rx.income_cap) {
          stateBase -= Math.min(retirementIncome, cap);
        }
      }
    }
    stateBase = Math.max(0, stateBase);

    if (stateRules.flat_rate != null) {
      stateTax = stateBase * stateRules.flat_rate;
    } else if (stateRules.brackets) {
      const sb = stateRules.brackets[fs] ?? stateRules.brackets['single'] ?? [];
      stateTax = applyBrackets(stateBase, sb).total;
    }

    if (stateRules.sub_jurisdictions) {
      const selectedSub = (scenario['sub_jurisdiction'] as string) ?? 'none';
      for (const [key, subJuris] of Object.entries(stateRules.sub_jurisdictions)) {
        if (selectedSub === key) {
          const subBrackets = subJuris.brackets[fs] ?? subJuris.brackets['single'] ?? [];
          subJurisdictionTax += applyBrackets(stateBase, subBrackets).total;
        }
      }
    }
  }

  // ── Totals ─────────────────────────────────────────────────────────────────
  const totalSurtaxes = Object.values(surtaxes).reduce((a, b) => a + b, 0);
  const totalTax = netFederalTax + totalSurtaxes + seTax + stateTax + subJurisdictionTax;
  const effectiveFederalRate = grossIncome > 0 ? netFederalTax / grossIncome : 0;
  const effectiveTotalRate = grossIncome > 0 ? totalTax / grossIncome : 0;
  const mr = fedBrackets.length > 0 ? marginalRate(ordinaryIncome, fedBrackets) : 0;

  // ── Withholding ───────────────────────────────────────────────────────────
  const federalWithheld = num('federal_withheld');
  const stateWithheld = num('state_withheld');
  const federalOwed = netFederalTax + totalSurtaxes + seTax - federalWithheld;
  const stateOwed = stateTax + subJurisdictionTax - stateWithheld;

  return {
    grossIncome,
    agi,
    magi,
    netCapitalGain: netCapital,
    capitalLossDeduction: capLossDeduction,
    capitalLossCarryforward: capLossCarryforward,
    untaxedSocialSecurity: untaxedSS,
    taxableIncome,
    ordinaryTaxableIncome: ordinaryIncome,
    taxableSocialSecurity: taxableSS,
    stateTaxableIncome: stateBase,
    deductionType,
    deductionAmount,
    standardDeduction,
    deductionBreakdown,
    federalTax: netFederalTax,
    federalBracketBreakdown,
    capitalGainsTax,
    capitalGainsBracketBreakdown,
    credits,
    surtaxes,
    warnings,
    stateTax,
    subJurisdictionTax,
    totalTax,
    effectiveFederalRate,
    effectiveTotalRate,
    marginalRate: mr,
    seTax,
    federalWithheld,
    stateWithheld,
    federalOwed,
    stateOwed,
  };
}


// ─── Optimization Suggestions ─────────────────────────────────────────────────

export interface Suggestion {
  action: string;   // short label, e.g. "Max Your IRA"
  text: string;     // one-sentence explanation
  saving: number;   // estimated dollar saving — 0 = informational
}

export function generateSuggestions(rules: TaxRules, scenario: ScenarioInputs, result: TaxResult): Suggestion[] {
  const suggestions: Suggestion[] = [];
  const fs = getFilingStatus(scenario);
  const bd = result.deductionBreakdown;
  const stdDed = result.standardDeduction;

  // ── IRA headroom ─────────────────────────────────────────────────────────
  const age = Number(scenario['age'] ?? 0);
  const iraRules = rules.federal.ira;
  const iraLimit = age >= 50 ? iraRules.limit_50_plus : iraRules.limit;
  const iraContrib = Number(scenario['ira_contribution'] ?? 0);
  const iraHeadroom = iraLimit - iraContrib;
  if (iraHeadroom > 0 && result.marginalRate > 0) {
    const saving = Math.round(iraHeadroom * result.marginalRate);
    suggestions.push({
      action: 'Max Your IRA',
      saving,
      text: `Add $${NUMBER.format(iraHeadroom)} more to your traditional IRA to save ~$${NUMBER.format(saving)} at your ${(result.marginalRate * 100).toFixed(0)}% rate.`,
    });
  }

  // ── Bracket drop — if top bracket income is small, it's worth shifting ───
  const topBracket = result.federalBracketBreakdown[result.federalBracketBreakdown.length - 1];
  const prevBracket = result.federalBracketBreakdown[result.federalBracketBreakdown.length - 2];
  if (topBracket && prevBracket && topBracket.income > 0 && topBracket.income <= 25000) {
    const rateDiff = topBracket.rate - prevBracket.rate;
    const saving = Math.round(topBracket.income * rateDiff);
    suggestions.push({
      action: 'Drop a Tax Bracket',
      saving,
      text: `Only $${NUMBER.format(topBracket.income)} sits in your top ${(topBracket.rate * 100).toFixed(0)}% bracket. Shift it via pre-tax contributions to save ~$${NUMBER.format(saving)} — the ${(rateDiff * 100).toFixed(0)}pt rate difference makes this worthwhile.`,
    });
  }

  // ── Itemization tipping point ─────────────────────────────────────────────
  const itemized = bd.total_itemized ?? 0;
  if (result.deductionType === 'standard') {
    const gap = stdDed - itemized;
    if (gap > 0 && gap < stdDed * 0.5 && itemized > 0) {
      const saving = Math.round(gap * result.marginalRate);
      suggestions.push({
        action: 'Tip Into Itemizing',
        saving,
        text: `You're $${NUMBER.format(Math.round(gap))} short of beating your $${NUMBER.format(stdDed)} standard deduction. Bundle charitable gifts or prepay deductibles to unlock ~$${NUMBER.format(saving)} in savings.`,
      });
    }
  } else {
    const extra = itemized - stdDed;
    const saving = Math.round(extra * result.marginalRate);
    if (saving > 0) {
      suggestions.push({
        action: 'Itemizing Wins',
        saving,
        text: `Your itemized deductions beat the standard deduction by $${NUMBER.format(extra)}, saving $${NUMBER.format(saving)} in federal tax. Look for more deductible expenses to widen the gap.`,
      });
    }
  }

  // ── Capital gains tier — stay in current rate or manage headroom ──────────
  const cgBrackets = [...(rules.federal.capital_gains[fs] ?? [])].sort((a, b) => a.floor - b.floor);
  const currentCgRate = result.capitalGainsBracketBreakdown[result.capitalGainsBracketBreakdown.length - 1]?.rate ?? 0;
  for (const b of cgBrackets) {
    // Capital-gain rates step up with taxable income, not MAGI.
    if (b.rate > currentCgRate && b.floor > result.taxableIncome) {
      const headroom = b.floor - result.taxableIncome;
      if (headroom <= 40000) {
        const saving = Math.round(Math.min(headroom, Number(scenario['capital_gains'] ?? 0) + Number(scenario['qualified_dividends'] ?? 0)) * (b.rate - currentCgRate));
        suggestions.push({
          action: 'CG Rate Headroom',
          saving,
          text: `$${NUMBER.format(Math.round(headroom))} before the ${(b.rate * 100).toFixed(0)}% capital gains rate kicks in. Harvest losses or defer income to stay in the ${(currentCgRate * 100).toFixed(0)}% tier.`,
        });
      }
      break;
    }
  }

  // ── NIIT — already paying it or dangerously close ─────────────────────────
  const niitRules = rules.federal.surtaxes.niit;
  const niitThreshold = niitRules.threshold[fs] ?? Infinity;
  const niitPaid = result.surtaxes['niit'] ?? 0;
  if (niitPaid > 0) {
    suggestions.push({
      action: 'Reduce NIIT',
      saving: Math.round(niitPaid),
      text: `You owe $${NUMBER.format(Math.round(niitPaid))} in NIIT. Tax-exempt bonds, deferring investment income, or increasing deductions to bring MAGI under $${NUMBER.format(niitThreshold)} can eliminate it.`,
    });
  } else if (isFinite(niitThreshold)) {
    const headroom = niitThreshold - result.agi;
    if (headroom > 0 && headroom < 25000) {
      const investIncome = Number(scenario['investment_income'] ?? 0) + Number(scenario['capital_gains'] ?? 0)
                         + Number(scenario['qualified_dividends'] ?? 0) + Number(scenario['rental_income'] ?? 0);
      const saving = Math.round(Math.min(investIncome, headroom) * niitRules.rate);
      suggestions.push({
        action: 'Watch NIIT Threshold',
        saving,
        text: `MAGI is $${NUMBER.format(Math.round(headroom))} from triggering NIIT. A modest income shift or extra deduction keeps you clear and saves up to $${NUMBER.format(saving)}.`,
      });
    }
  }

  // Sort by estimated dollar saving — highest ROI first
  suggestions.sort((a, b) => b.saving - a.saving);
  return suggestions;
}
