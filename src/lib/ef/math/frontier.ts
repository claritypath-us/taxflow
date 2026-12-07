import type { FrontierPoint, Holding } from '../types';
import { buildCovariance, portfolioReturn, portfolioVolatility } from './covariance';
import { dirichletSample, mulberry32 } from './random';

export interface FrontierOptions {
  samples?: number;
  riskFreeRate?: number;
  seed?: number;
  concentration?: number;
}

export interface FrontierResult {
  cloud: FrontierPoint[];
  envelope: FrontierPoint[];
  minVol: FrontierPoint;
  maxSharpe: FrontierPoint;
  covariance: number[][];
  mu: number[];
}

export function computeFrontier(
  holdings: Holding[],
  opts: FrontierOptions = {}
): FrontierResult {
  const { samples = 5000, riskFreeRate = 0.0425, seed = 20260702, concentration = 1 } = opts;
  const n = holdings.length;
  if (n === 0) throw new Error('At least one holding is required');

  const mu = holdings.map((h) => h.expected_return);
  const cov = buildCovariance(holdings);
  const rng = mulberry32(seed);
  const cloud: FrontierPoint[] = [];

  // Corner portfolios (single-asset)
  for (let i = 0; i < n; i++) {
    const w = new Array<number>(n).fill(0);
    w[i] = 1;
    const r = mu[i];
    const sigma = Math.sqrt(cov[i][i]);
    cloud.push({ sigma, r, w, sharpe: sharpe(r, sigma, riskFreeRate) });
  }

  // Two-asset mixes at 25/50/75 for extra structure on small portfolios
  if (n <= 6) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        for (const wi of [0.25, 0.5, 0.75]) {
          const w = new Array<number>(n).fill(0);
          w[i] = wi;
          w[j] = 1 - wi;
          const r = portfolioReturn(w, mu);
          const sigma = portfolioVolatility(w, cov);
          cloud.push({ sigma, r, w, sharpe: sharpe(r, sigma, riskFreeRate) });
        }
      }
    }
  }

  // Random long-only weights via Dirichlet
  for (let i = 0; i < samples; i++) {
    const alpha = i % 2 === 0 ? concentration : Math.max(0.35, concentration * 0.5);
    const w = dirichletSample(n, alpha, rng);
    const r = portfolioReturn(w, mu);
    const sigma = portfolioVolatility(w, cov);
    cloud.push({ sigma, r, w, sharpe: sharpe(r, sigma, riskFreeRate) });
  }

  const envelope = paretoEnvelope(cloud);
  const minVol = envelope.reduce((acc, p) => (p.sigma < acc.sigma ? p : acc), envelope[0]);
  const maxSharpe = cloud.reduce((acc, p) => (p.sharpe > acc.sharpe ? p : acc), cloud[0]);

  return { cloud, envelope, minVol, maxSharpe, covariance: cov, mu };
}

export function sharpe(r: number, sigma: number, rf: number): number {
  if (sigma <= 0) return 0;
  return (r - rf) / sigma;
}

// Upper-envelope: sort by sigma ascending, keep points strictly increasing in r.
// Result is the "efficient" subset — no dominated points.
function paretoEnvelope(points: FrontierPoint[]): FrontierPoint[] {
  const sorted = [...points].sort((a, b) => a.sigma - b.sigma || b.r - a.r);
  const out: FrontierPoint[] = [];
  let bestR = -Infinity;
  for (const p of sorted) {
    if (p.r > bestR) {
      out.push(p);
      bestR = p.r;
    }
  }
  return out;
}
