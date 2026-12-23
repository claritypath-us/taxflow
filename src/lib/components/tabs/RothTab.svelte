<script lang="ts">
  import { rulesStore } from '../../stores/rules';
  import { mcResultStore, mcConfigStore, mcRunKeyStore, mcRunningStore, mcInputKey, runMC } from '../../stores/mc';
  import { scenarioStore } from '../../stores/scenario';
  import { activeProfile } from '../../stores/profiles';
  import { rmdStartAge } from '../../sim/rmd';
  import StrategyPanel from '../roth/StrategyPanel.svelte';
  import WhatIf from '../roth/WhatIf.svelte';
  import QuickVerdict from '../roth/QuickVerdict.svelte';
  import MCControls from '../common/MCControls.svelte';
  import HowToRead from '../viz/HowToRead.svelte';
  import ComparisonHeader from '../viz/ComparisonHeader.svelte';
  import SweepChart from '../viz/SweepChart.svelte';
  import StrategyComparisonChart from '../viz/StrategyComparisonChart.svelte';
  import ConversionWindowChart from '../viz/ConversionWindowChart.svelte';
  import YearTable from '../viz/YearTable.svelte';
  import MCSummaryCards from '../viz/MCSummaryCards.svelte';
  import FanChart from '../viz/FanChart.svelte';

  type View = 'whatif' | 'plan' | 'details' | 'stress';
  let view = $state<View>('whatif');

  /** True when the plan or market assumptions changed after the results on screen were run. */
  const stale = $derived($mcResultStore != null && $mcRunKeyStore != null && $mcRunKeyStore !== mcInputKey($scenarioStore, $mcConfigStore));
  const strategy = $derived($activeProfile.plans.rothStrategy);
  const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
  /** The conversion plan being stress-tested, in words. */
  const strategyText = $derived.by((): string => {
    const s = strategy;
    if (s.mode === 'none') return 'No conversions';
    if (s.mode === 'fill-bracket') {
      const cap = s.annualCap > 0 ? `, at most ${money(s.annualCap)} a year` : '';
      return `Fill the ${Math.round(s.targetMarginalRate * 100)}% tax bracket each year, ages ${s.startAge} to ${s.endAge}${cap}`;
    }
    if (s.mode === 'fixed-annual') return `Convert ${money(s.amount)} a year, ages ${s.startAge} to ${s.endAge}`;
    return 'Custom amounts for specific ages';
  });
  const rmdAge = $derived(rmdStartAge($activeProfile.household.birthYear));
  const TABS: Array<{ id: View; label: string }> = [
    { id: 'whatif', label: 'What-if' },
    { id: 'plan', label: 'Plan' },
    { id: 'details', label: 'Year by year' },
    { id: 'stress', label: 'Stress test' },
  ];
</script>

<div class="space-y-4">
  <div class="card">
    <h1 class="text-xl font-semibold">Optimizing your Roth conversions</h1>
    <p class="text-sm text-slate-600 mt-1">
      Converts pre-tax money to Roth while your tax rate is low. RMDs for your birth year start at {rmdAge}.
    </p>
    <div class="flex gap-2 mt-3 overflow-x-auto" role="tablist" aria-label="Roth views">
      {#each TABS as t (t.id)}
        <button role="tab" aria-selected={view === t.id} class={view === t.id ? 'btn-primary' : 'btn-ghost'} onclick={() => (view = t.id)}>{t.label}</button>
      {/each}
    </div>
  </div>

  {#if !$rulesStore}
    <p class="card text-slate-600">Loading tax rules…</p>
  {:else if view === 'whatif'}
    <WhatIf />
  {:else}
    <div class="grid lg:grid-cols-[360px_1fr] gap-4 items-start">
      <div class="space-y-4">
        {#if view === 'stress'}
          <div class="card space-y-2">
            <h2 class="h-section">What is being tested</h2>
            <p class="text-sm"><span class="text-slate-500">Your plan:</span> <strong>{strategyText}</strong></p>
            <p class="text-sm"><span class="text-slate-500">Compared with:</span> <strong>the same plan with no conversions</strong></p>
            <button class="btn-ghost" onclick={() => (view = 'plan')}>Change the plan</button>
          </div>
          <MCControls />
        {:else}<StrategyPanel />{/if}
      </div>
      <div class="space-y-4 min-w-0">
        {#if view === 'plan'}
          <QuickVerdict />
          <SweepChart simple />
          <ConversionWindowChart simple />
        {:else if view === 'details'}
          <HowToRead />
          <ComparisonHeader />
          <SweepChart />
          <StrategyComparisonChart />
          <ConversionWindowChart />
          <div class="overflow-x-auto"><YearTable /></div>
        {:else if strategy.mode === 'none'}
          <div class="card border-amber-300 bg-amber-50">
            <p class="text-sm">Your plan has no Roth conversions, so there is nothing to compare. Choose a conversion strategy on the Plan tab first.</p>
            <button class="btn-primary mt-2" onclick={() => (view = 'plan')}>Go to the Plan tab</button>
          </div>
        {:else if $mcResultStore}
          {#if stale}
            <div class="card border-amber-300 bg-amber-50 flex flex-wrap items-center gap-3" role="status">
              <p class="text-sm flex-1 min-w-48"><strong>Your plan or assumptions changed.</strong> The results below are from the earlier version.</p>
              <button class="btn-primary" onclick={runMC} disabled={$mcRunningStore.running}>{$mcRunningStore.running ? 'Running…' : 'Re-run now'}</button>
            </div>
          {/if}
          <div class={stale ? 'opacity-60' : ''}><MCSummaryCards /></div>
<div class={stale ? 'space-y-4 opacity-60' : 'space-y-4'}>
          <FanChart title="Total balance — percentile bands" series="totalBalanceByAge" />
          <FanChart title="Tax-free (Roth) — percentile bands" series="taxFreeByAge" />
          <FanChart title="Tax-deferred — percentile bands" series="taxDeferredByAge" />
          </div>
        {:else}
          <div class="card text-center text-slate-600">
            <p class="font-medium text-slate-800">No stress test yet.</p>
            <p class="mt-1">Markets are unpredictable, so this replays your plan through hundreds of random markets, good and bad. It shows how often converting to Roth beats not converting, and how likely you are to run out of money.</p>
            <p class="mt-1">Adjust the market assumptions on the left if you like, then press <strong>Run</strong>.</p>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
