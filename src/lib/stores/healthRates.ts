import { writable } from 'svelte/store';
import type { RateFile } from '../sim/marketplaceRates';
import { activeProfile } from './profiles';

/** Published marketplace prices, or null until loaded. */
export const healthRates = writable<RateFile | null>(null);
/** Why the prices could not be loaded, or null. */
export const healthRatesError = writable<string | null>(null);

/** State whose prices ship with the app. */
export const LOOKUP_STATE = 'GA';

let started = false;

/** Load the price file from this site, once. Nothing about the user is sent. */
export async function loadHealthRates(): Promise<void> {
  if (started) return;
  started = true;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}aca/ga.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    healthRates.set((await res.json()) as RateFile);
    healthRatesError.set(null);
  } catch (e) {
    started = false; // allow another try
    healthRatesError.set(e instanceof Error ? e.message : String(e));
  }
}

/** Fetch prices only for people who can use them. */
activeProfile.subscribe(p => {
  if (p.household.state === LOOKUP_STATE && p.health.coverage === 'marketplace') void loadHealthRates();
});
