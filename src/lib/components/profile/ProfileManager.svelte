<script lang="ts">
  import {
    activeProfile, profileList, switchProfile, createProfile, duplicateActive, removeProfile,
    exportProfiles, importProfiles, saveState, storagePersistent,
  } from '../../stores/profiles';
  import { TEMPLATES, type TemplateId } from '../../profile/types';

  let newTemplate = $state<TemplateId>('blank');
  let message = $state('');
  let fileInput: HTMLInputElement;

  /** Prompt for a name, then run `fn` with it. */
  function ask(promptText: string, initial: string, fn: (name: string) => Promise<void>): void {
    const name = window.prompt(promptText, initial)?.trim();
    if (name) void fn(name);
  }

  function download(all: boolean): void {
    const blob = new Blob([exportProfiles(all)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = all ? 'taxflow-profiles.json' : `taxflow-${$activeProfile.name.replace(/\W+/g, '-').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function onImport(e: Event): Promise<void> {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      const n = await importProfiles(await f.text());
      message = `Imported ${n} profile${n === 1 ? '' : 's'}.`;
    } catch {
      message = 'That file is not a TaxFlow export.';
    }
    (e.currentTarget as HTMLInputElement).value = '';
  }

  function remove(): void {
    if (window.confirm(`Delete "${$activeProfile.name}" from this device? This cannot be undone.`)) {
      void removeProfile($activeProfile.id);
    }
  }
</script>

<section class="card space-y-4" aria-labelledby="pm-h">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 id="pm-h" class="h-section">Saved profiles</h2>
    <span class="chip {$saveState === 'error' ? 'bg-red-100 text-red-800' : 'bg-teal-50 text-teal-800'}" aria-live="polite">
      {$saveState === 'saving' ? 'Saving…' : $saveState === 'error' ? 'Could not save' : 'Saved on this device'}
    </span>
  </div>

  <div class="grid gap-3 md:grid-cols-2">
    <div>
      <label for="pm-sel" class="field-label">Active profile</label>
      <select id="pm-sel" class="input" value={$activeProfile.id} onchange={(e) => switchProfile(e.currentTarget.value)}>
        {#each $profileList as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </div>
    <div>
      <label for="pm-name" class="field-label">Profile name</label>
      <input id="pm-name" class="input" bind:value={$activeProfile.name} maxlength="60" />
    </div>
    <div class="md:col-span-2">
      <label for="pm-notes" class="field-label">Notes</label>
      <textarea id="pm-notes" class="input py-2 min-h-20" bind:value={$activeProfile.notes} placeholder="Assumptions, what-if purpose…"></textarea>
    </div>
  </div>

  <div class="flex flex-wrap gap-2 items-end">
    <div class="flex gap-2 items-end">
      <div>
        <label for="pm-tpl" class="field-label">New from template</label>
        <select id="pm-tpl" class="input" bind:value={newTemplate}>
          {#each TEMPLATES as t (t.id)}<option value={t.id}>{t.label}</option>{/each}
        </select>
      </div>
      <button class="btn-primary" onclick={() => ask('Name for the new profile', TEMPLATES.find(t => t.id === newTemplate)?.label ?? '', (n) => createProfile(newTemplate, n))}>New</button>
    </div>
    <button class="btn-ghost" onclick={() => ask('Save a copy as…', `${$activeProfile.name} copy`, duplicateActive)}>Save as copy</button>
    <button class="btn-ghost" onclick={() => download(false)}>Export</button>
    <button class="btn-ghost" onclick={() => download(true)}>Export all</button>
    <button class="btn-ghost" onclick={() => fileInput.click()}>Import</button>
    <button class="btn-danger" onclick={remove}>Delete</button>
    <input bind:this={fileInput} type="file" accept="application/json,.json" class="hidden" onchange={onImport} />
  </div>

  <p class="text-xs text-slate-500">
    Profiles are stored only in this browser (IndexedDB){$storagePersistent ? ', marked persistent' : ''}.
    Nothing is sent to a server. Clearing site data deletes them, so use Export to back up or move to another device.
  </p>
  {#if message}<p class="text-sm text-teal-800" role="status">{message}</p>{/if}
</section>
