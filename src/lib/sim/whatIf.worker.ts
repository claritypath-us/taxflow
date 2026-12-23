import type { TaxRules } from '../tax-core/types/taxRules';
import type { ScenarioInputs } from '../types/scenario';
import { search, type Phase, type WhatIfLevers, type WhatIfSearch } from './whatIf';

/** Request sent to the what-if worker. */
export interface WhatIfRequest {
  base: ScenarioInputs;
  levers: WhatIfLevers;
  rules: TaxRules;
  startYear: number;
  phase: Phase;
}

/** The worker's single reply. */
export type WhatIfReply = { type: 'done'; result: WhatIfSearch } | { type: 'error'; message: string };

const post = (m: WhatIfReply): void => (self as unknown as Worker).postMessage(m);

self.onmessage = (e: MessageEvent<WhatIfRequest>) => {
  try {
    const { base, levers, rules, startYear, phase } = e.data;
    post({ type: 'done', result: search(base, levers, rules, startYear, phase) });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
