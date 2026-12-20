import { derived, writable } from 'svelte/store';
import { comparisonStore } from './comparison';
import type { SimulationPath } from '../types/path';

/**
 * The plan with the chosen conversion strategy. It is the comparison's
 * with-strategy arm, so the same path is not simulated twice.
 */
export const pathStore = derived(comparisonStore, ($c): SimulationPath | null => $c?.withStrategy ?? null);

export const displayModeStore = writable<'real' | 'nominal'>('real');
