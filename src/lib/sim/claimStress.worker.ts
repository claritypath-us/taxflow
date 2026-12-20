import type { TaxRules } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import { stressClaims, type ClaimAssumptions, type StressRow } from './claimAnalysis';
import type { MonteCarloConfig } from './returns';

/** Request sent to the stress-test worker. */
export interface StressInput {
  base: ScenarioInputs;
  rules: TaxRules;
  assumptions: ClaimAssumptions;
  mc: MonteCarloConfig;
  deathAge: number;
  startYear: number;
}

/** Messages the worker sends back. */
export type StressOutput =
  | { type: 'progress'; pct: number }
  | { type: 'done'; rows: StressRow[] }
  | { type: 'error'; message: string };

const post = (m: StressOutput): void => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<StressInput>) => {
  try {
    const { base, rules, assumptions, mc, deathAge, startYear } = e.data;
    let bucket = -1;
    const rows = stressClaims(base, rules, assumptions, mc, deathAge, startYear, pct => {
      const next = Math.floor(pct * 20);
      if (next !== bucket) { bucket = next; post({ type: 'progress', pct }); }
    });
    post({ type: 'done', rows });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
