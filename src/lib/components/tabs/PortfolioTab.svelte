<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { activeProfile } from '../../stores/profiles';
  import { rulesStore } from '../../stores/rules';
  import { analyzeYear } from '../../analysis/taxYear';
  import { loadHoldingsCache, resolveTickers } from '../../ef/cache';
  import { computeFrontier, type FrontierResult } from '../../ef/math/frontier';
  import { projectPortfolio } from '../../ef/math/projection';
  import type { FrontierPoint, Holding, ProjectionResult } from '../../ef/types';
  import type { ExportBundle } from '../../ef/export';
  import TickerInput from '../ef/TickerInput.svelte';
  import HoldingsTable from '../ef/HoldingsTable.svelte';
  import FrontierChart from '../ef/FrontierChart.svelte';
  import PortfolioPanel from '../ef/PortfolioPanel.svelte';
  import ProjectionPanel from '../ef/ProjectionPanel.svelte';
  import ProjectionChart from '../ef/ProjectionChart.svelte';
  import ExportBar from '../ef/ExportBar.svelte';
  import Num from '../common/Num.svelte';
  import Pick from '../common/Pick.svelte';

  type Account = 'taxable' | 'taxDeferred' | 'roth' | 'all';

  let cache = $state<Holding[]>([]);
  let cacheError = $state<string | null>(null);
  let resolved = $state({ found: [] as Holding[], missing: [] as string[], duplicates: [] as string[] });
  let frontier = $state<(FrontierResult & { holdings: Holding[] }) | null>(null);
  let selected = $state<FrontierPoint | null>(null);
  let computing = $state(false);

  let account = $state<Account>('taxable');
  let realized = $state(0.3);
  let initialAmount = $state(0);
  let monthlyContribution = $state(0);
  let horizonYears = $state(20);
  let projection = $state<ProjectionResult | null>(null);
  let projecting = $state(false);
  let seeded = false;

  const balances = $derived({
    taxable: $activeProfile.accounts.taxable,
    taxDeferred: $activeProfile.accounts.taxDeferred,
    roth: $activeProfile.accounts.roth,
    all: $activeProfile.accounts.taxable + $activeProfile.accounts.taxDeferred + $activeProfile.accounts.roth,
  });

  /** Annual tax rate on the taxed share of return inside a taxable account. */
  const taxRate = $derived.by(() => {
    if (account !== 'taxable' || !$rulesStore) return 0;
    const a = analyzeYear($activeProfile, $rulesStore);
    const cg = a.result.capitalGainsBracketBreakdown.at(-1)?.rate ?? 0.15;
    const niit = (a.result.surtaxes['niit'] ?? 0) > 0 ? 0.038 : 0;
    const state = a.result.taxableIncome > 0 ? a.result.stateTax / a.result.taxableIncome : 0;
    return cg + niit + state;
  });

  /** Holdings with expected return reduced for annual tax drag. */
  function adjust(hs: Holding[]): Holding[] {
    if (taxRate === 0) return hs;
    return hs.map(h => ({ ...h, expected_return: h.expected_return * (1 - taxRate * realized) }));
  }

  onMount(async () => {
    try {
      cache = await loadHoldingsCache();
      compute($activeProfile.plans.portfolioTickers);
    } catch (e) {
      cacheError = (e as Error).message;
    }
  });

  $effect(() => {
    if (!seeded && balances.taxable >= 0) {
      initialAmount = Math.round(balances[account]);
      seeded = true;
    }
  });

  const riskFree = $derived($activeProfile.plans.riskFreeRate);

  /** Recompute when the tax drag assumptions change. */
  $effect(() => {
    void realized;
    void taxRate;
    void riskFree;
    untrack(() => {
      if (cache.length > 0) void compute($activeProfile.plans.portfolioTickers);
    });
  });

  /** Re-seed the amount whenever the account choice changes. */
  function pickAccount(v: string): void {
    account = v as Account;
    initialAmount = Math.round(balances[account]);
    compute($activeProfile.plans.portfolioTickers);
  }

  async function compute(raw: string): Promise<void> {
    if (cache.length === 0) return;
    computing = true;
    try {
      if ($activeProfile.plans.portfolioTickers !== raw) $activeProfile.plans.portfolioTickers = raw;
      resolved = resolveTickers(raw, cache);
      if (resolved.found.length === 0) {
        frontier = null;
        selected = null;
        return;
      }
      await new Promise(r => setTimeout(r, 0));
      const hs = adjust(resolved.found);
      const res = computeFrontier(hs, { riskFreeRate: $activeProfile.plans.riskFreeRate });
      frontier = { ...res, holdings: hs };
      selected = res.maxSharpe;
    } finally {
      computing = false;
    }
  }

  async function runProjection(): Promise<void> {
    if (!selected) return;
    projecting = true;
    try {
      await new Promise(r => setTimeout(r, 0));
      projection = projectPortfolio({ initialAmount, monthlyContribution, horizonYears, mu: selected.r, sigma: selected.sigma });
    } finally {
      projecting = false;
    }
  }

  function bundle(): ExportBundle {
    return {
      timestamp: new Date().toISOString(),
      holdings: resolved.found,
      selected,
      envelope: frontier?.envelope ?? [],
      projection,
      inputs: { initialAmount, monthlyContribution, horizonYears },
    };
  }
