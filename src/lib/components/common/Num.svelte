<script lang="ts">
  import { tick } from 'svelte';
  /**
   * Labeled numeric input with currency / percent / integer formatting.
   * Stores the raw number (percent kind stores 0.06 for "6").
   */
  interface Props {
    label: string;
    value: number;
    kind?: 'usd' | 'pct' | 'int';
    min?: number;
    max?: number;
    help?: string;
    suffix?: string;
  }
  let { label, value = $bindable(), kind = 'usd', min, max, help, suffix }: Props = $props();

  const id = $props.id();
  let focused = $state(false);
  let text = $state('');

  const scale = $derived(kind === 'pct' ? 100 : 1);

  /** Format a stored number for display while not editing. */
  function show(v: number): string {
    if (!Number.isFinite(v)) return '';
    const d = kind === 'pct' ? Math.round(v * 100 * 1000) / 1000 : v;
    return kind === 'usd' ? Math.round(d).toLocaleString('en-US') : String(d);
  }

  const shown = $derived(focused ? text : show(value));

  /**
   * Switch to the unformatted number for editing. Rewriting the text drops the
   * browser's selection, so select it again or typing would append to it.
   */
  async function onFocus(e: FocusEvent): Promise<void> {
    const input = e.currentTarget as HTMLInputElement;
    focused = true;
    text = String(Math.round(value * scale * 1000) / 1000);
    await tick();
    input.select();
  }

  function onInput(e: Event): void {
    text = (e.currentTarget as HTMLInputElement).value;
    const n = Number(text.replace(/[$,%\s,]/g, ''));
    if (text.trim() === '') { value = 0; return; }
    if (!Number.isFinite(n)) return;
    let v = n / scale;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    value = v;
  }
</script>

<div class="flex flex-col">
  <label for={id} class="field-label normal-case tracking-normal text-[13px] text-slate-700">
    {label}
  </label>
  <div class="relative">
    {#if kind === 'usd'}<span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">$</span>{/if}
    <input
      {id}
      class="input {kind === 'usd' ? 'pl-7' : ''} {kind === 'pct' || suffix ? 'pr-10' : ''} text-right tabular-nums"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      value={shown}
      onfocus={onFocus}
      onblur={() => (focused = false)}
      oninput={onInput}
    />
    {#if kind === 'pct' || suffix}
      <span class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">{suffix ?? '%'}</span>
    {/if}
  </div>
  {#if help}<p class="text-xs text-slate-500 mt-1">{help}</p>{/if}
</div>
