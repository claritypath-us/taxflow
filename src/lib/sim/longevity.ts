import { QX_FEMALE, QX_FIRST_AGE, QX_MALE } from './lifeTable';

/** Which life table to use; 'unspecified' averages the two. */
export type Sex = 'female' | 'male' | 'unspecified';
/** Self-assessed longevity outlook relative to the population. */
export type LongevityOutlook = 'below' | 'average' | 'above';

/** Choices for `Sex` on input screens. */
export const SEX_OPTIONS: Array<{ value: Sex; label: string }> = [
  { value: 'unspecified', label: 'Prefer not to say (average)' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
];
/** Choices for `LongevityOutlook` on input screens. */
export const OUTLOOK_OPTIONS: Array<{ value: LongevityOutlook; label: string }> = [
  { value: 'below', label: 'Below average' },
  { value: 'average', label: 'Average' },
  { value: 'above', label: 'Better than average' },
];

/** Oldest age the analysis models; anyone alive then is counted as dying at it. */
export const MAX_AGE = 105;

/**
 * Multiplier applied to population death rates. A planning assumption, not an
 * actuarial table: healthy non-smokers die at materially lower rates.
 */
const OUTLOOK_FACTOR: Record<LongevityOutlook, number> = { below: 1.5, average: 1, above: 0.7 };

/**
 * One-year death probability.
 * @param age Exact age.
 * @param sex Life table to use.
 * @param outlook Health adjustment.
 * @returns Probability of dying before age + 1.
 */
export function deathProbability(age: number, sex: Sex, outlook: LongevityOutlook): number {
  if (age >= MAX_AGE) return 1;
  const i = Math.max(0, age - QX_FIRST_AGE);
  const at = (table: readonly number[]): number =>
    // Past the published table, death rates keep rising about 6% a year, capped at 50%.
    i < table.length ? table[i] : Math.min(0.5, table[table.length - 1] * Math.pow(1.06, i - table.length + 1));
  const q = sex === 'male' ? at(QX_MALE) : sex === 'female' ? at(QX_FEMALE) : (at(QX_MALE) + at(QX_FEMALE)) / 2;
  return Math.min(1, q * OUTLOOK_FACTOR[outlook]);
}

/** Survival distribution for someone alive today. */
export interface Longevity {
  /** Probability of dying during each age, from the current age to MAX_AGE. */
  deaths: Array<{ age: number; p: number }>;
  /** Age half of people like you reach. */
  median: number;
  /** Age one in four reach. */
  oneInFour: number;
  /** Age one in ten reach. */
  oneInTen: number;
}

/**
 * Life expectancy conditional on having reached `currentAge`.
 * @param currentAge Age today.
 * @param sex Life table to use.
 * @param outlook Health adjustment.
 * @returns Death distribution and survival milestones.
 */
export function longevity(currentAge: number, sex: Sex, outlook: LongevityOutlook): Longevity {
  const deaths: Longevity['deaths'] = [];
  let alive = 1;
  let median = 0;
  let oneInFour = 0;
  let oneInTen = 0;
  for (let age = currentAge; age <= Math.max(currentAge, MAX_AGE); age++) {
    const q = deathProbability(age, sex, outlook);
    deaths.push({ age, p: alive * q });
    alive *= 1 - q;
    if (!median && alive <= 0.5) median = age + 1;
    if (!oneInFour && alive <= 0.25) oneInFour = age + 1;
    if (!oneInTen && alive <= 0.1) oneInTen = age + 1;
  }
  const cap = (a: number): number => Math.min(MAX_AGE, a || MAX_AGE);
  return { deaths, median: cap(median), oneInFour: cap(oneInFour), oneInTen: cap(oneInTen) };
}
