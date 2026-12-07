import type { ProjectionParams, ProjectionResult } from '../types';
import { mulberry32, normalSample, quantile } from './random';

export function projectPortfolio(p: ProjectionParams, seed = 20260702): ProjectionResult {
  const nMonths = Math.max(1, Math.round(p.horizonYears * 12));
  const nPaths = p.paths ?? 5000;
  const mMonth = p.mu / 12;
  const sMonth = p.sigma / Math.sqrt(12);
  const contrib = Math.max(0, p.monthlyContribution);

  const months = Array.from({ length: nMonths + 1 }, (_, i) => i);

  // Deterministic path (compound at expected return; contributions end-of-month)
  const det: number[] = new Array(nMonths + 1);
  det[0] = p.initialAmount;
  for (let t = 1; t <= nMonths; t++) {
    det[t] = det[t - 1] * (1 + mMonth) + contrib;
  }

  // Monte Carlo paths
  const rng = mulberry32(seed);
  // Store full paths compactly: [nPaths][nMonths+1]
  const paths: Float64Array[] = new Array(nPaths);
  for (let k = 0; k < nPaths; k++) {
    const path = new Float64Array(nMonths + 1);
    path[0] = p.initialAmount;
    for (let t = 1; t <= nMonths; t++) {
      const r = normalSample(mMonth, sMonth, rng);
      path[t] = path[t - 1] * (1 + r) + contrib;
    }
    paths[k] = path;
  }

  // Percentile bands
  const p10 = new Array<number>(nMonths + 1);
  const p50 = new Array<number>(nMonths + 1);
  const p90 = new Array<number>(nMonths + 1);
  const col = new Array<number>(nPaths);
  for (let t = 0; t <= nMonths; t++) {
    for (let k = 0; k < nPaths; k++) col[k] = paths[k][t];
    col.sort((a, b) => a - b);
    p10[t] = quantile(col, 0.1);
    p50[t] = quantile(col, 0.5);
    p90[t] = quantile(col, 0.9);
  }

  const totalContributed = p.initialAmount + contrib * nMonths;

  return {
    months,
    deterministic: det,
    p10,
    p50,
    p90,
    finalStats: {
      p10: p10[nMonths],
      p50: p50[nMonths],
      p90: p90[nMonths],
      expected: det[nMonths],
      totalContributed
    }
  };
}

export function formatCurrency(v: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0
  }).format(v);
}

export function formatPercent(v: number, digits = 2): string {
  return `${(v * 100).toFixed(digits)}%`;
}
