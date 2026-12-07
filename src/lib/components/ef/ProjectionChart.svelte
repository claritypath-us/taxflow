<script lang="ts">
  import { scaleLinear } from 'd3-scale';
  import { line as d3line, area as d3area, curveMonotoneX } from 'd3-shape';
  import type { ProjectionResult } from '../../ef/types';
  import { formatCurrency } from '../../ef/math/projection';

  interface Props { result: ProjectionResult | null; monthlyContribution: number; initialAmount: number; }
  let { result, monthlyContribution, initialAmount }: Props = $props();

  const W = 800;
  const H = 420;
  const M = { top: 20, right: 24, bottom: 44, left: 72 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;

  const years = $derived(result ? result.months.map((m) => m / 12) : []);
  const xMax = $derived(years.length ? years[years.length - 1] : 1);
  const yMax = $derived(result ? Math.max(...result.p90, ...result.deterministic) * 1.05 : 1);

  const x = $derived(scaleLinear().domain([0, xMax]).range([0, iw]));
  const y = $derived(scaleLinear().domain([0, yMax]).range([ih, 0]).nice());

  const bandPath = $derived.by(() => {
    if (!result) return '';
    const gen = d3area<number>()
      .x((_, i) => x(years[i]))
      .y0((_, i) => y(result.p10[i]))
      .y1((_, i) => y(result.p90[i]))
      .curve(curveMonotoneX);
    return gen(result.p50) ?? '';
  });

  const medianPath = $derived.by(() => {
    if (!result) return '';
    return d3line<number>()
      .x((_, i) => x(years[i]))
      .y((v) => y(v))
      .curve(curveMonotoneX)(result.p50) ?? '';
  });

  const detPath = $derived.by(() => {
    if (!result) return '';
    return d3line<number>()
      .x((_, i) => x(years[i]))
      .y((v) => y(v))
      .curve(curveMonotoneX)(result.deterministic) ?? '';
  });

  const contribPath = $derived.by(() => {
    if (!result) return '';
    const contribSeries = result.months.map((m) => initialAmount + monthlyContribution * m);
    return d3line<number>()
      .x((_, i) => x(years[i]))
      .y((v) => y(v))
      .curve(curveMonotoneX)(contribSeries) ?? '';
  });

  const xTicks = $derived(x.ticks(6));
  const yTicks = $derived(y.ticks(6));

  function shortCurrency(v: number): string {
    if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
    if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}k`;
    return `$${v.toFixed(0)}`;
  }
</script>

{#if result}
  <div class="card">
    <div class="flex items-baseline justify-between mb-2">
      <h2 class="text-sm font-semibold text-slate-700">Projected Growth</h2>
      <div class="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span class="flex items-center gap-1">
          <span class="inline-block w-3 h-3 rounded" style="background:#a7f3d0;opacity:.7"></span>
          p10–p90
        </span>
        <span class="flex items-center gap-1">
          <span class="inline-block w-3 h-0.5 bg-teal-700"></span> median
        </span>
        <span class="flex items-center gap-1">
          <span class="inline-block w-3 h-0.5 border-t-2 border-dashed border-slate-800"></span> expected
        </span>
        <span class="flex items-center gap-1">
          <span class="inline-block w-3 h-0.5 bg-slate-300"></span> contributed
        </span>
      </div>
    </div>

    <svg viewBox={`0 0 ${W} ${H}`} class="w-full h-auto" role="img" aria-label="Projected growth chart">
      <g transform={`translate(${M.left},${M.top})`}>
        {#each yTicks as t}
          <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke="#e2e8f0" stroke-width="1" />
          <text x={-8} y={y(t) + 3} text-anchor="end" font-size="11" fill="#64748b">
            {shortCurrency(t)}
          </text>
        {/each}
        {#each xTicks as t}
          <text x={x(t)} y={ih + 16} text-anchor="middle" font-size="11" fill="#64748b">
            {t}y
          </text>
        {/each}

        <path d={bandPath} fill="#5eead4" fill-opacity="0.4" />
        <path d={contribPath} fill="none" stroke="#cbd5e1" stroke-width="1.5" />
        <path d={detPath} fill="none" stroke="#0f172a" stroke-width="1.5" stroke-dasharray="5 3" />
        <path d={medianPath} fill="none" stroke="#0f766e" stroke-width="2" />

        <text x={iw / 2} y={ih + 36} text-anchor="middle" font-size="12" fill="#334155">
          Years
        </text>
      </g>
    </svg>

    <div class="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
      <div class="rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">Contributed</div>
        <div class="text-base font-semibold tabular-nums text-slate-800">
          {formatCurrency(result.finalStats.totalContributed)}
        </div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">Expected</div>
        <div class="text-base font-semibold tabular-nums text-slate-900">
          {formatCurrency(result.finalStats.expected)}
        </div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">Median (p50)</div>
        <div class="text-base font-semibold tabular-nums text-teal-700">
          {formatCurrency(result.finalStats.p50)}
        </div>
      </div>
      <div class="rounded-lg border border-slate-200 bg-slate-50 p-2">
        <div class="text-[10px] uppercase tracking-wide text-slate-500">p10 – p90</div>
        <div class="text-base font-semibold tabular-nums text-slate-800">
          {shortCurrency(result.finalStats.p10)} – {shortCurrency(result.finalStats.p90)}
        </div>
      </div>
    </div>
  </div>
{/if}
