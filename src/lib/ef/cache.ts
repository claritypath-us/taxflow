import yaml from 'js-yaml';
const base = import.meta.env.BASE_URL.replace(/\/$/, '');
import type { Holding, HoldingsCache, ResolvedTickers } from './types';

let cached: Holding[] | null = null;

export async function loadHoldingsCache(): Promise<Holding[]> {
  if (cached) return cached;
  const res = await fetch(`${base}/data/holdings_cache.yml`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Failed to load holdings cache: ${res.status}`);
  const text = await res.text();
  const parsed = yaml.load(text) as HoldingsCache | undefined;
  if (!parsed?.holdings || !Array.isArray(parsed.holdings)) {
    throw new Error('Invalid holdings cache format: missing "holdings" list');
  }
  cached = parsed.holdings;
  return cached;
}

export function resetCache() {
  cached = null;
}

export function parseTickerInput(raw: string): string[] {
  return raw
    .split(/[,\s]+/)
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t.length > 0);
}

export function resolveTickers(raw: string, cache: Holding[]): ResolvedTickers {
  const requested = parseTickerInput(raw);
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const found: Holding[] = [];
  const missing: string[] = [];
  const byUpper = new Map(cache.map((h) => [h.yahoo_symbol.toUpperCase(), h]));
  for (const sym of requested) {
    if (seen.has(sym)) {
      duplicates.push(sym);
      continue;
    }
    seen.add(sym);
    const h = byUpper.get(sym);
    if (h) found.push(h);
    else missing.push(sym);
  }
  return { found, missing, duplicates };
}
