<script lang="ts">
  import type { Snippet } from 'svelte';
  /** Responsive field grid: 1 column at 375, 2 at 768, 3 at 1024. */
  let { children }: { children: Snippet } = $props();
</script>

<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3 mt-3">
  {@render children()}
</div>
