<script lang="ts">
  import { scaleBand, scaleLinear } from 'd3';
  import { shortUsd, VIZ } from './format';

  /** Paired yearly bars: with the sliders' conversions, and without converting. */
  interface Row { age: number; you: number; none: number }
  interface Props { rows: Row[]; label: string }
  let { rows, label }: Props = $props();

  const H = 240;
  const M = { top: 10, right: 12, bottom: 40, left: 58 };
  let width = $state(640);
  let hover = $state<Row | null>(null);

  const iw = $derived(Math.max(200, width - M.left - M.right));
  const ih = H - M.top - M.bottom;
  const x = $derived(scaleBand<number>(rows.map(r => r.age), [0, iw]).paddingInner(0.25));
  const y = $derived(scaleLinear([0, Math.max(100, ...rows.map(r => Math.max(r.you, r.none)))], [ih, 0]).nice(4));
</script>

<div bind:clientWidth={width}>
  <p class="text-sm text-slate-600 min-h-6">
    {#if hover}Age <strong>{hover.age}</strong>: converting <strong>{shortUsd(hover.you)}</strong>, not converting <strong>{shortUsd(hover.none)}</strong>
    {:else}Point at a year for the numbers.{/if}
  </p>
  <svg {width} height={H} role="img" aria-label={`${label} each year with and without converting`}>
    <g transform={`translate(${M.left},${M.top})`}>
      {#each y.ticks(4) as t (t)}
        <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={VIZ.grid} />
        <text x={-8} y={y(t)} dy="0.32em" text-anchor="end" font-size="12" fill={VIZ.text}>{shortUsd(t)}</text>
      {/each}
      {#each rows as r (r.age)}
        {@const bx = x(r.age) ?? 0}
        {@const w = Math.max(1, x.bandwidth() / 2 - 0.5)}
        <rect x={bx} y={y(Math.max(0, r.none))} width={w} height={ih - y(Math.max(0, r.none))} fill={VIZ.muted} />
        <rect x={bx + w + 1} y={y(Math.max(0, r.you))} width={w} height={ih - y(Math.max(0, r.you))} fill={VIZ.you} />
        {#if r.age % 5 === 0}<text x={bx + x.bandwidth() / 2} y={ih + 18} text-anchor="middle" font-size="12" fill={VIZ.text}>{r.age}</text>{/if}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <rect x={bx} y={0} width={x.step()} height={ih} fill="transparent" onpointerenter={() => (hover = r)} onpointerleave={() => (hover = null)} />
      {/each}
      <text x={iw / 2} y={ih + 36} text-anchor="middle" font-size="12" fill={VIZ.text}>Age</text>
    </g>
  </svg>
  <div class="flex flex-wrap gap-x-4 text-xs text-slate-600">
    <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm" style:background={VIZ.muted}></span>Not converting</span>
    <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm" style:background={VIZ.you}></span>Your sliders</span>
  </div>
</div>
