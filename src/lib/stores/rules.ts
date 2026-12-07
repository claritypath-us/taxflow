import { writable } from 'svelte/store';
import jsYaml from 'js-yaml';
import type { TaxRules } from '../tax-core/types/taxRules';

/** Available tax-rule years (files in public/tax-configs). */
export const TAX_YEARS = [2026, 2025, 2024] as const;

export const rulesStore = writable<TaxRules | null>(null);
export const rulesError = writable<string | null>(null);

let loadedYear = 0;

/**
 * Fetch and parse the YAML rules for a tax year (cached by year).
 * @param year Tax year, e.g. 2026.
 */
export async function loadRules(year: number): Promise<void> {
  if (year === loadedYear) return;
  try {
    const url = `${import.meta.env.BASE_URL}tax-configs/tax-${year}.yml`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
    rulesStore.set(jsYaml.load(await res.text()) as TaxRules);
    rulesError.set(null);
    loadedYear = year;
  } catch (e) {
    rulesError.set(e instanceof Error ? e.message : String(e));
  }
}
