<script lang="ts">
  /** Labeled select. */
  interface Props {
    label: string;
    value: string;
    options: Array<{ value: string; label: string }>;
    help?: string;
  }
  let { label, value = $bindable(), options, help }: Props = $props();
  const id = $props.id();
</script>

<div class="flex flex-col">
  <label for={id} class="field-label normal-case tracking-normal text-[13px] text-slate-700">{label}</label>
  <select {id} class="input" bind:value>
    {#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
  </select>
  {#if help}<p class="text-xs text-slate-500 mt-1">{help}</p>{/if}
</div>
