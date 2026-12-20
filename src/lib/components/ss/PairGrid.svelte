<script lang="ts">
  /** Heat map of every combination of your claim age and your spouse's, computed in a worker. */
  import { onDestroy } from 'svelte';
  import type { TaxRules } from '../../tax-core/types/taxRules';
  import type { ScenarioInputs } from '../../types/scenario';
  import type { ClaimAssumptions, ClaimPair, HouseholdHealth } from '../../sim/claimAnalysis';
  import type { PairInput, PairOutput } from '../../sim/claimPairs.worker';
  import { usdShort } from './format';

  interface Props {
    saved: ScenarioInputs;
    rules: TaxRules;
    assumptions: ClaimAssumptions;
    health: HouseholdHealth;
    startYear: number;
    claim: number;
    spouseClaim: number;
    onpick: (claim: number, spouseClaim: number) => void;
  }
  let { saved, rules, assumptions, health, startYear, claim, spouseClaim, onpick }: Props = $props();

  let pairs = $state<ClaimPair[]>([]);
  let pending = $state(true);
  let error = $state('');
  let worker: Worker | null = null;
  // The death view changes only the yearly detail, so it must not restart the grid.
  const inputKey = $derived(JSON.stringify([saved, { ...assumptions, death: null }, health, startYear]));

  function stop(): void {
    worker?.terminate();
    worker = null;
  }

  $effect(() => {
    const [base, a, h, year] = JSON.parse(inputKey) as [ScenarioInputs, ClaimAssumptions, HouseholdHealth, number];
    const input: PairInput = { base, assumptions: a, health: h, startYear: year, rules: $state.snapshot(rules) as TaxRules };
    stop();
    pending = true;
    error = '';
    // Wait for sliders to settle before starting.
    const timer = setTimeout(() => {
      worker = new Worker(new URL('../../sim/claimPairs.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<PairOutput>) => {
        if (e.data.type === 'done') pairs = e.data.pairs;
        else error = e.data.message;
        pending = false;
        stop();
      };
      worker.onerror = (e) => { error = e.message || 'The comparison could not start.'; pending = false; stop(); };
      worker.postMessage(input);
    }, 250);
    return () => clearTimeout(timer);
  });
  onDestroy(stop);

  const mine = $derived([...new Set(pairs.map(p => p.claimAge))]);
  const theirs = $derived([...new Set(pairs.map(p => p.spouseClaimAge))]);
  const best = $derived(pairs.reduce<ClaimPair | undefined>((m, p) => (!m || p.expectedWealth > m.expectedWealth ? p : m), undefined));
  const worst = $derived(Math.min(...pairs.map(p => p.expectedWealth)));
  const top = $derived(best?.expectedWealth ?? 0);
  const at = (c: number, s: number): ClaimPair | undefined => pairs.find(p => p.claimAge === c && p.spouseClaimAge === s);

  /** One hue, light to dark: darker leaves more. */
  const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be'];
  const shade = (v: number): number => Math.min(4, Math.floor(((v - worst) / Math.max(1, top - worst)) * 5));
</script>

<div class="card">
  <h2 class="h-section">Both claim ages together</h2>
  {#if error}<p class="text-sm text-red-700 mt-2" role="alert">{error}</p>{/if}
  {#if !best}
    <p class="text-sm text-slate-600 mt-1" role="status">{pending ? 'Comparing every pair of claim ages…' : ''}</p>
  {:else}
  <p class="text-sm text-slate-600 mt-1">
    Best pair: <strong>you at {best.claimAge}, your spouse at {best.spouseClaimAge}</strong> ★. Each cell shows how much less that
    pair leaves than the best one, weighted by how long each of you might live. Darker is better. Select a cell to explore it.
    {#if pending}<span role="status">Updating…</span>{/if}
  </p>
  <div class="overflow-x-auto mt-3">
    <table class="text-xs tabular-nums border-separate border-spacing-0.5">
      <thead>
        <tr>
          <th class="text-left font-medium text-slate-500 pr-2">You ↓ Spouse →</th>
          {#each theirs as s (s)}<th class="px-1">{s}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each mine as c (c)}
          <tr>
            <th class="text-left pr-2">{c}</th>
            {#each theirs as s (s)}
              {@const p = at(c, s)}
              {#if p}
                {@const level = shade(p.expectedWealth)}
                {@const isBest = c === best.claimAge && s === best.spouseClaimAge}
                <td>
                  <button class="w-full min-w-14 rounded cursor-pointer {level > 2 ? 'text-white' : 'text-slate-900'} {c === claim && s === spouseClaim ? 'ring-2 ring-slate-900' : ''}"
                    style:background={RAMP[level]} aria-pressed={c === claim && s === spouseClaim}
                    aria-label={`You at ${c}, spouse at ${s}: ${usdShort(p.expectedWealth - top)} against the best pair`}
                    onclick={() => onpick(c, s)}>{isBest ? '★' : usdShort(p.expectedWealth - top)}</button>
                </td>
              {/if}
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {/if}
</div>
