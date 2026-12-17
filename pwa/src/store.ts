// The phone's IndexedDB "ytml": downloaded songs, their audio and covers.
// `sw.template.js` opens it too (for covers): keep its NAME, VERSION and stores in step.

export const NAME = "ytml";
export const VERSION = 1;

/** songs: one record per download (key: video id). groups: albums and playlists downloaded
 * (key: their id). parts: the audio while it comes, 1 MB each (key: "id:n"). audio: the
 * whole file once done (key: video id). covers: pictures (key: `coverKey`). */
export const STORES = ["songs", "groups", "parts", "audio", "covers"] as const;
export type StoreName = (typeof STORES)[number];

let opened: Promise<IDBDatabase> | null = null;

export function db(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("La base de datos está bloqueada por otra pestaña"));
    });
    opened.catch(() => { opened = null; });
  }
  return opened;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
}

export async function get<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  const d = await db();
  return done(d.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>;
}

export async function keys(store: StoreName): Promise<IDBValidKey[]> {
  const d = await db();
  return done(d.transaction(store).objectStore(store).getAllKeys());
}

export async function all<T>(store: StoreName): Promise<T[]> {
  const d = await db();
  return done(d.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
}

/** Several puts and deletes over some stores, all or nothing. */
export async function write(stores: StoreName[], run: (s: (name: StoreName) => IDBObjectStore) => void): Promise<void> {
  const d = await db();
  const tx = d.transaction(stores, "readwrite");
  run((name) => tx.objectStore(name));
  return finished(tx);
}

export function put(store: StoreName, key: IDBValidKey, value: unknown): Promise<void> {
  return write([store], (s) => s(store).put(value, key));
}

/** Every key from `prefix` up to `prefix` followed by anything (string keys). */
export function prefixRange(prefix: string): IDBKeyRange {
  return IDBKeyRange.bound(prefix, prefix + "\uffff");
}

export async function getRange<T>(store: StoreName, range: IDBKeyRange): Promise<{ key: IDBValidKey; value: T }[]> {
  const d = await db();
  const s = d.transaction(store).objectStore(store);
  const [keys, values] = await Promise.all([done(s.getAllKeys(range)), done(s.getAll(range))]);
  return keys.map((key, i) => ({ key, value: values[i] as T }));
}

export async function clearAll(): Promise<void> {
  await write([...STORES], (s) => { for (const n of STORES) s(n).clear(); });
}
