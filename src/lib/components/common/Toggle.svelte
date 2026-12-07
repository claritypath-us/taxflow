<script lang="ts">
  /** Labeled checkbox row with a 44px touch target. */
  interface Props {
    label: string;
    checked: boolean;
    help?: string;
  }
  let { label, checked = $bindable(), help }: Props = $props();
</script>

<label class="flex items-start gap-3 min-h-11 py-2 cursor-pointer">
  <input type="checkbox" class="mt-1 h-5 w-5 accent-teal-700" bind:checked />
  <span>
    <span class="text-[13px] text-slate-800">{label}</span>
    {#if help}<span class="block text-xs text-slate-500">{help}</span>{/if}
  </span>
</label>
