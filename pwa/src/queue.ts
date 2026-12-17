// The play queue as plain data, kept apart from the <audio> element so it can be tested
// and saved on the phone.
import type { Track } from "./types";

/** One place in the queue: the same song can be in it twice, so each place has its own key. */
export interface Item { key: number; track: Track }

export type Repeat = "off" | "all" | "one";

export interface Queue {
  items: Item[];
  /** The song playing, or -1. */
  index: number;
  /** With shuffle on, the order before mixing (to go back to it); null when off. */
  original: Item[] | null;
  repeat: Repeat;
}

export const empty: Queue = { items: [], index: -1, original: null, repeat: "off" };

let nextKey = 1;
export function items(tracks: Track[]): Item[] {
  return tracks.map((track) => ({ key: nextKey++, track }));
}
/** After loading saved items, so new keys don't repeat theirs. */
export function keysAfter(list: Item[]) {
  for (const it of list) if (it.key >= nextKey) nextKey = it.key + 1;
}

export function current(q: Queue): Item | null {
  return q.index >= 0 && q.index < q.items.length ? q.items[q.index] : null;
}

/** Fisher–Yates; `rnd` is there for the tests. */
export function mixed<T>(list: T[], rnd = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Plays `tracks` from `start`, replacing the queue. With shuffle on, that song first and the rest mixed. */
export function play(q: Queue, tracks: Track[], start: number, shuffle: boolean, rnd = Math.random): Queue {
  const list = items(tracks);
  if (list.length === 0) return { ...q, items: [], index: -1, original: shuffle ? [] : null };
  const at = Math.min(Math.max(start, 0), list.length - 1);
  if (!shuffle) return { ...q, items: list, index: at, original: null };
  const first = list[at];
  return { ...q, items: [first, ...mixed(list.filter((_, i) => i !== at), rnd)], index: 0, original: list };
}

/** Right after the song playing. */
export function playNext(q: Queue, tracks: Track[]): Queue {
  const add = items(tracks);
  if (q.index < 0) return { ...q, items: add, index: add.length ? 0 : -1 };
  const list = [...q.items];
  list.splice(q.index + 1, 0, ...add);
  return { ...q, items: list };
}

/** At the end. */
export function append(q: Queue, tracks: Track[]): Queue {
  const add = items(tracks);
  if (q.index < 0) return { ...q, items: add, index: add.length ? 0 : -1 };
  return { ...q, items: [...q.items, ...add] };
}

/** Takes a song out; the one playing stays. */
export function remove(q: Queue, at: number): Queue {
  if (at === q.index || at < 0 || at >= q.items.length) return q;
  const list = q.items.filter((_, i) => i !== at);
  const original = q.original && q.original.filter((it) => it.key !== q.items[at].key);
  return { ...q, items: list, index: at < q.index ? q.index - 1 : q.index, original };
}

/** Moves a song from one place to another; the one playing keeps playing. */
export function move(q: Queue, from: number, to: number): Queue {
  const n = q.items.length;
  if (from === to || from < 0 || from >= n) return q;
  to = Math.min(Math.max(to, 0), n - 1);
  const list = [...q.items];
  const [it] = list.splice(from, 1);
  list.splice(to, 0, it);
  const cur = current(q);
  return { ...q, items: list, index: cur ? list.indexOf(cur) : q.index };
}

/** Leaves only the song playing. */
export function clear(q: Queue): Queue {
  const cur = current(q);
  if (!cur) return { ...q, items: [], index: -1, original: q.original ? [] : null };
  return { ...q, items: [cur], index: 0, original: q.original ? [cur] : null };
}

/** Shuffle on: the song playing first, then all the others mixed. Off: back to the order before. */
export function shuffle(q: Queue, on: boolean, rnd = Math.random): Queue {
  const cur = current(q);
  if (on) {
    if (q.original) return q;
    if (!cur) return { ...q, original: [...q.items] };
    return { ...q, items: [cur, ...mixed(q.items.filter((it) => it !== cur), rnd)], index: 0, original: q.items };
  }
  if (!q.original) return q;
  // The order before, without what was taken out; what was added while mixed goes right after
  // the song playing, as it was in the mixed queue.
  const now = new Set(q.items.map((it) => it.key));
  const before = new Set(q.original.map((it) => it.key));
  const list = q.original.filter((it) => now.has(it.key));
  const added = q.items.filter((it) => !before.has(it.key));
  const at = cur ? list.findIndex((it) => it.key === cur.key) : -1;
  if (at >= 0) list.splice(at + 1, 0, ...added);
  else list.push(...added);
  return { ...q, items: list, index: cur ? list.findIndex((it) => it.key === cur.key) : -1, original: null };
}

/** The place after this one, or -1 at the end (with repeat all it goes back to the start). */
export function after(q: Queue): number {
  if (q.items.length === 0) return -1;
  if (q.index + 1 < q.items.length) return q.index + 1;
  return q.repeat === "all" ? 0 : -1;
}

/** The place before this one, or -1 at the start (with repeat all it goes to the end). */
export function before(q: Queue): number {
  if (q.items.length === 0) return -1;
  if (q.index > 0) return q.index - 1;
  return q.repeat === "all" ? q.items.length - 1 : -1;
}

export const repeats: Repeat[] = ["off", "all", "one"];
export function nextRepeat(r: Repeat): Repeat {
  return repeats[(repeats.indexOf(r) + 1) % repeats.length];
}

// --- Saved on the phone -----------------------------------------------------------------

const QUEUE_KEY = "ytml.queue";
const POS_KEY = "ytml.pos";

interface Saved { v: 1; items: Item[]; index: number; original: number[] | null; repeat: Repeat }

export function save(q: Queue) {
  const s: Saved = { v: 1, items: q.items, index: q.index, original: q.original && q.original.map((it) => it.key), repeat: q.repeat };
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(s));
  } catch {
    // Full or blocked storage: the queue just won't be there next time.
  }
}

export function load(): Queue {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return empty;
    const s = JSON.parse(raw) as Saved;
    if (s.v !== 1 || !Array.isArray(s.items)) return empty;
    const list = s.items.filter((it) => it && typeof it.key === "number" && it.track && typeof it.track.id === "string");
    keysAfter(list);
    const byKey = new Map(list.map((it) => [it.key, it]));
    const original = Array.isArray(s.original) ? s.original.map((k) => byKey.get(k)).filter((it): it is Item => !!it) : null;
    const index = Number.isInteger(s.index) && s.index >= 0 && s.index < list.length ? s.index : list.length ? 0 : -1;
    const repeat = repeats.includes(s.repeat) ? s.repeat : "off";
    return { items: list, index, original, repeat };
  } catch {
    return empty;
  }
}

/** Where the song was: the place's key and the second. */
export interface Pos { key: number; at: number }

export function savePos(p: Pos) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(p));
  } catch {
    // As above.
  }
}

export function loadPos(): Pos | null {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as Pos | null;
    return p && typeof p.key === "number" && typeof p.at === "number" && isFinite(p.at) ? p : null;
  } catch {
    return null;
  }
}
