import type { TaxRules } from '../tax-core/types/taxRules';
import type { ConversionStrategy, ScenarioInputs } from '../types/scenario';
import type { SimulationPath } from '../types/path';
import type { YearState } from '../types/yearState';
import { currentIncomeLimit, MEDICARE_AGE } from './healthPremium';
import { HEIR_TAX_RATE, simulatePath } from './simulatePath';

/** Oldest age the what-if charts cover. */
export const WHATIF_LAST_AGE = 105;

/** Everything the what-if sliders control. */
export interface WhatIfLevers {
  /** Converted each year until everyone is on Medicare. */
  before: number;
  /** Converted each year after that. */
  after: number;
  startAge: number;
  endAge: number;
  /** Trim conversions that would cross the health-subsidy limit. */
  keepSubsidy: boolean;
  /** Age the money has to last to, and at which results are compared. */
  liveUntil: number;
  /** Primary's age in the spouse's last year of life; 0 = the spouse lives as long. Couples only. */
  spouseUntil: number;
  /** Income tax rate on whatever is left in pre-tax accounts. */
  heirTaxRate: number;
  annualSpending: number;
  /**
   * Yearly growth of pre-tax and Roth money alike. A higher Roth return would
   * make every conversion look good for reasons unrelated to tax.
   */
  growth: number;
  /** MAGI this year before converting; 0 = as the plan works it out. */
  baselineMagi: number;
}

/** One line of the explanation of a gain. Positive amounts help, negative ones hurt. */
export interface GainPart {
  id: 'taxNow' | 'taxLater' | 'health' | 'irmaa' | 'heirs' | 'other';
  /** Today's dollars as they are paid or saved. */
  paid: number;
  /** The same money at the chosen lifespan, with the growth it would have earned. */
  effect: number;
}

/** Outcome of one conversion plan against not converting. */
export interface WhatIfOutcome {
  path: SimulationPath;
  /** Today's-dollar advantage over not converting if life ends at each age. */
  advantage: AgePoint[];
  /** Advantage at the chosen lifespan. */
  gain: number;
  /** Age from which converting stays ahead, or null if it never does by the chosen lifespan. */
  paybackAge: number | null;
  /** Lifetime differences from not converting, today's dollars, to the chosen lifespan. */
  extraTax: number;
  extraHealth: number;
  extraIrmaa: number;
  extraRmd: number;
  /** What the gain is made of; the effects add up to `gain`. */
  parts: GainPart[];
}

/** A value at an age. */
export interface AgePoint { age: number; value: number }
/** One tested amount on the sweet-spot curve. */
export interface AmountPoint { amount: number; gain: number }
/** Which slider the sweet-spot curve varies. */
export type Phase = 'before' | 'after';

/** A ready-made plan to compare the sliders with. */
export interface WhatIfOption {
  id: 'wait' | 'under' | 'over' | 'best';
  levers: WhatIfLevers;
  gain: number;
  paybackAge: number | null;
  extraTax: number;
  extraHealth: number;
  extraIrmaa: number;
  advantage: AgePoint[];
  /** Actually converted in the first year, after any trimming. */
  firstConversion: number;
}

/** Result of the background search. */
export interface WhatIfSearch {
  curve: AmountPoint[];
  best: AmountPoint;
  options: WhatIfOption[];
}

/**
 * Primary's age in the first year nobody in the household is waiting for Medicare.
 * @param s Scenario.
 * @returns Age, or the current age when that is already the case.
 */
export function medicareSwitchAge(s: ScenarioInputs): number {
  const wait = [s.currentAge, s.spouseAge].filter(a => a > 0).map(a => MEDICARE_AGE - a);
  return s.currentAge + Math.max(0, ...wait);
}

/**
 * The sliders as a strategy the rest of the app understands.
 * @param l Slider values.
 * @param switchAge First age of the "after Medicare" amount.
 * @returns A fixed-dollar strategy; the later amount is stored as per-age amounts.
 */
