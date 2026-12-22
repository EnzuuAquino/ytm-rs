// Block 11: the sound settings, kept on this device, and how loud YouTube says each song is.
import { useSyncExternalStore } from "react";
import { api } from "./api";
import { downloads } from "./downloads";
import { MIX_SECS, PRESETS } from "./soundcore";

export interface Sound {
  /** Loud songs turned down to YouTube's level. */
  level: boolean;
  /** Seconds of transition between songs; 0: off. */
  mix: number;
  /** The equalizer (on trial): while it's off, Web Audio is never touched. */
  eq: boolean;
  preset: string;
}

const KEY = "ytml.sound";
const LOUD_KEY = "ytml.loudness";
/** Songs whose loudness is kept (downloaded ones keep theirs with the download). */
const LOUD_KEPT = 1000;

function load(): Sound {
  let s: Partial<Sound> = {};
  try {
    s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Sound>;
  } catch {
    // Broken settings: the defaults.
  }
  return {
    level: s?.level !== false,
    mix: MIX_SECS.find((n) => n === s?.mix) ?? 0,
    eq: s?.eq === true,
    preset: PRESETS.find((p) => p.id === s?.preset)?.id ?? "flat",
  };
}

let current = load();
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export const sound = {
  get: () => current,
  set(change: Partial<Sound>) {
    current = { ...current, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      // Full storage: the change lasts until the app closes.
    }
    for (const f of listeners) f();
  },
};

export function useSound(): Sound {
  return useSyncExternalStore(subscribe, sound.get);
}

// --- Loudness ---------------------------------------------------------------------------

/** Known this session, `null` when YouTube doesn't say. */
const loud = new Map<string, number | null>();
try {
  for (const [id, db] of JSON.parse(localStorage.getItem(LOUD_KEY) ?? "[]") as [string, number][]) loud.set(id, db);
} catch {
  // Asked again when needed.
}

function keep(id: string, db: number | null) {
  loud.delete(id);
  loud.set(id, db);
  const list = [...loud].filter(([, v]) => v !== null).slice(-LOUD_KEPT);
  try {
    localStorage.setItem(LOUD_KEY, JSON.stringify(list));
  } catch {
    // As above.
  }
}

/** A song's loudness (dB over YouTube's target), if it's already known. */
export function knownLoudness(id: string): number | null | undefined {
  const kept = downloads.song(id)?.loudness;
  return kept !== undefined ? kept : loud.get(id);
}

/** Asks the server, along with the song's audio: it looks the song up once for both. */
export async function askLoudness(id: string, quality?: "low" | "max"): Promise<number | null | undefined> {
  const known = knownLoudness(id);
  if (known !== undefined) return known;
  if (!navigator.onLine) return undefined;
  try {
    const db = (await api.resolve(id, quality)).loudness_db;
    keep(id, db);
    return db;
  } catch {
    return undefined;
  }
}
