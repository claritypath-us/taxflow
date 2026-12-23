/**
 * Short dollar label, e.g. $1.25M, $84k, −$950.
 * @param n Dollars.
 * @returns Text with a true minus sign.
 */
export function shortUsd(n: number): string {
  const a = Math.abs(n);
  const sign = Math.round(n) < 0 ? '−' : '';
  if (a >= 999_500) return `${sign}$${(a / 1_000_000).toFixed(2)}M`;
  if (a >= 10_000) return `${sign}$${Math.round(a / 1_000)}k`;
  if (a >= 1_000) return `${sign}$${(a / 1_000).toFixed(1).replace('.0', '')}k`;
  return `${sign}$${Math.round(a)}`;
}

/** Short dollar label with a leading plus for gains. */
export function signedUsd(n: number): string {
  return Math.round(n) > 0 ? `+${shortUsd(n)}` : shortUsd(n);
}

/** Whole-dollar label, e.g. $42,000. */
export function fullUsd(n: number): string {
  return `${Math.round(n) < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
}

/** Series colors shared by the what-if charts. Blue is always the user's sliders. */
export const VIZ = {
  you: '#257de0', best: '#008a17', rmd: '#f47230', muted: '#94a3b8', ink: '#0f172a', grid: '#e2e8f0', text: '#475569',
} as const;
