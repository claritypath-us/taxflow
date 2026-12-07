<script lang="ts">
  interface Props {
    value: string;
    missing: string[];
    duplicates: string[];
    onSubmit: (raw: string) => void;
    loading?: boolean;
  }
  let { value = $bindable(''), missing, duplicates, onSubmit, loading = false }: Props = $props();

  function submit(e: SubmitEvent) {
    e.preventDefault();
    onSubmit(value);
  }
</script>

<form onsubmit={submit} class="card">
  <label for="tickers" class="field-label">Tickers (comma or space separated)</label>
  <div class="flex flex-col sm:flex-row gap-2">
    <input
      id="tickers"
      class="input font-mono"
      type="text"
      placeholder="SPY, VOO, GOOG, AAPL, MSFT, TLT, GLD"
      autocomplete="off"
      autocapitalize="characters"
      spellcheck="false"
      bind:value
    />
    <button class="btn-primary sm:w-40" type="submit" disabled={loading}>
      {loading ? 'Computing…' : 'Compute Frontier'}
    </button>
  </div>

  {#if missing.length > 0 || duplicates.length > 0}
    <div class="mt-3 space-y-1 text-sm">
      {#if missing.length > 0}
        <div class="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          <strong>Not in cache (ignored):</strong>
          <span class="font-mono">{missing.join(', ')}</span>
        </div>
      {/if}
      {#if duplicates.length > 0}
        <div class="text-slate-600 text-xs">
          Duplicates removed: <span class="font-mono">{duplicates.join(', ')}</span>
        </div>
      {/if}
    </div>
  {/if}
</form>
