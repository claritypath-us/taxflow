<script lang="ts">
  import type { Holding } from '../../ef/types';
  import { formatPercent } from '../../ef/math/projection';

  interface Props { holdings: Holding[]; }
  let { holdings }: Props = $props();
</script>

{#if holdings.length > 0}
  <div class="card">
    <h2 class="text-sm font-semibold text-slate-700 mb-2">Universe ({holdings.length})</h2>
    <div class="overflow-x-auto -mx-1">
      <table class="min-w-full text-sm">
        <thead>
          <tr class="text-slate-500 text-xs uppercase tracking-wide">
            <th class="text-left px-2 py-1">Symbol</th>
            <th class="text-right px-2 py-1">E[r]</th>
            <th class="text-right px-2 py-1">σ</th>
            <th class="text-right px-2 py-1">ρ vs SPY</th>
            <th class="text-right px-2 py-1 hidden sm:table-cell">months</th>
          </tr>
        </thead>
        <tbody>
          {#each holdings as h (h.yahoo_symbol)}
            <tr class="border-t border-slate-100">
              <td class="px-2 py-1 font-mono font-semibold">{h.yahoo_symbol}</td>
              <td class="px-2 py-1 text-right tabular-nums">{formatPercent(h.expected_return)}</td>
              <td class="px-2 py-1 text-right tabular-nums">{formatPercent(h.ann_volatility)}</td>
              <td class="px-2 py-1 text-right tabular-nums">{h.corr_vs_spy.toFixed(2)}</td>
              <td class="px-2 py-1 text-right tabular-nums hidden sm:table-cell">{h.months_of_data}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{/if}
