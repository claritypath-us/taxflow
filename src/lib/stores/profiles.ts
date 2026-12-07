import { get, writable } from 'svelte/store';
import {
  blankProfile, newId, normalizeProfile, profileFromTemplate,
  type TaxProfile, type TemplateId,
} from '../profile/types';
import {
  dbDeleteProfile, dbGetActiveId, dbListProfiles, dbPutProfile, dbSetActiveId, requestPersistence,
} from '../profile/db';

/** The profile every tab reads from and edits. Bind inputs to `$activeProfile.<path>`. */
export const activeProfile = writable<TaxProfile>(blankProfile('Loading…'));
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
  if (hydrating) return;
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
  hydrating = false;
  if (persist) {
    await dbPutProfile(p);
    profileList.update(l => [p, ...l.filter(x => x.id !== p.id)]);
  }
  await dbSetActiveId(p.id);
}

/** Load profiles from IndexedDB; seed a first profile on first run. */
export async function initProfiles(): Promise<void> {
  storagePersistent.set(await requestPersistence().catch(() => false));
  let list = await dbListProfiles().catch(() => []);
  list = list.map(normalizeProfile);
  if (list.length === 0) {
    const first = profileFromTemplate('retired-hnw', 'My profile');
    await dbPutProfile(first);
    list = [first];
  }
  profileList.set(list);
  const activeId = await dbGetActiveId().catch(() => null);
  const chosen = list.find(p => p.id === activeId) ?? list[0];
  await activate(chosen, false);
  profilesReady.set(true);
}

/** Switch to another saved profile (flushes pending edits first). */
export async function switchProfile(id: string): Promise<void> {
  await flush();
  const target = get(profileList).find(p => p.id === id);
  if (target) await activate(target, false);
}

/** Create a new profile from a template and open it. */
export async function createProfile(template: TemplateId, name: string): Promise<void> {
  await flush();
  await activate(profileFromTemplate(template, name), true);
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
  if (get(activeProfile).id === id) {
    if (rest.length > 0) await activate(rest[0], false);
    else await activate(blankProfile('My profile'), true);
  }
}

/** Write any debounced edit immediately. */
export async function flush(): Promise<void> {
  clearTimeout(timer);
  const p = get(activeProfile);
  if (get(saveState) === 'saving') {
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
    if (n === items.length) await activate(p, false);
  }
  return n;
}
