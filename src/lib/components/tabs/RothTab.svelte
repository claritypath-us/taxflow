<script lang="ts">
  import { rulesStore } from '../../stores/rules';
  import { comparisonStore } from '../../stores/comparison';
  import { mcResultStore } from '../../stores/mc';
  import { activeProfile } from '../../stores/profiles';
  import { rmdStartAge } from '../../sim/rmd';
  import StrategyPanel from '../roth/StrategyPanel.svelte';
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

  type View = 'plan' | 'details' | 'stress';
  let view = $state<View>('plan');

  const usd = (n: number): string => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString()}`;
  const cmp = $derived($comparisonStore);
  const rmdAge = $derived(rmdStartAge($activeProfile.household.birthYear));
  const acaWith = $derived(cmp ? cmp.withStrategy.years.reduce((s, y) => s + y.acaNetPremium, 0) : 0);
  const acaWithout = $derived(cmp ? cmp.withoutStrategy.years.reduce((s, y) => s + y.acaNetPremium, 0) : 0);
  const TABS: Array<{ id: View; label: string }> = [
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
  {:else}
    <div class="grid lg:grid-cols-[360px_1fr] gap-4 items-start">
      <div class="space-y-4">
        {#if view === 'stress'}<MCControls />{:else}<StrategyPanel />{/if}
      </div>
      <div class="space-y-4 min-w-0">
        {#if view === 'plan'}
          <QuickVerdict />
          {#if $activeProfile.health.coverage === 'marketplace' && cmp}
            <div class="card border-amber-300 bg-amber-50">
              <h2 class="h-section">Pre-Medicare health premiums</h2>
              <p class="text-sm mt-1">
                Lifetime marketplace premiums after credits: <strong>{usd(acaWith)}</strong> with conversions vs
                <strong>{usd(acaWithout)}</strong> without (difference {usd(acaWith - acaWithout)}). These are included in the all-in totals.
              </p>
            </div>
          {/if}
          <SweepChart simple />
          <ConversionWindowChart simple />
        {:else if view === 'details'}
          <HowToRead />
          <ComparisonHeader />
          <SweepChart />
          <StrategyComparisonChart />
          <ConversionWindowChart />
          <div class="overflow-x-auto"><YearTable /></div>
        {:else if $mcResultStore}
          <MCSummaryCards />
          <FanChart title="Total balance — percentile bands" series="totalBalanceByAge" />
          <FanChart title="Tax-free (Roth) — percentile bands" series="taxFreeByAge" />
          <FanChart title="Tax-deferred — percentile bands" series="taxDeferredByAge" />
        {:else}
          <div class="card text-center text-slate-600">
            <p>No stress test yet.</p>
            <p class="mt-1">Set the market assumptions on the left and press <strong>Run</strong> to replay your plan across many random return paths.</p>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