export function leversToStrategy(l: WhatIfLevers, switchAge: number): ConversionStrategy {
  if (l.before <= 0 && l.after <= 0) return { mode: 'none' };
  const perAgeOverride: Record<number, number> = {};
  if (l.after !== l.before) {
    for (let a = Math.max(l.startAge, switchAge); a <= l.endAge; a++) perAgeOverride[a] = l.after;
  }
  return {
    mode: 'fixed-annual', amount: l.before, startAge: l.startAge, endAge: l.endAge,
    perAgeOverride, keepSubsidy: l.keepSubsidy,
  };
}

/**
 * Slider positions that reproduce the saved plan as closely as two amounts can.
 * @param base Scenario from the profile.
 * @param path The saved plan, already simulated.
 * @param rmdAge First RMD age, used to end the window when nothing is planned.
 * @returns Starting slider values.
 */
export function leversFromPlan(base: ScenarioInputs, path: SimulationPath, rmdAge: number): WhatIfLevers {
  const switchAge = medicareSwitchAge(base);
  const converting = path.years.filter(y => y.conversion > 1);
  const s = base.strategy;
  const shared = {
    liveUntil: Math.min(WHATIF_LAST_AGE, Math.max(base.planUntilAge, base.currentAge + 1)),
    spouseUntil: 0,
    heirTaxRate: HEIR_TAX_RATE,
    annualSpending: base.annualSpending,
    growth: base.returnTaxDeferred,
    baselineMagi: base.baselineMagi ?? 0,
  };
  if (s.mode === 'fixed-annual') {
    // One amount before Medicare and one after: read them back exactly.
    const amountAt = (a: number): number => s.perAgeOverride?.[a] ?? s.amount;
    const ages = Array.from({ length: Math.max(0, s.endAge - s.startAge + 1) }, (_, i) => s.startAge + i).filter(a => a >= base.currentAge);
    const early = new Set(ages.filter(a => a < switchAge).map(amountAt));
    const late = new Set(ages.filter(a => a >= switchAge).map(amountAt));
    if (ages.length && early.size <= 1 && late.size <= 1) {
      return {
        ...shared, before: [...early][0] ?? 0, after: [...late][0] ?? 0,
        startAge: early.size ? ages[0] : base.currentAge, endAge: s.endAge, keepSubsidy: s.keepSubsidy === true,
      };
    }
  }
  const average = (ys: YearState[]): number =>
    ys.length ? Math.round(ys.reduce((t, y) => t + y.conversion, 0) / ys.length / 1000) * 1000 : 0;
  const early = converting.filter(y => y.age < switchAge);
  const late = converting.filter(y => y.age >= switchAge);
  const fallbackEnd = Math.max(base.currentAge, rmdAge - 1);
  return {
    before: average(early),
    after: average(late),
    // A window that opens after Medicare starts is the same as converting nothing before it.
    startAge: early.length ? early[0].age : base.currentAge,
    endAge: converting.length ? converting[converting.length - 1].age : fallbackEnd,
    // Only matters when something is converted before Medicare; otherwise leave the limit visible on the curve.
    keepSubsidy: early.length > 0 && (s.mode === 'fill-bracket' ? s.keepSubsidy !== false : s.mode === 'fixed-annual' && s.keepSubsidy === true),
    ...shared,
  };
}

/** Whether the sliders have the spouse dying before the chosen lifespan. */
export function spouseDies(base: ScenarioInputs, l: WhatIfLevers): boolean {
  return base.spouseAge > 0 && l.spouseUntil >= base.currentAge && l.spouseUntil < l.liveUntil;
}

/**
 * Apply the sliders to the profile's scenario.
 * @param base Scenario from the profile.
 * @param l Slider values.
 * @param strategy Conversion plan to run.
 * @returns A new scenario that runs to the last charted age.
 */
