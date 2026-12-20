<script lang="ts">
  /** Multi-series line chart over age, with legend, markers and a hover readout. */
  import { max, min } from 'd3';
  import { usd, usdShort } from './format';

  /** One line; `values[i]` belongs to `ages[i]`. */
  interface Line { label: string; color: string; values: number[] }
  interface Props {
    ages: number[];
    lines: Line[];
    markers?: Array<{ age: number; label: string }>;
    label: string;
  }
  let { ages, lines, markers = [], label }: Props = $props();

  let width = $state(600);
  let hover = $state<number | null>(null);
  const height = 260;
  const m = { top: 18, right: 12, bottom: 28, left: 56 };
  const inner = $derived(Math.max(10, width - m.left - m.right));
  const lo = $derived(Math.min(0, min(lines, l => min(l.values)) ?? 0));
  const hi = $derived(Math.max(1, max(lines, l => max(l.values)) ?? 1));
  const x = (age: number): number => m.left + ((age - ages[0]) / Math.max(1, ages[ages.length - 1] - ages[0])) * inner;
  const y = (v: number): number => m.top + (1 - (v - lo) / (hi - lo)) * (height - m.top - m.bottom);
  const ticks = $derived([0, 1, 2, 3, 4].map(i => lo + ((hi - lo) * i) / 4));
  const xTicks = $derived(ages.filter(a => a % (width < 500 ? 10 : 5) === 0));

  function move(e: PointerEvent): void {
    const box = (e.currentTarget as SVGElement).getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left - m.left) / inner) * (ages.length - 1));
    hover = Math.max(0, Math.min(ages.length - 1, i));
  }
</script>

<div bind:clientWidth={width}>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
    {#each lines as l (l.label)}
      <span class="inline-flex items-center gap-1"><span class="inline-block h-0.5 w-4" style:background={l.color}></span>{l.label}</span>
    {/each}
  </div>
  <svg {width} {height} role="img" aria-label={label} onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)} class="block touch-pan-y">
    {#each ticks as t (t)}
      <line x1={m.left} x2={m.left + inner} y1={y(t)} y2={y(t)} stroke="#e2e8f0" />
      <text x={m.left - 6} y={y(t) + 4} text-anchor="end" font-size="11" fill="#666">{usdShort(t)}</text>
    {/each}
    <line x1={m.left} x2={m.left + inner} y1={y(0)} y2={y(0)} stroke="#94a3b8" />
    {#each xTicks as a (a)}
      <text x={x(a)} y={height - 10} text-anchor="middle" font-size="11" fill="#666">{a}</text>
    {/each}
    {#each markers as mk (mk.label)}
      {#if mk.age >= ages[0] && mk.age <= ages[ages.length - 1]}
        <line x1={x(mk.age)} x2={x(mk.age)} y1={m.top} y2={height - m.bottom} stroke="#94a3b8" stroke-dasharray="3 3" />
        <text x={x(mk.age) + 3} y={m.top - 6} font-size="10" fill="#666">{mk.label}</text>
      {/if}
    {/each}
    {#each lines as l (l.label)}
      <polyline fill="none" stroke={l.color} stroke-width="2" points={l.values.map((v, i) => `${x(ages[i])},${y(v)}`).join(' ')} />
    {/each}
    {#if hover !== null && ages[hover] !== undefined}
      <line x1={x(ages[hover])} x2={x(ages[hover])} y1={m.top} y2={height - m.bottom} stroke="#334155" />
      {#each lines as l (l.label)}
        <circle cx={x(ages[hover])} cy={y(l.values[hover])} r="4" fill={l.color} stroke="#fff" stroke-width="2" />
      {/each}
    {/if}
  </svg>
  <p class="text-xs text-slate-600 min-h-10" aria-live="polite">
    {#if hover !== null && ages[hover] !== undefined}
      <strong>Age {ages[hover]}:</strong>
      {#each lines as l, i (l.label)}{i ? ' · ' : ' '}{l.label} {usd(l.values[hover])}{/each}
    {:else}
      Hover or tap the chart for values.
    {/if}
  </p>
</div>
