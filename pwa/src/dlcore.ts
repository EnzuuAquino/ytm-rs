// The parts of downloads that need no browser: qualities, ranges, cover keys, sizes.
// Kept apart so `npm test` can check them in Node.

/** A download's quality, as `/api/audio?quality=` takes it. */
export type Quality = "low" | "normal" | "high" | "max";

export const QUALITIES: { id: Quality; label: string; detail: string; mbPerMin: number }[] = [
  { id: "low", label: "Ahorro", detail: "Opus 50-70 kbps, ≈0,5 MB por minuto", mbPerMin: 0.5 },
  { id: "normal", label: "Normal", detail: "AAC 128 kbps, ≈1 MB por minuto", mbPerMin: 1 },
  { id: "high", label: "Alta", detail: "Opus 130-160 kbps, ≈1,2 MB por minuto", mbPerMin: 1.2 },
  { id: "max", label: "Máxima", detail: "Solo con Premium: Opus o AAC ≈256 kbps, ≈2 MB por minuto (sin Premium baja como Alta)", mbPerMin: 2 },
];

export function isQuality(q: unknown): q is Quality {
  return q === "low" || q === "normal" || q === "high" || q === "max";
}

/** Each request asks the server for this much of the song (it fetches 1 MB at a time too). */
export const CHUNK = 1024 * 1024;

/** The bytes to ask for next, from `got` on, for a file of `size` (unknown: one chunk). */
export function nextRange(got: number, size: number | null): { start: number; end: number } | null {
  if (size !== null && got >= size) return null;
  const end = got + CHUNK - 1;
  return { start: got, end: size === null ? end : Math.min(end, size - 1) };
}

/** `Content-Range: bytes a-b/total` read, or null. */
export function contentRange(h: string | null): { start: number; end: number; total: number } | null {
  const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec((h ?? "").trim());
  if (!m) return null;
  const [start, end, total] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return end >= start && total > end ? { start, end, total } : null;
}

/**
 * The same picture at any size, as one key: YouTube Music's covers end in `=w544-h544…`
 * (googleusercontent), videos' in `/hqdefault.jpg` and the like (ytimg). The phone keeps
 * one size, and shows it for every size the pages ask for. (`sw.template.js` has a copy.)
 */
export function coverKey(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("ytimg.com")) return u.hostname + u.pathname.replace(/\/[^/]*$/, "/");
    return u.hostname + u.pathname.replace(/=[^/]*$/, "");
  } catch {
    return url;
  }
}

/** "1,2 MB", "830 KB", "3,4 GB". */
export function bytes(n: number): string {
  const fmt = (v: number) => v.toLocaleString("es-AR", { maximumFractionDigits: v < 10 ? 1 : 0 });
  if (n < 1024 * 1024) return fmt(Math.max(0, n) / 1024) + " KB";
  if (n < 1024 * 1024 * 1024) return fmt(n / (1024 * 1024)) + " MB";
  return fmt(n / (1024 * 1024 * 1024)) + " GB";
}

/** Whole percent of `got` out of `size`. */
export function percent(got: number, size: number | null): number {
  return size ? Math.min(100, Math.floor((got / size) * 100)) : 0;
}

/** Seconds to wait before try `n` (from 0) of a failed piece; then it gives up. */
export const PIECE_WAIT = [2, 5, 10, 20];
