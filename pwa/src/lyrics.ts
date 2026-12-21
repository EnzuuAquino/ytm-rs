// Songs' lyrics: asked from the server only when they're shown or a song is downloaded, and
// kept on the phone (IndexedDB "ytml-lyrics", apart from downloads' "ytml" so that one's
// version and the service worker stay as they are). Downloaded songs keep theirs for good.

import { useEffect, useState } from "react";
import { ApiError, authHeader } from "./api";
import { fresh, KEEP, toForget, type Kept, type LyricsData } from "./lyricscore";
import { downloads } from "./downloads";
import type { Track } from "./types";

const DB = "ytml-lyrics";
const STORE = "lyrics";

interface Row extends Kept { id: string }

let opened: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    opened.catch(() => { opened = null; });
  }
  return opened;
}

function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = f(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/** Kept in memory too, for going back and forth in the queue. */
const memory = new Map<string, Kept>();
/** One request per song at a time. */
const asking = new Map<string, Promise<LyricsData>>();

async function kept(id: string): Promise<Kept | undefined> {
  const m = memory.get(id);
  if (m) return m;
  const row = await run<Row>("readonly", (s) => s.get(id)).catch(() => undefined);
  if (row) memory.set(id, { data: row.data, saved: row.saved });
  return row;
}

async function keep(id: string, data: LyricsData) {
  const k: Kept = { data, saved: Date.now() };
  memory.set(id, k);
  try {
    await run("readwrite", (s) => s.put({ id, ...k } satisfies Row));
    const all = (await run<Row[]>("readonly", (s) => s.getAll())) ?? [];
    if (all.length > KEEP) {
      const gone = toForget(all, (x) => downloads.isDone(x) || downloads.song(x) != null);
      if (gone.length) await run("readwrite", (s) => { for (const g of gone) s.delete(g); });
    }
  } catch {
    // Not kept: they're asked again next time.
  }
}

async function ask(t: Track): Promise<LyricsData> {
  let r: Response;
  try {
    r = await fetch("/api/lyrics/" + encodeURIComponent(t.id), {
      method: "POST",
      headers: { ...authHeader(), "Content-Type": "application/json" },
      body: JSON.stringify(t),
    });
  } catch {
    throw new ApiError(0, "No hay conexión con el servidor");
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("ytml:unauthorized"));
    throw new ApiError(r.status, body.error || "HTTP " + r.status);
  }
  return { sources: Array.isArray(body.sources) ? body.sources : [] };
}

/** A song's lyrics: kept ones when fresh, else the server's (kept for next time); kept
 * ones even if old when the server can't answer. */
export async function lyricsFor(t: Track): Promise<LyricsData> {
  const k = await kept(t.id);
  if (k && fresh(k, Date.now(), downloads.isDone(t.id))) return k.data;
  let p = asking.get(t.id);
  if (!p) {
    p = ask(t).then(async (data) => { await keep(t.id, data); return data; });
    asking.set(t.id, p);
    p.finally(() => asking.delete(t.id)).catch(() => {});
  }
  try {
    return await p;
  } catch (e) {
    if (k) return k.data;
    throw e;
  }
}

/** Fetches and keeps a song's lyrics, for a download; quietly does nothing on failure. */
export function keepLyrics(t: Track) {
  lyricsFor(t).catch(() => {});
}

/** Whether a song's lyrics are kept on the phone. */
export async function hasLyrics(id: string): Promise<boolean> {
  return (await kept(id)) != null;
}

export type LyricsState =
  | { state: "loading" }
  | { state: "ok"; data: LyricsData }
  | { state: "error"; message: string };

/** The lyrics of `track` while `on`; nothing is asked while off. */
export function useLyrics(track: Track | null, on: boolean): LyricsState {
  const [st, setSt] = useState<LyricsState & { id?: string }>({ state: "loading" });
  const id = track?.id;
  useEffect(() => {
    if (!on || !track) return;
    let live = true;
    setSt({ state: "loading", id: track.id });
    lyricsFor(track).then(
      (data) => live && setSt({ state: "ok", data, id: track.id }),
      (e) => live && setSt({ state: "error", message: (e as Error).message, id: track.id }),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, on]);
  return st.id === id ? st : { state: "loading" };
}
