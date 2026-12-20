<script lang="ts">
  /** Runs every claim age over many random market paths in a worker. */
  import { onDestroy } from 'svelte';
  import type { TaxRules } from '../../tax-core/types/taxRules';
  import type { ScenarioInputs } from '../../types/scenario';
  import type { ClaimAssumptions, StressRow } from '../../sim/claimAnalysis';
  import type { StressInput, StressOutput } from '../../sim/claimStress.worker';
  import { mcConfigStore } from '../../stores/mc';
  import { usd } from './format';

  interface Props {
    base: ScenarioInputs;
    rules: TaxRules;
    assumptions: ClaimAssumptions;
    deathAge: number;
    startYear: number;
    selected: number;
  }
  let { base, rules, assumptions, deathAge, startYear, selected }: Props = $props();

  const RUNS = 300;
  let rows = $state<StressRow[]>([]);
  let pct = $state<number | null>(null);
  let error = $state('');
  let worker: Worker | null = null;

  function stop(): void {
    worker?.terminate();
    worker = null;
    pct = null;
  }

  // Results belong to the inputs they were run with; drop them when any change.
  $effect(() => {
    JSON.stringify([base, assumptions, deathAge, $mcConfigStore]);
    stop();
    rows = [];
    error = '';
  });
  onDestroy(stop);

  function run(): void {
    stop();
    error = '';
    pct = 0;
    worker = new Worker(new URL('../../sim/claimStress.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<StressOutput>) => {
      const msg = e.data;
      if (msg.type === 'progress') { pct = msg.pct; return; }
      if (msg.type === 'done') rows = msg.rows;
      else error = msg.message;
      stop();
    };
    worker.onerror = (e) => { error = e.message || 'The stress test could not start.'; stop(); };
    const input: StressInput = $state.snapshot({
      base, rules, assumptions, deathAge, startYear, mc: { ...$mcConfigStore, runs: RUNS },
    }) as StressInput;
    worker.postMessage(input);
  }
</script>

<div class="card">
  <h2 class="h-section">Stress test: good and bad markets</h2>
  <p class="text-sm text-slate-600 mt-1">
    Replays every claim age over the same {RUNS} random market histories, measured at age {deathAge}. It uses the stock/bond
    mix and return assumptions from the Roth tab's stress test.
    {#if assumptions.death}It includes the death chosen under "Yearly detail shows".
    {:else if base.spouseAge > 0 && base.filingStatus.startsWith('married')}It assumes you are both alive at that age, so it leaves out the survivor benefit; pick who dies first under "Yearly detail shows" to include it.{/if}
  </p>
  <div class="mt-3">
    {#if pct === null}
      <button class="btn-primary" onclick={run}>Run stress test</button>
    {:else}
      <button class="btn-ghost" onclick={stop}>Cancel ({Math.round(pct * 100)}%)</button>
    {/if}
  </div>
  {#if error}<p class="text-sm text-red-700 mt-2" role="alert">{error}</p>{/if}
  {#if rows.length}
    <div class="overflow-x-auto mt-3">
      <table class="w-full text-sm tabular-nums">
        <thead>
          <tr class="text-left text-slate-500">
            <th class="py-1 pr-3">Claim at</th>
            <th class="py-1 pr-3 text-right">Leaves the most</th>
            <th class="py-1 pr-3 text-right">Money runs short</th>
            <th class="py-1 pr-3 text-right">Bad markets (1 in 10)</th>
            <th class="py-1 text-right">Typical</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.claimAge)}
            <tr class="border-t border-slate-100 {r.claimAge === selected ? 'bg-teal-50 font-semibold' : ''}">
              <td class="py-1 pr-3">{r.claimAge}</td>
              <td class="py-1 pr-3 text-right">{Math.round(r.winShare * 100)}%</td>
              <td class="py-1 pr-3 text-right">{Math.round(r.shortfallShare * 100)}%</td>
              <td class="py-1 pr-3 text-right">{usd(r.p10Wealth)}</td>
              <td class="py-1 text-right">{usd(r.medianWealth)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>
