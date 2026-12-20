import { writable, get } from 'svelte/store';
import { defaultMCConfig, type MonteCarloConfig } from '../sim/returns';
import type { MonteCarloResult } from '../sim/monteCarlo';
import type {
  WorkerInput,
  WorkerOutput,
} from '../sim/monteCarlo.worker';
import { rulesStore } from './rules';
import { scenarioStore, startYearStore } from './scenario';

export const mcConfigStore = writable<MonteCarloConfig>(defaultMCConfig());
export const mcResultStore = writable<MonteCarloResult | null>(null);
export const mcRunningStore = writable<{ running: boolean; pct: number; error: string | null }>({
  running: false,
  pct: 0,
  error: null,
});

/**
 * Fingerprint of the plan and market assumptions behind the results on screen.
 * Compare with the current inputs to tell whether the results are out of date.
 */
export const mcRunKeyStore = writable<string | null>(null);

/**
 * Fingerprint of the inputs that decide a stress-test result.
 * @param scenario Roth-simulator scenario from the profile.
 * @param config Market assumptions.
 * @returns A string that changes whenever either input changes.
 */
export function mcInputKey(scenario: unknown, config: unknown): string {
  return JSON.stringify([scenario, config]);
}

let activeWorker: Worker | null = null;

export function runMC(): void {
  const rules = get(rulesStore);
  const scenario = get(scenarioStore);
  const mcConfig = get(mcConfigStore);
  if (!rules) return;

  // Cancel any in-flight run
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }

  mcRunningStore.set({ running: true, pct: 0, error: null });
  const runKey = mcInputKey(scenario, mcConfig);

  const worker = new Worker(
    new URL('../sim/monteCarlo.worker.ts', import.meta.url),
    { type: 'module' },
  );
  activeWorker = worker;

  worker.onmessage = (e: MessageEvent<WorkerOutput>) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      mcRunningStore.update(s => ({ ...s, pct: msg.pct }));
    } else if (msg.type === 'done') {
      mcResultStore.set(msg.result);
      mcRunKeyStore.set(runKey);
      mcRunningStore.set({ running: false, pct: 1, error: null });
      worker.terminate();
      if (activeWorker === worker) activeWorker = null;
    } else if (msg.type === 'error') {
      mcRunningStore.set({ running: false, pct: 0, error: msg.message });
      worker.terminate();
      if (activeWorker === worker) activeWorker = null;
    }
  };

  worker.onerror = (e) => {
    // Surface as much detail as possible — bare ErrorEvents (worker script
    // load failures, parse errors) often have empty .message.
    const parts: string[] = [];
    if (e.message) parts.push(e.message);
    if (e.filename) parts.push(`@ ${e.filename}${e.lineno ? ':' + e.lineno : ''}`);
    if (parts.length === 0) parts.push('Worker failed to load or crashed (check browser console)');
    const msg = parts.join(' ');
    console.error('MC worker error:', e, e.error);
    mcRunningStore.set({ running: false, pct: 0, error: msg });
    if (activeWorker === worker) activeWorker = null;
  };

  worker.onmessageerror = (e) => {
    console.error('MC worker messageerror:', e);
    mcRunningStore.set({ running: false, pct: 0, error: 'Worker message deserialization failed' });
    if (activeWorker === worker) activeWorker = null;
  };

  const input: WorkerInput = { scenario, rules, mcConfig, startYear: get(startYearStore) };
  worker.postMessage(input);
}

export function cancelMC(): void {
  if (activeWorker) {
    activeWorker.terminate();
    activeWorker = null;
  }
  mcRunningStore.set({ running: false, pct: 0, error: null });
}
