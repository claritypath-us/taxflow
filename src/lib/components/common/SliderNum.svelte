<script lang="ts">
  import Num from './Num.svelte';
  /** A slider and a number box that edit the same value. */
  interface Props {
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    kind?: 'usd' | 'pct' | 'int';
    help?: string;
    /** Highest value the box accepts; the slider itself stops at `max`. */
    boxMax?: number;
    onchange: (v: number) => void;
  }
  let { label, value, min, max, step, kind = 'usd', help, boxMax, onchange }: Props = $props();
</script>

<div>
  <div class="grid grid-cols-[1fr_8.5rem] gap-3 items-end">
    <input type="range" class="w-full accent-teal-700" aria-label={label} {min} {max} {step} value={Math.min(max, Math.max(min, value))}
      oninput={(e) => onchange(Number(e.currentTarget.value))} />
    <div class="order-first col-span-2 -mb-3 text-[13px] text-slate-700" aria-hidden="true">{label}</div>
    <div class="slider-box"><Num {label} {kind} max={boxMax} bind:value={() => value, onchange} /></div>
  </div>
  {#if help}<p class="text-xs text-slate-500 mt-1">{help}</p>{/if}
</div>

<style>
  /* The label is shown above the slider; keep the box's own one for screen readers only. */
  .slider-box :global(label) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
