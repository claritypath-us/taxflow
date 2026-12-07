<script lang="ts">
  import type { FrontierPoint } from '../../ef/types';
  import { formatCurrency, formatPercent } from '../../ef/math/projection';

  interface Props {
    point: FrontierPoint | null;
    initialAmount: number;
    monthlyContribution: number;
    horizonYears: number;
    onRun: () => void;
    computing?: boolean;
  }
  let {
    point,
    initialAmount = $bindable(10000),
    monthlyContribution = $bindable(500),
    horizonYears = $bindable(20),
    onRun,
    computing = false
  }: Props = $props();
</script>

<div class="card">
  <h2 class="text-sm font-semibold text-slate-700 mb-2">Projection</h2>

  {#if !point}
    <p class="text-sm text-slate-500">Select a portfolio above to enable projection.</p>
  {:else}
    <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
      <div>
        <label class="field-label" for="initial">Initial ($)</label>
        <input id="initial" type="number" class="input tabular-nums" min="0" step="100"
               bind:value={initialAmount} />
      </div>
      <div>
        <label class="field-label" for="monthly">Monthly ($)</label>
        <input id="monthly" type="number" class="input tabular-nums" min="0" step="50"
               bind:value={monthlyContribution} />
      </div>
      <div>
        <label class="field-label" for="years">Horizon (yrs)</label>
        <input id="years" type="number" class="input tabular-nums" min="1" max="60" step="1"
               bind:value={horizonYears} />
      </div>
    </div>

    <div class="mt-3 flex items-center justify-between">
      <div class="text-xs text-slate-500">
        Using: <span class="font-medium text-slate-700">
          E[r] {formatPercent(point.r)} · σ {formatPercent(point.sigma)}
        </span>
      </div>
      <button class="btn-primary" onclick={onRun} disabled={computing}>
        {computing ? 'Simulating…' : 'Run Projection'}
      </button>
    </div>

    <p class="mt-2 text-[11px] text-slate-500 leading-snug">
      Monthly Monte Carlo (5,000 paths), Normal(μ/12, σ/√12) monthly returns.
      Contributions added end-of-month. Expected returns are assumed to include dividends
      (total return), so no separate reinvestment step is applied.
    </p>
  {/if}
</div>
