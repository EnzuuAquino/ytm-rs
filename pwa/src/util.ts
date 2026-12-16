import type { Link, Thumb } from "./types";

/** The smallest thumbnail at least `px` wide, or the largest there is. */
export function thumb(thumbs: Thumb[] | undefined, px: number): string {
  if (!thumbs || thumbs.length === 0) return "";
  const sorted = [...thumbs].sort((a, b) => a.width - b.width);
  return (sorted.find((t) => t.width >= px) ?? sorted[sorted.length - 1]).url;
}

export function names(links: Link[] | undefined): string {
  return (links ?? []).map((l) => l.name).join(", ");
}

export function duration(secs: number | null | undefined): string {
  if (secs == null || !isFinite(secs)) return "";
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function compact(n: number | null | undefined): string {
  if (n == null) return "";
  return new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}
