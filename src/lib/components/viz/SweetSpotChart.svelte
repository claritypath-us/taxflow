<script lang="ts">
  import { line, scaleLinear } from 'd3';
  import type { AmountPoint } from '../../sim/whatIf';
  import { fullUsd, shortUsd, signedUsd, VIZ } from './format';

  /** Gain from converting at each yearly amount, with the user's position and the best one marked. */
  interface Props {
    curve: AmountPoint[];
    best: AmountPoint;
    you: AmountPoint;
    /** Yearly amount that uses up this year's room under the subsidy limit; 0 = not applicable. */
    room: number;
    liveUntil: number;
    onpick: (amount: number) => void;
  }
  let { curve, best, you, room, liveUntil, onpick }: Props = $props();

  const H = 320;
  const M = { top: 58, right: 16, bottom: 44, left: 58 };
  let width = $state(640);
  let hover = $state<AmountPoint | null>(null);

  const iw = $derived(Math.max(200, width - M.left - M.right));
  const ih = H - M.top - M.bottom;
  /** The curve with the user's own point added, so the marker always sits on the line. */
  const pts = $derived([...curve.filter(p => p.amount !== you.amount), you].sort((a, b) => a.amount - b.amount));
  const x = $derived(scaleLinear([0, pts[pts.length - 1].amount], [0, iw]));
  const y = $derived(scaleLinear([Math.min(0, ...pts.map(p => p.gain)), Math.max(1000, ...pts.map(p => p.gain))], [ih, 0]).nice(5));
  const path = $derived(line<AmountPoint>(p => x(p.amount), p => y(p.gain))(pts) ?? '');
  /** Keep marker labels inside the plot. */
  const anchor = (px: number): 'start' | 'middle' | 'end' => (px < 90 ? 'start' : px > iw - 90 ? 'end' : 'middle');

  /** Find the tested amount nearest the pointer. */
  function nearest(e: PointerEvent | MouseEvent): AmountPoint {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const a = x.invert(((e.clientX - box.left) / box.width) * iw);
    return pts.reduce((m, p) => (Math.abs(p.amount - a) < Math.abs(m.amount - a) ? p : m), pts[0]);
  }
</script>

<div bind:clientWidth={width}>
  <p class="text-sm text-slate-600 min-h-6" aria-live="off">
    {#if hover}Converting <strong>{fullUsd(hover.amount)}</strong> a year: <strong>{signedUsd(hover.gain)}</strong> at {liveUntil}
    {:else}Point at the line to read any amount. Click to move your slider there.{/if}
  </p>
  <svg {width} height={H} role="img" aria-label={`Gain by yearly amount. You: ${fullUsd(you.amount)} gives ${signedUsd(you.gain)}. Best: ${fullUsd(best.amount)} gives ${signedUsd(best.gain)}.`}>
    <g transform={`translate(${M.left},${M.top})`}>
      {#if room > 0 && room < x.domain()[1]}
        <rect x={x(room)} y={0} width={iw - x(room)} height={ih} fill="#fef3c7" opacity="0.6" />
        <text x={Math.min(x(room) + 6, iw - 4)} y={ih - 8} text-anchor={x(room) > iw - 150 ? 'end' : 'start'} font-size="12" fill="#78350f">Subsidy lost this year →</text>
      {/if}
      {#each y.ticks(5) as t (t)}
        <line x1={0} x2={iw} y1={y(t)} y2={y(t)} stroke={t === 0 ? VIZ.text : VIZ.grid} />
        <text x={-8} y={y(t)} dy="0.32em" text-anchor="end" font-size="12" fill={VIZ.text}>{shortUsd(t)}</text>
      {/each}
      {#each x.ticks(iw < 420 ? 4 : 7) as t (t)}
        <text x={x(t)} y={ih + 18} text-anchor="middle" font-size="12" fill={VIZ.text}>{shortUsd(t)}</text>
      {/each}
      <text x={iw / 2} y={ih + 38} text-anchor="middle" font-size="12" fill={VIZ.text}>Converted per year</text>

      <path d={path} fill="none" stroke={VIZ.muted} stroke-width="2" stroke-linejoin="round" />

      <line x1={x(best.amount)} x2={x(best.amount)} y1={-14} y2={y(best.gain)} stroke={VIZ.best} stroke-dasharray="3 3" />
      <text x={x(best.amount)} y={-20} text-anchor={anchor(x(best.amount))} font-size="13" font-weight="600" fill={VIZ.ink} stroke="white" stroke-width="4" paint-order="stroke">★ Best: {shortUsd(best.amount)} → {signedUsd(best.gain)}</text>
      <circle cx={x(best.amount)} cy={y(best.gain)} r="7" fill={VIZ.best} stroke="white" stroke-width="2" />

      <line x1={x(you.amount)} x2={x(you.amount)} y1={-36} y2={ih} stroke={VIZ.you} stroke-width="1.5" />
      <text x={x(you.amount)} y={-42} text-anchor={anchor(x(you.amount))} font-size="13" font-weight="600" fill={VIZ.ink} stroke="white" stroke-width="4" paint-order="stroke">● You: {shortUsd(you.amount)} → {signedUsd(you.gain)}</text>
      <circle cx={x(you.amount)} cy={y(you.gain)} r="8" fill={VIZ.you} stroke="white" stroke-width="2" />

      {#if hover}<circle cx={x(hover.amount)} cy={y(hover.gain)} r="4" fill={VIZ.ink} />{/if}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <rect x={0} y={0} width={iw} height={ih} fill="transparent" class="cursor-pointer"
        onpointermove={(e) => (hover = nearest(e))} onpointerleave={() => (hover = null)} onclick={(e) => onpick(nearest(e).amount)} />
    </g>
  </svg>
</div>
