<script lang="ts">
  import type { ExportBundle } from '../../ef/export';
  import { downloadJson, printReport } from '../../ef/export';

  interface Props { bundle: () => ExportBundle; }
  let { bundle }: Props = $props();

  let printing = $state(false);

  async function handlePrint() {
    printing = true;
    try { await printReport(bundle()); } finally { printing = false; }
  }
</script>

<div class="card no-print flex flex-wrap items-center gap-2 justify-end">
  <button class="btn-ghost" onclick={() => downloadJson(bundle())}>Download JSON</button>
  <button class="btn-ghost" onclick={handlePrint} disabled={printing}>
    {printing ? 'Rendering PDF…' : 'Print PDF Report'}
  </button>
</div>
