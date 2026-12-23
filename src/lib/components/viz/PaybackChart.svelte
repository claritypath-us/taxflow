<script lang="ts">
  import { line, scaleLinear } from 'd3';
  import type { AgePoint } from '../../sim/whatIf';
  import { shortUsd, signedUsd, VIZ } from './format';

  /** How far ahead or behind converting leaves the household if life ends at each age. */
  interface Props {
    you: AgePoint[];
    /** Best ready-made plan, for comparison. */
    best: AgePoint[] | null;
    bestLabel: string;
    paybackAge: number | null;
    liveUntil: number;
    medicareAge: number;
    rmdAge: number;
    /** Age half of people like the user reach. */
    medianAge: number;
  }
  let { you, best, bestLabel, paybackAge, liveUntil, medicareAge, rmdAge, medianAge }: Props = $props();

  const H = 320;
  const M = { top: 52, right: 16, bottom: 44, left: 58 };
  let width = $state(640);
  let hoverAge = $state<number | null>(null);

  const iw = $derived(Math.max(200, width - M.left - M.right));
  const ih = H - M.top - M.bottom;
  const first = $derived(you[0].age);
  const lastAge = $derived(Math.max(liveUntil, Math.min(95, you[you.length - 1].age), medianAge));
  const mine = $derived(you.filter(p => p.age <= lastAge));
  const theirs = $derived((best ?? []).filter(p => p.age <= lastAge));
  const all = $derived([...mine, ...theirs].map(p => p.value));
  const x = $derived(scaleLinear([first, lastAge], [0, iw]));
  const y = $derived(scaleLinear([Math.min(-1000, ...all), Math.max(1000, ...all)], [ih, 0]).nice(5));
  const draw = $derived(line<AgePoint>(p => x(p.age), p => y(p.value)));
  const marks = $derived(
    [{ age: medicareAge, text: 'Medicare' }, { age: rmdAge, text: 'RMDs start' }, { age: medianAge, text: 'Half live to here' }]
      .filter(m => m.age > first && m.age <= lastAge),
  );
  const at = (pts: AgePoint[], age: number | null): AgePoint | undefined => pts.find(p => p.age === age);
  const payback = $derived(at(mine, paybackAge));

  /** Track the age under the pointer. */
  function move(e: PointerEvent): void {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    hoverAge = Math.round(x.invert(((e.clientX - box.left) / box.width) * iw));
  }
</script>

<div bind:clientWidth={width}>
  <p class="text-sm text-slate-600 min-h-6">
    {#if hoverAge != null && at(mine, hoverAge)}
      At age <strong>{hoverAge}</strong>: you <strong>{signedUsd(at(mine, hoverAge)!.value)}</strong>{#if at(theirs, hoverAge)}, {bestLabel} <strong>{signedUsd(at(theirs, hoverAge)!.value)}</strong>{/if}
    {:else}Above the zero line, converting has left you ahead.{/if}
  </p>
  <svg {width} height={H} role="img" aria-label={paybackAge ? `Converting is ahead from age ${paybackAge}` : 'Converting does not come out ahead'}>
    <g transform={`translate(${M.left},${M.top})`}>
      {#each y.ticks(5) as t (t)}
        <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? VIZ.text : VIZ.grid} stroke-width={t === 0 ? 1.5 : 1} />
        <text x={-8} y={y(t)} dy="0.32em" text-anchor="end" font-size="12" fill={VIZ.text}>{shortUsd(t)}</text>
      {/each}
      {#each x.ticks(iw < 420 ? 5 : 9) as t (t)}
        <text x={x(t)} y={ih + 18} text-anchor="middle" font-size="12" fill={VIZ.text}>{t}</text>
      {/each}
      <text x={iw / 2} y={ih + 38} text-anchor="middle" font-size="12" fill={VIZ.text}>If you live to this age</text>

      {#each marks as m, i (m.text)}
        <line x1={x(m.age)} x2={x(m.age)} y1={-6 - i * 14} y2={ih} stroke={VIZ.muted} stroke-dasharray="2 4" />
        <text x={x(m.age)} y={-10 - i * 14} text-anchor={x(m.age) > iw - 60 ? 'end' : x(m.age) < 40 ? 'start' : 'middle'} font-size="12" fill={VIZ.text}>{m.text} ({m.age})</text>
      {/each}
      <line x1={x(liveUntil)} x2={x(liveUntil)} y1={0} y2={ih} stroke={VIZ.ink} stroke-width="1.5" />

      {#if theirs.length}<path d={draw(theirs)} fill="none" stroke={VIZ.best} stroke-width="2" stroke-dasharray="6 4" />{/if}
      <path d={draw(mine)} fill="none" stroke={VIZ.you} stroke-width="2.5" stroke-linejoin="round" />
      {#if payback}<circle cx={x(payback.age)} cy={y(payback.value)} r="7" fill={VIZ.you} stroke="white" stroke-width="2" />{/if}

      {#if hoverAge != null}<line x1={x(hoverAge)} x2={x(hoverAge)} y1={0} y2={ih} stroke={VIZ.muted} />{/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <rect x={0} y={0} width={iw} height={ih} fill="transparent" onpointermove={move} onpointerleave={() => (hoverAge = null)} />
    </g>
  </svg>
  <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
    <span class="inline-flex items-center gap-1.5"><span class="w-5 border-t-[3px]" style:border-color={VIZ.you}></span>Your sliders</span>
    {#if theirs.length}<span class="inline-flex items-center gap-1.5"><span class="w-5 border-t-2 border-dashed" style:border-color={VIZ.best}></span>{bestLabel}</span>{/if}
    {#if payback}<span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-full" style:background={VIZ.you}></span>Paid back</span>{/if}
    <span class="inline-flex items-center gap-1.5"><span class="h-4 border-l-2" style:border-color={VIZ.ink}></span>Your lifespan slider</span>
  </div>
</div>
