<script lang="ts">
  /** Stacked yearly bars showing where each year's cash comes from. */
  import type { ClaimYear } from '../../sim/claimAnalysis';
  import { SERIES, usd, usdShort } from './format';

  let { years }: { years: ClaimYear[] } = $props();

  const PARTS: Array<{ key: 'socialSecurity' | 'savingsDraw' | 'rmd' | 'otherIncome'; label: string; color: string }> = [
    { key: 'socialSecurity', label: 'Social Security', color: SERIES[0] },
    { key: 'savingsDraw', label: 'Withdrawn from savings', color: SERIES[1] },
    { key: 'rmd', label: 'Required distribution (RMD)', color: SERIES[2] },
    { key: 'otherIncome', label: 'Wages & pension', color: SERIES[3] },
  ];

  let width = $state(600);
  let hover = $state<number | null>(null);
  const height = 240;
  const m = { top: 8, right: 8, bottom: 26, left: 56 };
  const inner = $derived(Math.max(10, width - m.left - m.right));
  const total = (y: ClaimYear): number => PARTS.reduce((s, p) => s + y[p.key], 0);
  const hi = $derived(Math.max(1, ...years.map(total)));
  const step = $derived(inner / Math.max(1, years.length));
  const h = (v: number): number => (v / hi) * (height - m.top - m.bottom);
  const stacks = $derived(years.map(y => {
    let base = height - m.bottom;
    return PARTS.map(p => {
      const size = h(y[p.key]);
      base -= size;
      return { key: p.key, color: p.color, y: base, size };
    });
  }));
  const shown = $derived(hover === null ? null : years[hover]);
</script>

<div bind:clientWidth={width}>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
    {#each PARTS as p (p.key)}
      <span class="inline-flex items-center gap-1"><span class="inline-block h-3 w-3 rounded-sm" style:background={p.color}></span>{p.label}</span>
    {/each}
  </div>
  <svg {width} {height} role="img" aria-label="Yearly income by source" class="block" onpointerleave={() => (hover = null)}>
    {#each [0, 0.5, 1] as f (f)}
      <line x1={m.left} x2={m.left + inner} y1={height - m.bottom - h(hi * f)} y2={height - m.bottom - h(hi * f)} stroke="#e2e8f0" />
      <text x={m.left - 6} y={height - m.bottom - h(hi * f) + 4} text-anchor="end" font-size="11" fill="#666">{usdShort(hi * f)}</text>
    {/each}
    {#each years as y, i (y.age)}
      {#each stacks[i] as s (s.key)}
        {#if s.size > 0.5}
          <rect x={m.left + i * step + 1} y={s.y} width={Math.max(1, step - 2)} height={Math.max(0.5, s.size - 1)} fill={s.color} />
        {/if}
      {/each}
      <rect x={m.left + i * step} y={m.top} width={step} height={height - m.top - m.bottom} fill="transparent"
        role="presentation" onpointerenter={() => (hover = i)} onpointerdown={() => (hover = i)} />
      {#if y.age % (width < 500 ? 10 : 5) === 0}
        <text x={m.left + i * step + step / 2} y={height - 8} text-anchor="middle" font-size="11" fill="#666">{y.age}</text>
      {/if}
    {/each}
  </svg>
  <p class="text-xs text-slate-600 min-h-10" aria-live="polite">
    {#if shown}
      <strong>Age {shown.age}:</strong>
      {#each PARTS as p, i (p.key)}{i ? ' · ' : ' '}{p.label} {usd(shown[p.key])}{/each}
    {:else}
      Hover or tap a year for amounts.
    {/if}
  </p>
</div>
