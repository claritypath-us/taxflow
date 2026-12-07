<script lang="ts">
  import { profileList, switchProfile, createProfile, importProfiles, exportProfiles } from '../../stores/profiles';

  let message = $state('');
  let fileInput: HTMLInputElement;

  function create(): void {
    const name = window.prompt('Name for your new profile', '')?.trim();
    if (name) void createProfile(name);
  }

  async function onImport(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const n = await importProfiles(await f.text());
      message = `Imported ${n} profile${n === 1 ? '' : 's'}. Pick one below to open it.`;
    } catch {
      message = 'That file is not a TAXFLOW export.';
    }
    (e.currentTarget as HTMLInputElement).value = '';
  }

  function backup(): void {
    const blob = new Blob([exportProfiles(true)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'taxflow-profiles.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }
</script>

<section class="card space-y-4 max-w-2xl mx-auto" aria-labelledby="pp-h">
  <div>
    <h1 id="pp-h" class="text-xl font-semibold">Choose a tax profile</h1>
    <p class="text-sm text-slate-600 mt-1">
      Nothing is pre-filled. Open one of the profiles saved on this device, create a new one, or import a file.
      Profiles never leave your browser.
    </p>
  </div>

  {#if $profileList.length > 0}
    <ul class="divide-y divide-slate-100 border border-slate-200 rounded-lg" aria-label="Saved profiles">
      {#each $profileList as p (p.id)}
        <li>
          <button class="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-teal-50 min-h-14" onclick={() => switchProfile(p.id)}>
            <span class="min-w-0">
              <span class="block font-medium truncate">{p.name}</span>
              <span class="block text-xs text-slate-500">Edited {new Date(p.updatedAt).toLocaleDateString()}</span>
            </span>
            <span class="text-teal-800 text-sm font-medium shrink-0">Open →</span>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="text-sm text-slate-600 border border-dashed border-slate-300 rounded-lg p-4">No saved profiles on this device yet.</p>
  {/if}

  <div class="flex flex-wrap gap-2">
    <button class="btn-primary" onclick={create}>Create new profile</button>
    <button class="btn-ghost" onclick={() => fileInput.click()}>Import file</button>
    {#if $profileList.length > 0}<button class="btn-ghost" onclick={backup}>Export all</button>{/if}
    <input bind:this={fileInput} type="file" accept="application/json,.json" class="hidden" onchange={onImport} />
  </div>
  {#if message}<p class="text-sm text-teal-800" role="status">{message}</p>{/if}
</section>