export function whatIfScenario(base: ScenarioInputs, l: WhatIfLevers, strategy: ConversionStrategy): ScenarioInputs {
  return {
    ...base,
    strategy,
    planUntilAge: Math.max(WHATIF_LAST_AGE, base.currentAge),
    annualSpending: l.annualSpending,
    returnTaxDeferred: l.growth,
    returnTaxFree: l.growth,
    // The taxable account keeps its distance from the pre-tax return set in the profile.
    returnTaxable: base.returnTaxable + l.growth - base.returnTaxDeferred,
    baselineMagi: l.baselineMagi || undefined,
    spouseDeathAge: spouseDies(base, l) ? base.spouseAge + l.spouseUntil - base.currentAge : undefined,
  };
}

/** Simulate the sliders' world with no conversions. */
export function runBaseline(base: ScenarioInputs, l: WhatIfLevers, rules: TaxRules, startYear: number): SimulationPath {
  return simulatePath(whatIfScenario(base, l, { mode: 'none' }), rules, { startYear });
}

/** Today's-dollar value left at the end of each year, after heirs' tax and less any unpaid spending. */
function worthByYear(path: SimulationPath, heirTaxRate: number): number[] {
  let unmet = 0;
  return path.years.map(y => {
    unmet += y.spendingShortfall / y.inflationFactor;
    const net = y.close.taxDeferred * (1 - heirTaxRate) + y.close.taxFree + y.close.taxable;
    return net / y.inflationFactor - unmet;
  });
}

/**
 * Split a gain into its causes. Every dollar paid earlier also loses the growth
 * it would have earned until the chosen lifespan.
 * @param path Plan with conversions.
 * @param none The same years without them.
 * @param last Index of the final year counted.
 * @param l Slider values.
 * @param gain Total to explain; what the causes do not cover is returned as `other`.
 * @returns The non-zero parts, in reading order.
 */
function explainGain(path: SimulationPath, none: SimulationPath, last: number, l: WhatIfLevers, gain: number): GainPart[] {
  const end = path.years[last].inflationFactor;
  const total = (id: GainPart['id'], f: (y: YearState) => number, counts: (y: YearState) => boolean = () => true): GainPart => {
    let paid = 0;
    let effect = 0;
    for (let i = 0; i <= last; i++) {
      const y = path.years[i];
      if (!counts(y)) continue;
      const saved = f(none.years[i]) - f(y);
      paid += saved / y.inflationFactor;
      effect += (saved * Math.pow(1 + l.growth, last - i + 1)) / end;
    }
    return { id, paid, effect };
  };
  const tax = (y: YearState): number => y.federalTax + y.stateTax;
  const converts = (y: YearState): boolean => y.conversion > 1;
  const heirs = ((none.years[last].close.taxDeferred - path.years[last].close.taxDeferred) * l.heirTaxRate) / end;
  const parts: GainPart[] = [
    total('taxNow', tax, converts),
    total('health', y => y.healthPremium),
    total('taxLater', tax, y => !converts(y)),
    total('irmaa', y => y.irmaaPartB + y.irmaaPartD),
    { id: 'heirs', paid: heirs, effect: heirs },
  ];
  // Accounts growing at different rates, or spending that could not be paid.
  const other = gain - parts.reduce((t, p) => t + p.effect, 0);
  parts.push({ id: 'other', paid: 0, effect: other });
  return parts.filter(p => Math.abs(p.effect) >= 500 || Math.abs(p.paid) >= 500);
}

/**
 * Score a conversion plan against not converting.
 * @param base Scenario from the profile.
 * @param l Slider values.
 * @param none Result of `runBaseline` for the same sliders.
 * @param rules Tax rules.
 * @param startYear Calendar year of the current ages.
 * @param strategy Plan to score; the sliders' own plan when omitted.
 * @returns Advantage by age, payback age and lifetime differences.
 */
