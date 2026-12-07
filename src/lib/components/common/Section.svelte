<script lang="ts">
  import type { Snippet } from 'svelte';
  /** Collapsible numbered card used to order the tax profile logically. */
  interface Props {
    n: number;
    title: string;
    blurb?: string;
    open?: boolean;
    id?: string;
    children: Snippet;
  }
  let { n, title, blurb, open = false, id, children }: Props = $props();
</script>

<details class="card group p-0 md:p-0" {open} {id}>
  <summary class="flex items-center gap-3 px-4 md:px-5 py-3 cursor-pointer list-none select-none">
    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white text-sm font-semibold">{n}</span>
    <span class="flex-1 min-w-0">
      <span class="block h-section">{title}</span>
      {#if blurb}<span class="block text-xs text-slate-500">{blurb}</span>{/if}
    </span>
    <span class="text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
  </summary>
  <div class="px-4 md:px-5 pb-5 pt-1 border-t border-slate-100">
    {@render children()}
  </div>
</details>
