// Lyrics' pure logic (no DOM, no IndexedDB), tested by scripts/test-lyrics.mts.

/** What `POST /api/lyrics/{id}` answers (see ytm-server/src/lyrics.rs). */
export interface LyricLine { start: number; end: number; text: string; instrumental?: boolean }
export interface LyricSource {
  provider: string;
  name: string;
  synced: boolean;
  lines: LyricLine[];
  credit?: { text: string; url: string };
}
export interface LyricsData { sources: LyricSource[] }

/** A song's lyrics as kept on the phone. */
export interface Kept { data: LyricsData; saved: number }

const DAY = 24 * 3600 * 1000;
/** How long kept lyrics are believed, as the server's own cache does: found, and "none". */
export const FOUND_TTL = 14 * DAY;
export const NONE_TTL = 3 * DAY;
/** Songs' lyrics kept on the phone besides downloaded songs'. */
export const KEEP = 300;

/** Whether kept lyrics are fresh enough to show without asking again. A downloaded song's
 * found lyrics never expire: they're asked again only if there were none. */
export function fresh(k: Kept, now: number, downloaded: boolean): boolean {
  const found = k.data.sources.length > 0;
  if (found && downloaded) return true;
  return now - k.saved < (found ? FOUND_TTL : NONE_TTL);
}

/** The line sung at `ms` (index), or -1 before the first. Lines are in order. */
export function currentLine(lines: LyricLine[], ms: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= ms) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Which kept songs to forget so at most `keep` remain that aren't downloaded: the oldest. */
export function toForget(kept: { id: string; saved: number }[], downloaded: (id: string) => boolean, keep = KEEP): string[] {
  const loose = kept.filter((k) => !downloaded(k.id)).sort((a, b) => b.saved - a.saved);
  return loose.slice(keep).map((k) => k.id);
}

/** The source to show: the one picked if the song still has it, else the first. */
export function pick(data: LyricsData, picked: string | null): number {
  const i = picked ? data.sources.findIndex((s) => s.provider === picked) : -1;
  return i >= 0 ? i : 0;
}
