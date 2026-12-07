<script lang="ts">
  import type { FrontierPoint, Holding } from '../../ef/types';
  import { formatPercent } from '../../ef/math/projection';

  interface Props {
    holdings: Holding[];
    point: FrontierPoint | null;
    label?: string;
    onUseForProjection?: (p: FrontierPoint) => void;
  }
  let { holdings, point, label = 'Selected portfolio', onUseForProjection }: Props = $props();

  const weights = $derived(
    point
      ? holdings
          .map((h, i) => ({ symbol: h.yahoo_symbol, w: point.w[i] }))
          .filter((r) => r.w > 0.001)
          .sort((a, b) => b.w - a.w)
      : []
  );
</script>

<div class="card">
  <div class="flex items-baseline justify-between">
    <h2 class="text-sm font-semibold text-slate-700">{label}</h2>
    {#if point && onUseForProjection}
      <button class="btn-ghost text-xs" onclick={() => onUseForProjection(point)}>
        Use for projection ↓
      </button>
    {/if}
  </div>

  {#if !point}
    <p class="text-sm text-slate-500 mt-2">Tap a point on the chart above, or pick min-σ / max-Sharpe.</p>
  {:else}
    <div class="grid grid-cols-3 gap-2 mt-2">
      <div class="rounded-lg bg-slate-50 border border-slate-200 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">E[r]</div>
        <div class="text-lg font-semibold tabular-nums">{formatPercent(point.r)}</div>
      </div>
      <div class="rounded-lg bg-slate-50 border border-slate-200 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">Vol (σ)</div>
        <div class="text-lg font-semibold tabular-nums">{formatPercent(point.sigma)}</div>
      </div>
      <div class="rounded-lg bg-slate-50 border border-slate-200 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">Sharpe</div>
        <div class="text-lg font-semibold tabular-nums">{point.sharpe.toFixed(2)}</div>
      </div>
    </div>

    <div class="mt-3">
      <div class="text-xs uppercase tracking-wide text-slate-500 mb-1">Weights</div>
      <div class="space-y-1">
        {#each weights as row (row.symbol)}
          <div class="flex items-center gap-2 text-xs">
            <div class="w-12 font-mono font-semibold">{row.symbol}</div>
            <div class="flex-1 h-3 bg-slate-100 rounded overflow-hidden">
              <div class="h-full bg-teal-600" style="width: {(row.w * 100).toFixed(1)}%"></div>
            </div>
            <div class="w-14 text-right tabular-nums">{formatPercent(row.w, 1)}</div>
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>
