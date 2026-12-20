/**
 * Whole dollars with a true minus sign.
 * @param n Amount.
 * @returns e.g. "−$1,200".
 */
export function usd(n: number): string {
  return `${Math.round(n) < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}

/**
 * Compact dollars for axes and bars.
 * @param n Amount.
 * @returns e.g. "$1.2M" or "−$40k".
 */
export function usdShort(n: number): string {
  const v = Math.abs(n);
  const body = v >= 1e6 ? `${+(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`;
  return `${n <= -0.5 ? '−' : ''}$${body}`;
}

/** Categorical colors, assigned in fixed order. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600'] as const;
