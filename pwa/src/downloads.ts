// Downloads: songs' audio and covers kept on the phone (IndexedDB), to play with no
// connection. Two at a time, 1 MB per request, resumed where they stopped when the app
// opens again or the connection comes back. Only while the app is open: browsers don't
// promise to keep downloading in the background.

import { useEffect, useState, useSyncExternalStore } from "react";
import { api, ApiError, authHeader } from "./api";
import { CHUNK, contentRange, coverKey, isQuality, nextRange, PIECE_WAIT, type Quality } from "./dlcore";
import { hasLyrics, keepLyrics, lyricsFor } from "./lyrics";
import * as S from "./store";
import type { Link, Thumb, Track } from "./types";
import { thumb } from "./util";

export type State = "queued" | "downloading" | "done" | "error";

export interface Song {
  id: string;
  track: Track;
  quality: Quality;
  state: State;
  /** Bytes kept so far. */
  got: number;
  /** The file's size, once the server said it. */
  size: number | null;
  mime: string | null;
  error?: string;
  /** dB over YouTube's loudness target; `null`: YouTube doesn't say; missing: not asked yet. */
  loudness?: number | null;
  /** When it was asked for (ms), to download in order. */
  added: number;
}

/** An album or playlist downloaded as a whole. */
export interface Group {
  id: string;
  kind: "album" | "playlist";
  title: string;
  sub: string;
  artists: Link[];
  thumbs: Thumb[];
  /** Its songs, in order. */
  ids: string[];
  added: number;
}

export type GroupInfo = Omit<Group, "ids" | "added">;

const QUALITY_KEY = "ytml.dlQuality";
/** Downloads at once. */
const AT_ONCE = 2;
/** The cover size kept: the big player's. */
const COVER_PX = 544;

/** Between one downloaded song's loudness and the next (ms): each may take the server a
 * request to YouTube. */
const LOUDNESS_EVERY = 4000;

const partKey = (id: string, n: number) => `${id}:${String(n).padStart(6, "0")}`;

class Stopped extends Error {}

function isQuota(e: unknown): boolean {
  const name = (e as { name?: string } | null)?.name;
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new Stopped()); }, { once: true });
  });

/** Resolves once the phone says it's online (or at once if it is). */
const online = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (navigator.onLine) return resolve();
    const on = () => { window.removeEventListener("online", on); resolve(); };
    window.addEventListener("online", on);
    signal.addEventListener("abort", () => { window.removeEventListener("online", on); reject(new Stopped()); }, { once: true });
  });

class Downloads {
  private songs = new Map<string, Song>();
  private groups = new Map<string, Group>();
  private active = new Map<string, AbortController>();
  private listeners = new Set<() => void>();
  /** A new object on every change, for `useSyncExternalStore`. */
  private snap = { songs: this.songs as ReadonlyMap<string, Song>, groups: this.groups as ReadonlyMap<string, Group>, full: false };
  private full = false;
  readonly ready: Promise<void>;

  constructor() {
    this.ready = typeof indexedDB === "undefined" ? Promise.resolve() : this.init();
  }

  private async init() {
    try {
      const [songs, groups] = await Promise.all([S.all<Song>("songs"), S.all<Group>("groups")]);
      for (const s of songs) this.songs.set(s.id, s.state === "downloading" ? { ...s, state: "queued" } : s);
      for (const g of groups) this.groups.set(g.id, g);
      // Pieces of songs deleted while they were coming.
      const orphans = (await S.keys("parts")).filter((k) => !this.songs.has(String(k).replace(/:\d+$/, "")));
      if (orphans.length) await S.write(["parts"], (s) => { for (const k of orphans) s("parts").delete(k); });
    } catch (e) {
      console.warn("downloads:", e);
    }
    this.changed();
    window.addEventListener("online", () => { this.full = false; this.pump(); void this.backfillLyrics(); void this.backfillLoudness(); });
    this.pump();
    void this.backfillLyrics();
    void this.backfillLoudness();
  }

  /** How loud each downloaded song is, for the volume leveling (downloaded before Block 11,
   * or offline when they finished). Slowly; it stops without a connection, and a song
   * that fails waits until the app opens again. */
  private async backfillLoudness() {
    if (this.leveling) return;
    this.leveling = true;
    try {
      for (;;) {
        const s = [...this.songs.values()].find((s) => s.state === "done" && s.loudness === undefined && !this.unleveled.has(s.id));
        if (!s || !navigator.onLine) break;
        try {
          const { loudness_db } = await api.resolve(s.id, s.quality);
          const now = this.songs.get(s.id);
          if (now?.state === "done") await this.save({ ...now, loudness: loudness_db });
        } catch (e) {
          if (!(e instanceof ApiError) || e.status === 0 || e.status === 401) break;
          this.unleveled.add(s.id);
        }
        await new Promise((r) => setTimeout(r, LOUDNESS_EVERY));
      }
    } finally {
      this.leveling = false;
    }
  }
  private leveling = false;
  private unleveled = new Set<string>();

