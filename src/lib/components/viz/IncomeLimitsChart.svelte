<script lang="ts">
  import { scaleBand, scaleLinear } from 'd3';
  import { shortUsd, VIZ } from './format';

  /** One year of income against the limits that apply to it, today's dollars. */
  export interface IncomeRow {
    age: number;
    other: number;
    rmd: number;
    conversion: number;
    /** Income in the same year without converting. */
    without: number;
    /** Most income can be before the health subsidy or lowest Medicare premium is lost; null = no limit. */
    limit: number | null;
    limitKind: 'subsidy' | 'irmaa' | null;
  }
  interface Props { rows: IncomeRow[] }
  let { rows }: Props = $props();

  const H = 300;
  const M = { top: 14, right: 12, bottom: 40, left: 58 };
  let width = $state(640);
  let hover = $state<IncomeRow | null>(null);

  const iw = $derived(Math.max(200, width - M.left - M.right));
  const ih = H - M.top - M.bottom;
  const x = $derived(scaleBand<number>(rows.map(r => r.age), [0, iw]).paddingInner(0.2));
  const highest = $derived(Math.max(1000, ...rows.map(r => Math.max(r.other + r.rmd + r.conversion, r.without))));
  /** Include limits that are within reach; far-off ones would squash the bars. */
  const top = $derived(Math.max(highest, ...rows.map(r => r.limit ?? 0).filter(v => v <= highest * 1.6)));
  const y = $derived(scaleLinear([0, top], [ih, 0]).nice(5));
  const over = (r: IncomeRow): boolean => r.limit != null && r.other + r.rmd + r.conversion > r.limit;
  const SERIES = [
    { key: 'other', label: 'Other income', color: VIZ.muted },
    { key: 'rmd', label: 'RMD', color: VIZ.rmd },
    { key: 'conversion', label: 'Roth conversion', color: VIZ.you },
  ] as const;

  /** Stack a year's income parts from the baseline up. */
  function stack(r: IncomeRow): Array<{ color: string; y: number; h: number }> {
    let base = 0;
    return SERIES.map(s => {
      const v = r[s.key];
      const seg = { color: s.color, y: y(base + v), h: Math.max(0, y(base) - y(base + v) - (v > 0 && base > 0 ? 1 : 0)) };
      base += v;
      return seg;
    });
  }
</script>

<div bind:clientWidth={width}>
  <p class="text-sm text-slate-600 min-h-6">
    {#if hover}
      Age <strong>{hover.age}</strong>: income <strong>{shortUsd(hover.other + hover.rmd + hover.conversion)}</strong>
      (conversion {shortUsd(hover.conversion)}, RMD {shortUsd(hover.rmd)}); without converting {shortUsd(hover.without)}{#if hover.limit != null};
      {hover.limitKind === 'subsidy' ? 'subsidy limit' : 'Medicare limit'} {shortUsd(hover.limit)}{over(hover) ? ' — over' : ''}{/if}
    {:else}Point at a year for the numbers.{/if}
  </p>
  <svg {width} height={H} role="img" aria-label="Income each year compared with the health subsidy and Medicare surcharge limits">
    <g transform={`translate(${M.left},${M.top})`}>
      {#each y.ticks(5) as t (t)}
        <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={VIZ.grid} />
        <text x={-8} y={y(t)} dy="0.32em" text-anchor="end" font-size="12" fill={VIZ.text}>{shortUsd(t)}</text>
      {/each}
      {#each rows as r (r.age)}
        {@const bx = x(r.age) ?? 0}
        {#each stack(r) as s, i (i)}<rect x={bx} y={s.y} width={x.bandwidth()} height={s.h} fill={s.color} />{/each}
        <line x1={bx - 1} x2={bx + x.bandwidth() + 1} y1={y(r.without)} y2={y(r.without)} stroke={VIZ.ink} stroke-width="2" />
        {#if r.limit != null && r.limit <= y.domain()[1]}
          <line x1={bx - x.step() * 0.1} x2={bx + x.step() * 0.9} y1={y(r.limit)} y2={y(r.limit)} stroke="#b91c1c" stroke-width="2" stroke-dasharray={r.limitKind === 'irmaa' ? '3 2' : undefined} />
        {/if}
        {#if over(r)}<text x={bx + x.bandwidth() / 2} y={y(r.other + r.rmd + r.conversion) - 4} text-anchor="middle" font-size="12" font-weight="700" fill="#b91c1c">!</text>{/if}
        {#if r.age % 5 === 0}<text x={bx + x.bandwidth() / 2} y={ih + 18} text-anchor="middle" font-size="12" fill={VIZ.text}>{r.age}</text>{/if}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <rect x={bx} y={0} width={x.step()} height={ih} fill="transparent" onpointerenter={() => (hover = r)} onpointerleave={() => (hover = null)} />
      {/each}
      <text x={iw / 2} y={ih + 36} text-anchor="middle" font-size="12" fill={VIZ.text}>Age</text>
    </g>
  </svg>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
    {#each SERIES as s (s.key)}<span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-sm" style:background={s.color}></span>{s.label}</span>{/each}
    <span class="inline-flex items-center gap-1.5"><span class="w-4 border-t-2" style:border-color={VIZ.ink}></span>Income without converting</span>
    {#if rows.some(r => r.limitKind === 'subsidy')}<span class="inline-flex items-center gap-1.5"><span class="w-4 border-t-2 border-red-700"></span>Health subsidy ends</span>{/if}
    {#if rows.some(r => r.limitKind === 'irmaa' && (r.limit ?? 0) <= y.domain()[1])}<span class="inline-flex items-center gap-1.5"><span class="w-4 border-t-2 border-dashed border-red-700"></span>Medicare surcharge (IRMAA) starts</span>{/if}
    <span class="inline-flex items-center gap-1.5"><strong class="text-red-700">!</strong>Over the limit</span>
  </div>
</div>
