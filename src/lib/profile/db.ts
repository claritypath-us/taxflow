import type { TaxProfile } from './types';

const DB_NAME = 'taxflow';
const DB_VERSION = 1;
const PROFILES = 'profiles';
const META = 'meta';

/** Open (and create on first run) the local IndexedDB database. */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROFILES)) db.createObjectStore(PROFILES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Run one request inside a transaction and resolve with its result. */
async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = run(t.objectStore(store));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error); };
  });
}

/** Read every saved profile (newest edit first). */
export async function dbListProfiles(): Promise<TaxProfile[]> {
  const all = await tx<TaxProfile[]>(PROFILES, 'readonly', s => s.getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Insert or replace one profile. */
export async function dbPutProfile(p: TaxProfile): Promise<void> {
  await tx(PROFILES, 'readwrite', s => s.put(p));
}

/** Delete one profile by id. */
export async function dbDeleteProfile(id: string): Promise<void> {
  await tx(PROFILES, 'readwrite', s => s.delete(id));
}

/** Read the id of the profile that was open last. */
export async function dbGetActiveId(): Promise<string | null> {
  const v = await tx<string | undefined>(META, 'readonly', s => s.get('activeId'));
  return v ?? null;
}

/** Remember which profile is open. */
export async function dbSetActiveId(id: string): Promise<void> {
  await tx(META, 'readwrite', s => s.put(id, 'activeId'));
}

/**
 * Ask the browser not to evict this origin's data under storage pressure.
 * @returns true when storage is (now) persistent.
 */
export async function requestPersistence(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