export function evaluate(
  base: ScenarioInputs, l: WhatIfLevers, none: SimulationPath, rules: TaxRules, startYear: number,
  strategy: ConversionStrategy = leversToStrategy(l, medicareSwitchAge(base)),
): WhatIfOutcome {
  const path = simulatePath(whatIfScenario(base, l, strategy), rules, { startYear });
  const mine = worthByYear(path, l.heirTaxRate);
  const theirs = worthByYear(none, l.heirTaxRate);
  const advantage = path.years.map((y, i) => ({ age: y.age, value: mine[i] - theirs[i] }));
  const last = Math.max(0, Math.min(advantage.length - 1, l.liveUntil - base.currentAge));

  let paybackAge: number | null = null;
  const converts = path.years.slice(0, last + 1).some(y => y.conversion > 1);
  for (let i = last; converts && i >= 0 && advantage[i].value > 1; i--) paybackAge = advantage[i].age;

  const extra = (f: (y: YearState) => number): number => {
    let t = 0;
    for (let i = 0; i <= last; i++) t += (f(path.years[i]) - f(none.years[i])) / path.years[i].inflationFactor;
    return t;
  };
  return {
    path, advantage, gain: advantage[last].value, paybackAge,
    extraTax: extra(y => y.federalTax + y.stateTax),
    extraHealth: extra(y => y.healthPremium),
    extraIrmaa: extra(y => y.irmaaPartB + y.irmaaPartD),
    extraRmd: extra(y => y.rmd),
    parts: explainGain(path, none, last, l, advantage[last].value),
  };
}

/** Largest amount worth testing: enough to empty the pre-tax accounts within the window. */
export function sweepMax(base: ScenarioInputs, l: WhatIfLevers, phase: Phase): number {
  const switchAge = medicareSwitchAge(base);
  const years = phase === 'before'
    ? Math.min(l.endAge + 1, switchAge) - l.startAge
    : l.endAge + 1 - Math.max(l.startAge, switchAge);
  const enough = (1.6 * base.taxDeferred) / Math.max(1, years);
  // Keep the subsidy limit easy to see: twice the limit is already far past it.
  const limit = currentIncomeLimit(base);
  const raw = phase === 'before' && limit ? Math.min(enough, limit * 2) : enough;
  return Math.min(500_000, Math.max(60_000, Math.ceil(raw / 20_000) * 20_000));
}

/**
 * Highest gain on a curve. Near-ties go to the smaller amount: there is no
 * point converting more for a rounding error.
 */
function peak(points: AmountPoint[]): AmountPoint {
  const top = Math.max(...points.map(p => p.gain));
  return points.find(p => p.gain >= top - Math.max(250, Math.abs(top) * 0.005)) ?? points[0];
}

/**
 * Largest conversion this year that keeps the health subsidy. Smaller than the
 * plain gap to the limit, because selling investments to pay the conversion's
 * tax adds income of its own.
 * @param base Scenario from the profile.
 * @param l Slider values.
 * @param rules Tax rules.
 * @param startYear Calendar year of the current ages.
 * @returns Dollars; 0 when no subsidy applies or income is already over the limit.
 */
export function subsidyRoom(base: ScenarioInputs, l: WhatIfLevers, rules: TaxRules, startYear: number): number {
  const age = base.currentAge;
  const strategy: ConversionStrategy = { mode: 'fixed-annual', amount: base.taxDeferred, startAge: age, endAge: age, keepSubsidy: true };
  const y = simulatePath({ ...whatIfScenario(base, l, strategy), planUntilAge: age }, rules, { startYear }).years[0];
  return y.subsidyLimit > 0 && y.marketplaceMagi <= y.subsidyLimit ? y.conversion : 0;
}

/**
 * Draw the sweet-spot curve for one slider and score the ready-made plans.
 * @param base Scenario from the profile.
 * @param l Slider values.
 * @param rules Tax rules.
 * @param startYear Calendar year of the current ages.
 * @param phase Slider the curve varies.
 * @returns Curve, its best point and the plans to compare.
 */
