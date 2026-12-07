// IRS Uniform Lifetime Table (Pub 590-B, effective 2022+).
// Divisor for the year you turn `age`. RMD = prior-year-end balance / divisor.

/** Legacy constant: RMD start age for birth years 1951-1959. */
export const RMD_START_AGE = 73;

const UNIFORM_LIFETIME: Record<number, number> = {
  73: 26.5, 74: 25.5, 75: 24.6, 76: 23.7, 77: 22.9, 78: 22.0, 79: 21.1,
  80: 20.2, 81: 19.4, 82: 18.5, 83: 17.7, 84: 16.8, 85: 16.0, 86: 15.2,
  87: 14.4, 88: 13.7, 89: 12.9, 90: 12.2, 91: 11.5, 92: 10.8, 93: 10.1,
  94: 9.5,  95: 8.9,  96: 8.4,  97: 7.8,  98: 7.3,  99: 6.8, 100: 6.4,
  101: 6.0, 102: 5.6, 103: 5.2, 104: 4.9, 105: 4.6, 106: 4.3, 107: 4.1,
  108: 3.9, 109: 3.7, 110: 3.5, 111: 3.4, 112: 3.3, 113: 3.1, 114: 3.0,
  115: 2.9, 116: 2.8, 117: 2.7, 118: 2.5, 119: 2.3, 120: 2.0,
};

/**
 * RMD start age under SECURE 2.0: 73 for birth years 1951-1959, 75 for 1960+.
 * @param birthYear Calendar birth year of the account owner.
 * @returns Age in the year the first RMD is due.
 */
export function rmdStartAge(birthYear: number): number {
  return birthYear >= 1960 ? 75 : 73;
}

/**
 * Uniform Lifetime Table divisor.
 * @param age Age attained in the distribution year.
 * @param startAge First RMD age (default 73).
 * @returns Divisor, or null before RMDs begin.
 */
export function rmdDivisor(age: number, startAge: number = RMD_START_AGE): number | null {
  if (age < startAge) return null;
  return UNIFORM_LIFETIME[Math.min(Math.max(age, 73), 120)] ?? 2.0;
}

/**
 * Required minimum distribution for a year.
 * @param priorYearEndTaxDeferred Prior year-end pre-tax balance.
 * @param age Age attained this year.
 * @param startAge First RMD age (default 73).
 * @returns RMD in dollars.
 */
export function calcRMD(priorYearEndTaxDeferred: number, age: number, startAge: number = RMD_START_AGE): number {
  const div = rmdDivisor(age, startAge);
  if (div == null || priorYearEndTaxDeferred <= 0) return 0;
  return priorYearEndTaxDeferred / div;
}
