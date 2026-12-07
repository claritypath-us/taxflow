<script lang="ts">
  import { scaleLinear, scaleSequential } from 'd3-scale';
  import { line as d3line, curveMonotoneX } from 'd3-shape';
  import type { FrontierPoint, Holding } from '../../ef/types';
  import { formatPercent } from '../../ef/math/projection';

  interface Props {
    holdings: Holding[];
    cloud: FrontierPoint[];
    envelope: FrontierPoint[];
    selected: FrontierPoint | null;
    minVol: FrontierPoint;
    maxSharpe: FrontierPoint;
    onSelect: (p: FrontierPoint) => void;
  }
  let { holdings, cloud, envelope, selected, minVol, maxSharpe, onSelect }: Props = $props();

  const W = 800;
  const H = 500;
  const M = { top: 24, right: 24, bottom: 48, left: 60 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;

  const xExtent = $derived(extent(cloud.map((p) => p.sigma)));
  const yExtent = $derived(extent(cloud.map((p) => p.r)));
  const x = $derived(
    scaleLinear().domain([xExtent[0] * 0.9, xExtent[1] * 1.05]).range([0, iw]).nice()
  );
  const y = $derived(
    scaleLinear().domain([yExtent[0] - 0.01, yExtent[1] + 0.01]).range([ih, 0]).nice()
  );
  const sharpeExtent = $derived(extent(cloud.map((p) => p.sharpe)));
  const color = $derived(
    scaleSequential<string>().domain(sharpeExtent).interpolator((t) => interp(t))
  );

  const envPath = $derived(
    d3line<FrontierPoint>()
      .x((p) => x(p.sigma))
      .y((p) => y(p.r))
      .curve(curveMonotoneX)(envelope) ?? ''
  );

  function extent(arr: number[]): [number, number] {
    let lo = Infinity, hi = -Infinity;
    for (const v of arr) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return [lo, hi];
  }

  // teal → violet interpolator
  function interp(t: number): string {
    const c1 = [15, 118, 110];
    const c2 = [99, 102, 241];
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
    return `rgb(${r},${g},${b})`;
  }

  let svgEl: SVGSVGElement;

  function handlePointer(e: PointerEvent) {
    if (!svgEl) return;
    const pt = svgEl.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const ctm = svgEl.getScreenCTM();
    if (!ctm) return;
    const svgP = pt.matrixTransform(ctm.inverse());
    const px = svgP.x - M.left;
    const py = svgP.y - M.top;
    let best: FrontierPoint | null = null;
    let bestD = Infinity;
    for (const p of cloud) {
      const dx = x(p.sigma) - px;
      const dy = y(p.r) - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) onSelect(best);
  }

  const xTicks = $derived(x.ticks(6));
  const yTicks = $derived(y.ticks(6));

  function symbolLabel(w: number[]): string {
    const idx = w.indexOf(Math.max(...w));
    return holdings[idx]?.yahoo_symbol ?? '';
  }
</script>

<div class="card">
  <div class="flex items-baseline justify-between mb-2">
    <h2 class="text-sm font-semibold text-slate-700">Efficient Frontier</h2>
    <span class="text-xs text-slate-500">{cloud.length.toLocaleString()} portfolios · tap to select</span>
  </div>
  <svg
    bind:this={svgEl}
    viewBox={`0 0 ${W} ${H}`}
    class="w-full h-auto touch-manipulation select-none"
    role="img"
    aria-label="Efficient frontier scatter and envelope"
    onpointerdown={handlePointer}
  >
    <g transform={`translate(${M.left},${M.top})`}>
      <!-- grid + axes -->
      {#each xTicks as t}
        <line x1={x(t)} x2={x(t)} y1={0} y2={ih} stroke="#e2e8f0" stroke-width="1" />
        <text x={x(t)} y={ih + 16} text-anchor="middle" font-size="11" fill="#64748b">
          {formatPercent(t, 0)}
        </text>
      {/each}
      {#each yTicks as t}
        <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke="#e2e8f0" stroke-width="1" />
        <text x={-6} y={y(t) + 3} text-anchor="end" font-size="11" fill="#64748b">
          {formatPercent(t, 0)}
        </text>
      {/each}
      <text x={iw / 2} y={ih + 38} text-anchor="middle" font-size="12" fill="#334155">
        Annualized volatility (σ)
      </text>
      <text
        transform={`translate(-44,${ih / 2}) rotate(-90)`}
        text-anchor="middle" font-size="12" fill="#334155"
      >
        Expected return (μ)
      </text>

      <!-- cloud -->
      {#each cloud as p}
        <circle cx={x(p.sigma)} cy={y(p.r)} r="2.2" fill={color(p.sharpe)} fill-opacity="0.35" />
      {/each}

      <!-- envelope -->
      <path d={envPath} fill="none" stroke="#0f172a" stroke-width="2.5" />

      <!-- corner assets (single-holding portfolios) -->
      {#each holdings as h (h.yahoo_symbol)}
        <g transform={`translate(${x(h.ann_volatility)},${y(h.expected_return)})`}>
          <circle r="4.5" fill="white" stroke="#0f172a" stroke-width="1.5" />
          <text x="7" y="4" font-size="10" font-weight="600" fill="#0f172a" class="font-mono">
            {h.yahoo_symbol}
          </text>
        </g>
      {/each}

      <!-- markers: min-vol, max-sharpe -->
      <g transform={`translate(${x(minVol.sigma)},${y(minVol.r)})`}>
        <circle r="6" fill="#0ea5e9" stroke="white" stroke-width="2" />
        <text x="9" y="-6" font-size="10" fill="#0369a1" font-weight="600">min σ</text>
      </g>
      <g transform={`translate(${x(maxSharpe.sigma)},${y(maxSharpe.r)})`}>
        <circle r="6" fill="#f59e0b" stroke="white" stroke-width="2" />
        <text x="9" y="14" font-size="10" fill="#b45309" font-weight="600">max Sharpe</text>
      </g>

      <!-- selection -->
      {#if selected}
        <g transform={`translate(${x(selected.sigma)},${y(selected.r)})`}>
          <circle r="10" fill="none" stroke="#0f172a" stroke-width="2" stroke-dasharray="3 2" />
          <circle r="4" fill="#0f172a" />
        </g>
      {/if}
    </g>
  </svg>
  {#if selected}
    <div class="text-xs text-slate-600 mt-1">
      Selected: σ = {formatPercent(selected.sigma)} · E[r] = {formatPercent(selected.r)} ·
      Sharpe = {selected.sharpe.toFixed(2)} · top: <span class="font-mono">{symbolLabel(selected.w)}</span>
    </div>
  {/if}
</div>