export function search(base: ScenarioInputs, l: WhatIfLevers, rules: TaxRules, startYear: number, phase: Phase): WhatIfSearch {
  const switchAge = medicareSwitchAge(base);
  const none = runBaseline(base, l, rules, startYear);
  const first = none.years[0];
  const hasBefore = switchAge > base.currentAge;
  const hasSubsidy = hasBefore && first.subsidyLimit > 0 && first.marketplaceMagi < first.subsidyLimit;
  const room = hasSubsidy ? subsidyRoom(base, l, rules, startYear) : 0;

  const cache = new Map<string, WhatIfOutcome>();
  const run = (lv: WhatIfLevers): WhatIfOutcome => {
    const key = [lv.before, lv.after, lv.startAge, lv.endAge, lv.keepSubsidy].join();
    const hit = cache.get(key);
    if (hit) return hit;
    const out = evaluate(base, lv, none, rules, startYear);
    cache.set(key, out);
    return out;
  };

  /** Test evenly spaced amounts, then look closer around the best one. */
  const sweep = (lv: WhatIfLevers, which: Phase, steps: number, min = 0): AmountPoint[] => {
    const max = Math.max(sweepMax(base, lv, which), min + 20_000);
    const amounts = new Set<number>();
    for (let i = 0; i <= steps; i++) amounts.add(Math.round((min + ((max - min) * i) / steps) / 500) * 500);
    if (which === 'before' && room > 0) {
      for (const a of [room * 0.9, room * 0.98, room + 500]) if (a >= min && a <= max) amounts.add(Math.round(a / 500) * 500);
    }
    const score = (a: number): AmountPoint => ({ amount: a, gain: run({ ...lv, [which]: a }).gain });
    const pts = [...amounts].map(score).sort((a, b) => a.amount - b.amount);
    const i = pts.indexOf(peak(pts));
    const lo = pts[Math.max(0, i - 1)].amount;
    const hi = pts[Math.min(pts.length - 1, i + 1)].amount;
    for (let k = 1; k < 6; k++) {
      const a = Math.round((lo + ((hi - lo) * k) / 6) / 500) * 500;
      if (!pts.some(p => p.amount === a)) pts.push(score(a));
    }
    return pts.sort((a, b) => a.amount - b.amount);
  };

  const curve = sweep(l, phase, 24);
  const option = (id: WhatIfOption['id'], lv: WhatIfLevers): WhatIfOption => {
    const { gain, paybackAge, extraTax, extraHealth, extraIrmaa, advantage, path } = run(lv);
    return { id, levers: lv, gain, paybackAge, extraTax, extraHealth, extraIrmaa, advantage, firstConversion: path.years[0].conversion };
  };
  const open: WhatIfLevers = { ...l, startAge: base.currentAge, endAge: Math.max(l.endAge, base.currentAge) };
  const hasAfter = open.endAge >= switchAge;
  const bestAfter = (lv: WhatIfLevers): WhatIfLevers => (hasAfter ? { ...lv, after: peak(sweep(lv, 'after', 10)).amount } : lv);

  const options: WhatIfOption[] = [];
  if (hasBefore) options.push(option('wait', bestAfter({ ...open, before: 0, keepSubsidy: false })));
  if (hasSubsidy) {
    // Ask for a little more than fits today: the limit rises each year, and the excess is trimmed.
    const under = bestAfter({ ...open, before: Math.ceil((room * 1.25) / 500) * 500, keepSubsidy: true });
    const tries = [0.25, 0.5, 0.75, 1, 1.25].map(share => {
      const before = Math.ceil((room * share) / 500) * 500;
      return { amount: before, gain: run({ ...under, before }).gain };
    });
    options.push(option('under', { ...under, before: peak(tries).amount }));
    // The limit and income both rise with inflation, so go far enough past it to cross every year.
    const crossing = Math.ceil((room * 1.2 + 500) / 500) * 500;
    const past = bestAfter({ ...open, before: crossing, keepSubsidy: false });
    options.push(option('over', { ...past, before: peak(sweep(past, 'before', 10, crossing)).amount }));
  } else {
    const start = bestAfter({ ...open, keepSubsidy: false });
    options.push(option('best', hasBefore ? { ...start, before: peak(sweep(start, 'before', 10)).amount } : start));
  }
  return { curve, best: peak(curve), options };
}