</script>

<div class="space-y-4">
  <div class="card">
    <h1 class="text-xl font-semibold">Optimizing your portfolio</h1>
    <p class="text-sm text-slate-600 mt-1">
      Efficient frontier from your cached holdings. Pick the account type to see returns after the annual tax drag your profile implies. Education only, not investment advice.
    </p>
    <div class="grid sm:grid-cols-3 gap-3 mt-3">
      <Pick label="Account to optimize" bind:value={() => account, pickAccount}
        options={[
          { value: 'taxable', label: `Taxable (${$activeProfile.accounts.taxable.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })})` },
          { value: 'taxDeferred', label: 'Pre-tax IRA / 401k' },
          { value: 'roth', label: 'Roth' },
          { value: 'all', label: 'All investable' },
        ]} />
      {#if account === 'taxable'}
        <Num label="Share of return taxed each year" kind="pct" min={0} max={1} bind:value={realized} help={`Applied at ${(taxRate * 100).toFixed(1)}% (cap-gains + NIIT + state)`} />
      {/if}
      <Num label="Risk-free rate" kind="pct" min={0} max={0.1} bind:value={$activeProfile.plans.riskFreeRate} />
    </div>
    {#if account !== 'taxable'}
      <p class="text-xs text-slate-500 mt-2">Tax-deferred and Roth accounts grow without annual tax, so returns are shown as is. Asset location tip: hold the highest-yield / least tax-efficient assets there.</p>
    {/if}
  </div>

  {#if cacheError}
    <div class="card border-red-300 bg-red-50 text-red-800">
      <div class="font-semibold">Could not load holdings cache</div>
      <div class="text-sm mt-1">{cacheError}</div>
    </div>
  {:else}
    <TickerInput value={$activeProfile.plans.portfolioTickers} missing={resolved.missing} duplicates={resolved.duplicates} onSubmit={compute} loading={computing} />
    <HoldingsTable holdings={resolved.found} />

    {#if frontier}
      <FrontierChart holdings={frontier.holdings} cloud={frontier.cloud} envelope={frontier.envelope}
        minVol={frontier.minVol} maxSharpe={frontier.maxSharpe} {selected} onSelect={(p) => (selected = p)} />
      <div class="grid md:grid-cols-2 gap-3">
        <div class="space-y-3">
          <PortfolioPanel holdings={frontier.holdings} point={selected} onUseForProjection={(p) => (selected = p)} />
          <div class="card flex gap-2 text-xs">
            <button class="btn-ghost" onclick={() => (selected = frontier!.minVol)}>Pick min volatility</button>
            <button class="btn-ghost" onclick={() => (selected = frontier!.maxSharpe)}>Pick max Sharpe</button>
          </div>
        </div>
        <ProjectionPanel point={selected} bind:initialAmount bind:monthlyContribution bind:horizonYears onRun={runProjection} computing={projecting} />
      </div>
      <ProjectionChart result={projection} {initialAmount} {monthlyContribution} />
      <ExportBar {bundle} />
    {/if}
  {/if}
</div>
