// The sound settings' pure logic (no DOM, no Web Audio), tested by scripts/test-sound.mts.
import type { Repeat } from "./queue";
import type { Track } from "./types";

/** Seconds a transition can take; 0: off. */
export const MIX_SECS = [0, 3, 6, 9, 12] as const;

/** The volume (0..1) that brings a song `db` above YouTube's target down to it. An
 * `<audio>` can't go past 1, so quiet songs stay as they are. */
export function levelGain(db: number | null | undefined): number {
  return db != null && isFinite(db) && db > 0 ? 10 ** (-db / 20) : 1;
}

/** Volumes of the song coming in and the one going out, `p` (0..1) into the transition:
 * equal power, so the middle doesn't sound quieter. */
export function fadeGains(p: number): { in: number; out: number } {
  const x = Math.min(Math.max(p, 0), 1) * (Math.PI / 2);
  return { in: Math.sin(x), out: Math.max(0, Math.cos(x)) };
}

/** Whether `b` follows `a` as on their album, where one song may run into the next. */
export function albumRun(a: Track, b: Track): boolean {
  const same = a.album?.id && b.album?.id ? a.album.id === b.album.id : null;
  if (same === false) return false;
  if (a.track_nr != null && b.track_nr != null) return b.track_nr === a.track_nr + 1;
  return same === true;
}

/** How long (s) the transition from `a` (`length` seconds long) to `b` takes; 0: none. */
export function mixLength(secs: number, a: Track, length: number, b: Track, repeat: Repeat): number {
  if (secs <= 0 || repeat === "one" || !isFinite(length) || albumRun(a, b)) return 0;
  // Short songs aren't all transition.
  const s = Math.min(secs, length / 3, (b.duration ?? Infinity) / 3);
  return s >= 1 ? s : 0;
}

/** The equalizer's bands (Hz) and curves (dB): the desktop app's, src/audio/eq.rs. */
export const BANDS = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const PRESETS: { id: string; name: string; gains: number[] }[] = [
  { id: "flat", name: "Plano", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "bass", name: "Más graves", gains: [6, 5, 4, 2, 0.5, 0, 0, 0, 0, 0] },
  { id: "treble", name: "Más agudos", gains: [0, 0, 0, 0, 0, 0.5, 2, 4, 5, 6] },
  { id: "vocal", name: "Voces", gains: [-2, -2, -1, 0, 2, 3, 3, 2, 0, -1] },
  { id: "rock", name: "Rock", gains: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4] },
  { id: "pop", name: "Pop", gains: [-1, 1, 2, 3, 2, 0, -1, -1, 1, 1] },
  { id: "electronic", name: "Electrónica", gains: [5, 4, 1, 0, -2, 0, 1, 2, 4, 5] },
  { id: "acoustic", name: "Acústica", gains: [3, 3, 2, 1, 1, 1, 2, 3, 2, 2] },
  { id: "classical", name: "Clásica", gains: [3, 2, 1, 0, 0, 0, -1, 1, 2, 3] },
  { id: "night", name: "Noche", gains: [5, 4, 2, 0, 0, 0, 0, 1, 3, 4] },
];
