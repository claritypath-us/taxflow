import type { Holding } from '../types';

// Single-factor (CAPM-style) covariance approximation using each asset's
// correlation to SPY: ρ_ij ≈ ρ_i · ρ_j (i≠j); ρ_ii = 1.
// Σ_ij = ρ_ij · σ_i · σ_j; diagonal is σ_i^2.
export function buildCovariance(holdings: Holding[]): number[][] {
  const n = holdings.length;
  const S: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const rho = i === j ? 1 : holdings[i].corr_vs_spy * holdings[j].corr_vs_spy;
      S[i][j] = rho * holdings[i].ann_volatility * holdings[j].ann_volatility;
    }
  }
  return S;
}

export function portfolioReturn(w: number[], mu: number[]): number {
  let r = 0;
  for (let i = 0; i < w.length; i++) r += w[i] * mu[i];
  return r;
}

export function portfolioVariance(w: number[], cov: number[][]): number {
  const n = w.length;
  let v = 0;
  for (let i = 0; i < n; i++) {
    const wi = w[i];
    const row = cov[i];
    for (let j = 0; j < n; j++) v += wi * w[j] * row[j];
  }
  return v;
}

export function portfolioVolatility(w: number[], cov: number[][]): number {
  return Math.sqrt(Math.max(0, portfolioVariance(w, cov)));
}