  /** Lyrics for downloaded songs that don't have them kept yet (downloaded before Block 8,
   * or offline when they finished): one at a time, only with a connection. */
  private async backfillLyrics() {
    if (this.backfilling || !navigator.onLine) return;
    this.backfilling = true;
    try {
      for (const s of [...this.songs.values()]) {
        if (s.state !== "done" || (await hasLyrics(s.id))) continue;
        if (!navigator.onLine) break;
        await lyricsFor(s.track).catch(() => {});
      }
    } finally {
      this.backfilling = false;
    }
  }
  private backfilling = false;

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => { this.listeners.delete(f); };
  };

  snapshot = () => this.snap;

  private changed() {
    this.snap = { songs: this.songs, groups: this.groups, full: this.full };
    for (const f of this.listeners) f();
  }

  get quality(): Quality {
    const q = localStorage.getItem(QUALITY_KEY);
    return isQuality(q) ? q : "normal";
  }

  setQuality(q: Quality) {
    localStorage.setItem(QUALITY_KEY, q);
    this.changed();
  }

  song(id: string): Song | undefined {
    return this.songs.get(id);
  }

  isDone(id: string): boolean {
    return this.songs.get(id)?.state === "done";
  }

  /** Keeps `s`, in memory and on the phone. */
  private async save(s: Song) {
    this.songs.set(s.id, s);
    this.changed();
    await S.put("songs", s.id, s);
  }

  /** Downloads `tracks` (those not downloaded or failed), as part of `group` if given. */
  async add(tracks: Track[], group?: GroupInfo) {
    await this.ready;
    const quality = this.quality;
    const now = Date.now();
    const fresh: Song[] = [];
    tracks.forEach((t, i) => {
      if (fresh.some((f) => f.id === t.id)) return;
      const old = this.songs.get(t.id);
      if (old && old.state !== "error") return;
      fresh.push(old ? { ...old, state: "queued", error: undefined } : { id: t.id, track: t, quality, state: "queued", got: 0, size: null, mime: null, added: now + i });
    });
    for (const s of fresh) this.songs.set(s.id, s);
    let g: Group | undefined;
    if (group) {
      const old = this.groups.get(group.id);
      const ids = tracks.map((t) => t.id);
      g = { ...group, ids: [...new Set([...ids, ...(old?.ids ?? []).filter((id) => !ids.includes(id))])], added: old?.added ?? now };
      this.groups.set(g.id, g);
    }
    this.full = false;
    this.changed();
    await S.write(["songs", "groups"], (s) => {
      for (const f of fresh) s("songs").put(f, f.id);
      if (g) s("groups").put(g, g.id);
    });
    // Ask the browser not to clear downloads when the phone runs short of space.
    navigator.storage?.persist?.().catch(() => {});
    if (group) void this.keepCover(group.thumbs);
    this.pump();
  }

  /** Tries failed ones again. */
  retry(ids?: string[]) {
    for (const s of this.songs.values()) {
      if (s.state === "error" && (!ids || ids.includes(s.id))) void this.save({ ...s, state: "queued", error: undefined });
    }
    this.full = false;
    this.pump();
  }

  /** Forgets songs: their audio, pieces and record (covers stay if another song uses them). */
  async remove(ids: string[]) {
    await this.ready;
    for (const id of ids) {
      this.active.get(id)?.abort();
      this.songs.delete(id);
    }
    for (const g of [...this.groups.values()]) {
      if (g.ids.every((id) => !this.songs.has(id))) this.groups.delete(g.id);
    }
    this.changed();
    const parts = await Promise.all(ids.map((id) => S.getRange<Blob>("parts", S.prefixRange(id + ":"))));
    const groups = new Set(this.groups.keys());
    await S.write(["songs", "audio", "parts", "groups"], (s) => {
      for (const id of ids) {
        s("songs").delete(id);
        s("audio").delete(id);
      }
      for (const list of parts) for (const p of list) s("parts").delete(p.key);
      // Groups left with no songs.
      s("groups").getAllKeys().onsuccess = (e) => {
        for (const k of (e.target as IDBRequest<IDBValidKey[]>).result) if (!groups.has(String(k))) s("groups").delete(k);
      };
    });
    await this.dropUnusedCovers();
    this.pump();
  }

  /** An album or playlist: its songs that no other downloaded group has. */
  async removeGroup(id: string) {
    const g = this.groups.get(id);
    if (!g) return;
    const elsewhere = new Set([...this.groups.values()].filter((o) => o.id !== id).flatMap((o) => o.ids));
    this.groups.delete(id);
    await this.remove(g.ids.filter((s) => !elsewhere.has(s) && this.songs.has(s)));
    await S.write(["groups"], (s) => s("groups").delete(id));
    this.changed();
  }

  async removeAll() {
    for (const c of this.active.values()) c.abort();
    this.songs.clear();
    this.groups.clear();
    this.changed();
    await S.clearAll();
  }

  /** The downloaded audio of `id`, or null. */
  async blob(id: string): Promise<Blob | null> {
    if (!this.isDone(id)) return null;
    try {
      return (await S.get<Blob>("audio", id)) ?? null;
    } catch {
      return null;
    }
  }

  /** Starts queued downloads, up to `AT_ONCE`. */
  private pump() {
    if (this.full) return;
    const waiting = [...this.songs.values()].filter((s) => s.state === "queued" && !this.active.has(s.id)).sort((a, b) => a.added - b.added);
    for (const s of waiting) {
      if (this.active.size >= AT_ONCE) break;
      const ctrl = new AbortController();
      this.active.set(s.id, ctrl);
      void this.run(s.id, ctrl.signal).finally(() => {
        if (this.active.get(s.id) === ctrl) this.active.delete(s.id);
        this.pump();
      });
    }
  }

  private async run(id: string, signal: AbortSignal) {
    let s = this.songs.get(id);
    if (!s) return;
    try {
      s = { ...s, state: "downloading" };
      await this.save(s);
      void this.keepCover(s.track.thumbs);
      for (;;) {
        const r = nextRange(s.got, s.size);
        if (!r) break;
        const piece = await this.piece(s, r.start, r.end, signal);
        if (signal.aborted || !this.songs.has(id)) throw new Stopped();
        if (piece.restart) {
          // The server's file changed (another format or size): start over.
          const old = await S.getRange<Blob>("parts", S.prefixRange(id + ":"));
          s = { ...s, got: 0, size: piece.size, mime: piece.mime };
          const next = s;
          await S.write(["parts", "songs"], (st) => {
            for (const p of old) st("parts").delete(p.key);
            st("songs").put(next, id);
          });
          this.songs.set(id, s);
          this.changed();
          continue;
        }
        s = { ...s, got: s.got + piece.blob.size, size: piece.size, mime: piece.mime };
        const next = s;
        await S.write(["parts", "songs"], (st) => {
          st("parts").put(piece.blob, partKey(id, Math.floor(r.start / CHUNK)));
          st("songs").put(next, id);
        });
        if (!this.songs.has(id)) throw new Stopped();
        this.songs.set(id, s);
        this.changed();
      }
      // All here: one file, and the pieces go.
      const parts = await S.getRange<Blob>("parts", S.prefixRange(id + ":"));
      const file = new Blob(parts.map((p) => p.value), { type: s.mime ?? "audio/webm" });
      if (file.size !== s.size) throw new Error(`faltan datos (${file.size} de ${s.size} bytes)`);
      const fin: Song = { ...s, state: "done", error: undefined };
      await S.write(["audio", "parts", "songs"], (st) => {
        st("audio").put(file, id);
        for (const p of parts) st("parts").delete(p.key);
        st("songs").put(fin, id);
      });
      if (this.songs.has(id)) this.songs.set(id, fin);
      this.changed();
      // Its lyrics too, to read them with no connection.
      keepLyrics(fin.track);
      void this.backfillLoudness();
    } catch (e) {
      if (e instanceof Stopped || signal.aborted || !this.songs.has(id)) return;
      const cur = this.songs.get(id) ?? s;
      if (isQuota(e)) {
        // No room: this one waits, and so do the rest until something is deleted.
        this.full = true;
        await this.save({ ...cur, state: "error", error: "No queda espacio en el teléfono" }).catch(() => {});
        return;
      }
      await this.save({ ...cur, state: "error", error: (e as Error).message || String(e) }).catch(() => {});
    }
  }

  /** Bytes `start..=end` of the song, tried again a few times, waiting for a connection. */
  private async piece(s: Song, start: number, end: number, signal: AbortSignal): Promise<{ blob: Blob; size: number; mime: string; restart: boolean }> {
    let tries = 0;
    for (;;) {
      await online(signal);
      try {
        const r = await fetch(`/api/audio/${encodeURIComponent(s.id)}?quality=${s.quality}`, {
          headers: { ...authHeader(), Range: `bytes=${start}-${end}` },
          cache: "no-store",
          signal,
        });
        if (r.status === 401) {
          window.dispatchEvent(new Event("ytml:unauthorized"));
          throw new Error("el servidor no aceptó la clave");
        }
        const mime = (r.headers.get("Content-Type") ?? "").split(";")[0] || "audio/webm";
        if (r.status === 416) {
          // Asked past the end: the file is smaller now.
          return { blob: new Blob(), size: 0, mime, restart: true };
        }
        if (r.status !== 206 && r.status !== 200) {
          const body = await r.json().catch(() => ({}));
          throw new Retry(body.error || "HTTP " + r.status);
        }
        const cr = r.status === 206 ? contentRange(r.headers.get("Content-Range")) : null;
        const size = cr ? cr.total : Number(r.headers.get("Content-Length") ?? NaN);
        if (!isFinite(size)) throw new Retry("el servidor no dijo el tamaño");
        if ((s.size !== null && size !== s.size) || (s.mime !== null && mime !== s.mime)) return { blob: new Blob(), size, mime, restart: true };
        if (r.status === 200 && start > 0) return { blob: new Blob(), size, mime, restart: true };
        const blob = await r.blob();
        const want = cr ? cr.end - cr.start + 1 : size;
        if ((cr && cr.start !== start) || blob.size !== want) throw new Retry("llegó incompleto");
        return { blob, size, mime, restart: false };
      } catch (e) {
        if (signal.aborted) throw new Stopped();
        const wait = PIECE_WAIT[tries++];
        const transient = e instanceof Retry || e instanceof TypeError;
        if (!transient || wait === undefined) throw e instanceof TypeError ? new Error("sin conexión con el servidor") : e;
        await sleep(wait * 1000, signal);
      }
    }
  }

  /** Keeps a cover on the phone, for pages and the player with no connection. */
  private async keepCover(thumbs: Thumb[]) {
    const url = thumb(thumbs, COVER_PX);
    if (!url) return;
    const key = coverKey(url);
    try {
      if (await S.get("covers", key)) return;
      const r = await fetch("/api/thumb?url=" + encodeURIComponent(url), { headers: authHeader() });
      if (!r.ok) return;
      await S.put("covers", key, await r.blob());
    } catch {
      // Without a cover the song still plays.
    }
  }

  private async dropUnusedCovers() {
    const used = new Set<string>();
    const mark = (t: Thumb[]) => { const u = thumb(t, COVER_PX); if (u) used.add(coverKey(u)); };
    for (const s of this.songs.values()) mark(s.track.thumbs);
    for (const g of this.groups.values()) mark(g.thumbs);
    await S.write(["covers"], (s) => {
      s("covers").getAllKeys().onsuccess = (e) => {
        for (const k of (e.target as IDBRequest<IDBValidKey[]>).result) if (!used.has(String(k))) s("covers").delete(k);
      };
    }).catch(() => {});
  }
}

/** A failure worth trying again (the connection, the server, YouTube). */
class Retry extends Error {}

export const downloads = new Downloads();

/** Every download, re-rendering on each change. */
export function useDownloads() {
  return useSyncExternalStore(downloads.subscribe, downloads.snapshot);
}

/** Whether the phone has a connection. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener("online", f);
      window.addEventListener("offline", f);
      return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); };
    },
    () => navigator.onLine,
  );
}

/** Space used by the app and what the browser allows it, if it says. */
export function useStorage(dep: unknown) {
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setEst({ usage: e.usage ?? 0, quota: e.quota ?? 0 }), () => {});
  }, [dep]);
  return est;
}

/** How many of `ids` are downloaded, coming, or failed. */
export function tally(songs: ReadonlyMap<string, Song>, ids: string[]) {
  let done = 0, coming = 0, failed = 0, bytes = 0;
  for (const id of ids) {
    const s = songs.get(id);
    if (!s) continue;
    if (s.state === "done") { done++; bytes += s.size ?? 0; }
    else if (s.state === "error") failed++;
    else coming++;
  }
  return { done, coming, failed, bytes, total: ids.length };
}
