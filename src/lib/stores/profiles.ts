import { get, writable } from 'svelte/store';
import { blankProfile, newId, normalizeProfile, type TaxProfile } from '../profile/types';
import { dbDeleteProfile, dbListProfiles, dbPutProfile, requestPersistence } from '../profile/db';

/**
 * The profile every tab reads from and edits. Bind inputs to `$activeProfile.<path>`.
 * Holds an empty placeholder (never saved) until the user picks or creates a profile;
 * check `hasActive` before showing anything that depends on it.
 */
export const activeProfile = writable<TaxProfile>(blankProfile('No profile'));
/** True only after the user explicitly opened or created a profile this session. */
export const hasActive = writable(false);
/** All saved profiles (summary list for the switcher). */
export const profileList = writable<TaxProfile[]>([]);
/** True once IndexedDB has been read. */
export const profilesReady = writable(false);
/** 'saved' | 'saving' | 'error' — shown in the header. */
export const saveState = writable<'saved' | 'saving' | 'error'>('saved');
/** Whether the browser granted persistent storage. */
export const storagePersistent = writable(false);

let hydrating = true;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Persist the active profile shortly after the last edit. */
activeProfile.subscribe(p => {
  if (hydrating || !get(hasActive)) return;
  saveState.set('saving');
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const stamped = { ...p, updatedAt: Date.now() };
      await dbPutProfile(stamped);
      profileList.update(l => [stamped, ...l.filter(x => x.id !== stamped.id)]);
      saveState.set('saved');
    } catch {
      saveState.set('error');
    }
  }, 400);
});

/** Replace the active profile without triggering an autosave of the old one. */
async function activate(p: TaxProfile, persist: boolean): Promise<void> {
  clearTimeout(timer);
  hydrating = true;
  activeProfile.set(p);
  hasActive.set(true);
  hydrating = false;
  saveState.set('saved');
  if (persist) {
    await dbPutProfile(p);
    profileList.update(l => [p, ...l.filter(x => x.id !== p.id)]);
  }
}

/** Close the open profile (saving it first) and return to the picker. */
export async function closeProfile(): Promise<void> {
  await flush();
  hydrating = true;
  hasActive.set(false);
  activeProfile.set(blankProfile('No profile'));
  hydrating = false;
}

/**
 * Load the saved-profile list from IndexedDB. Nothing is opened automatically:
 * the user must pick a profile or create one, so no one's data appears by default.
 */
export async function initProfiles(): Promise<void> {
  storagePersistent.set(await requestPersistence().catch(() => false));
  const list = (await dbListProfiles().catch(() => [])).map(normalizeProfile);
  profileList.set(list);
  profilesReady.set(true);
}

/** Switch to another saved profile (flushes pending edits first). */
export async function switchProfile(id: string): Promise<void> {
  await flush();
  const target = get(profileList).find(p => p.id === id);
  if (target) await activate(target, false);
}

/** Create a new empty profile and open it. */
export async function createProfile(name: string): Promise<void> {
  await flush();
  await activate(blankProfile(name), true);
}

/** Duplicate the active profile ("save as"). */
export async function duplicateActive(name: string): Promise<void> {
  await flush();
  const copy = structuredClone(get(activeProfile));
  copy.id = newId();
  copy.name = name;
  copy.createdAt = copy.updatedAt = Date.now();
  await activate(copy, true);
}

/** Delete a profile; opens another (or a fresh one) if it was active. */
export async function removeProfile(id: string): Promise<void> {
  await dbDeleteProfile(id);
  const rest = get(profileList).filter(p => p.id !== id);
  profileList.set(rest);
  if (get(hasActive) && get(activeProfile).id === id) await closeProfile();
}

/** Write any debounced edit immediately. */
export async function flush(): Promise<void> {
  clearTimeout(timer);
  const p = get(activeProfile);
  if (get(hasActive) && get(saveState) === 'saving') {
    const stamped = { ...p, updatedAt: Date.now() };
    await dbPutProfile(stamped);
    profileList.update(l => [stamped, ...l.filter(x => x.id !== stamped.id)]);
    saveState.set('saved');
  }
}

/** Serialize one or all profiles as a downloadable JSON string. */
export function exportProfiles(all: boolean): string {
  const profiles = all ? get(profileList) : [get(activeProfile)];
  return JSON.stringify({ app: 'taxflow', version: 1, profiles }, null, 2);
}

/**
 * Import profiles from JSON produced by `exportProfiles`.
 * @param text File contents.
 * @returns Number of profiles imported.
 */
export async function importProfiles(text: string): Promise<number> {
  const parsed = JSON.parse(text) as { profiles?: Partial<TaxProfile>[] } | Partial<TaxProfile>[];
  const items = Array.isArray(parsed) ? parsed : parsed.profiles ?? [];
  let n = 0;
  for (const raw of items) {
    const p = normalizeProfile(raw);
    p.id = newId();
    p.name = `${p.name} (imported)`;
    await dbPutProfile(p);
    profileList.update(l => [p, ...l]);
    n++;
  }
  return n;
}
