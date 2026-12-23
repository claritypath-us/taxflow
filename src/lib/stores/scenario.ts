import { derived, get, type Readable } from 'svelte/store';
import { healthRates } from './healthRates';
import { activeProfile } from './profiles';
import { planStartYear, profileToScenario } from '../profile/adapters';
import type { ScenarioInputs } from '../types/scenario';

const derivedScenario = derived([activeProfile, healthRates], ([p, rates]) => profileToScenario(p, rates));

/**
 * Roth-simulator scenario derived from the active tax profile.
 *
 * Read-only apart from the conversion strategy: charts that tweak the
 * strategy (sweep optimum, quick verdict) call `update`, and only the
 * strategy is written back to the profile. Everything else is edited on the
 * Profile tab so there is a single source of truth.
 */
export const scenarioStore: Readable<ScenarioInputs> & {
  update(fn: (s: ScenarioInputs) => ScenarioInputs): void;
  set(s: ScenarioInputs): void;
} = {
  subscribe: derivedScenario.subscribe,
  update(fn) {
    const next = fn(structuredClone(get(derivedScenario)));
    activeProfile.update(p => ({ ...p, plans: { ...p.plans, rothStrategy: next.strategy } }));
  },
  set(s) {
    activeProfile.update(p => ({ ...p, plans: { ...p.plans, rothStrategy: s.strategy } }));
  },
};

/** Calendar year the plan starts in: the profile's tax year, which its ages are measured from. */
export const startYearStore: Readable<number> = derived(activeProfile, p => planStartYear(p));
