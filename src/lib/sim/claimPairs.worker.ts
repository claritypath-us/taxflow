import type { TaxRules } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import { analyzePairs, type ClaimAssumptions, type ClaimPair, type HouseholdHealth } from './claimAnalysis';

/** Request sent to the claim-pair worker. */
export interface PairInput {
  base: ScenarioInputs;
  rules: TaxRules;
  assumptions: ClaimAssumptions;
  health: HouseholdHealth;
  startYear: number;
}

/** The worker's single reply. */
export type PairOutput = { type: 'done'; pairs: ClaimPair[] } | { type: 'error'; message: string };

const post = (m: PairOutput): void => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<PairInput>) => {
  try {
    const { base, rules, assumptions, health, startYear } = e.data;
    post({ type: 'done', pairs: analyzePairs(base, rules, assumptions, health, startYear) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
