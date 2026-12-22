import type { Heard, Schedule } from "./playscore";
import type { Account, Artist, Collection, Home, Library, PlaylistChoice, Privacy, SearchResult, Track } from "./types";

const KEY = "ytml.token";

/**
 * The token in what was typed or pasted: the whole link, `token=…` or the key alone. The
 * server's is lowercase hex; a phone keyboard may capitalize the first letter.
 */
export function cleanToken(text: string): string | null {
  const m = /[0-9a-f]{32,}/i.exec(text.replace(/\s+/g, ""));
  return m ? m[0].toLowerCase() : null;
}

/** The server's token: from `?token=` the first time (then kept and taken out of the URL). */
export function initToken(): string | null {
  const url = new URL(location.href);
  const fromUrl = url.searchParams.get("token");
  const clean = fromUrl ? cleanToken(fromUrl) : null;
  if (fromUrl) {
    if (clean) localStorage.setItem(KEY, clean);
    url.searchParams.delete("token");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  return localStorage.getItem(KEY);
}

/** A key shown without giving it away: its length and first and last 4 characters. */
export function hint(token: string): string {
  return token.length > 8 ? `${token.slice(0, 4)}…${token.slice(-4)} (${token.length})` : `(${token.length})`;
}

/** Asks the server whether `token` is its key. */
export async function checkToken(token: string): Promise<"ok" | "wrong" | "offline"> {
  try {
    const r = await fetch("/api/ping", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    return r.ok ? "ok" : r.status === 401 ? "wrong" : "offline";
  } catch {
    return "offline";
  }
}

export function setToken(token: string) {
  localStorage.setItem(KEY, token);
}

export function clearToken() {
  localStorage.removeItem(KEY);
}

function token(): string {
  return localStorage.getItem(KEY) ?? "";
}

/** The header every API request carries. */
export function authHeader(): Record<string, string> {
  return { Authorization: "Bearer " + token() };
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return send<T>(path, { signal });
}

async function post<T>(path: string, body?: unknown, keepalive = false): Promise<T> {
  return send<T>(path, { keepalive, method: "POST", body: body === undefined ? undefined : JSON.stringify(body), json: body !== undefined });
}

async function send<T>(path: string, o: { method?: string; body?: string; json?: boolean; keepalive?: boolean; signal?: AbortSignal }): Promise<T> {
  let r: Response;
  try {
    const headers: Record<string, string> = { Authorization: "Bearer " + token() };
    if (o.json) headers["Content-Type"] = "application/json";
    r = await fetch(path, { method: o.method, headers, body: o.body, signal: o.signal, keepalive: o.keepalive, cache: "no-store" });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "No hay conexión con el servidor");
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("ytml:unauthorized"));
    throw new ApiError(r.status, body.error || "HTTP " + r.status);
  }
  return body as T;
}

const enc = encodeURIComponent;

export const api = {
  search: (q: string, signal?: AbortSignal) => get<SearchResult>("/api/search?q=" + enc(q), signal),
  album: (id: string, signal?: AbortSignal) => get<Collection>("/api/album/" + enc(id), signal),
  playlist: (id: string, signal?: AbortSignal) => get<Collection>("/api/playlist/" + enc(id), signal),
  artist: (id: string, signal?: AbortSignal) => get<Artist>("/api/artist/" + enc(id), signal),
  account: () => get<Account>("/api/account"),
  login: () => post<Account>("/api/account/login"),
  logout: () => post<Account>("/api/account/logout"),
  library: (signal?: AbortSignal) => get<Library>("/api/library", signal),
  history: (signal?: AbortSignal) => get<Track[]>("/api/history", signal),
  liked: (id: string, signal?: AbortSignal) => get<{ liked: boolean }>("/api/like/" + enc(id), signal),
  setLiked: (id: string, like: boolean) => post<{ liked: boolean }>("/api/like/" + enc(id), { like }),
  home: (params?: string, signal?: AbortSignal) => get<Home>("/api/home" + (params ? "?params=" + enc(params) : ""), signal),
  homeMore: (more: string) => get<Home>("/api/home?more=" + enc(more)),
  playlistsFor: (song: string, signal?: AbortSignal) => get<PlaylistChoice[]>("/api/playlists/for/" + enc(song), signal),
  createPlaylist: (title: string, songs: string[]) => post<{ id: string }>("/api/playlists", { title, songs }),
  /** `added: false`: some were there already and `ask` was asked; nothing went in. */
  addToPlaylist: (id: string, songs: string[], duplicates: "ask" | "skip" | "add") => post<{ added: boolean }>(`/api/playlists/${enc(id)}/add`, { songs, duplicates }),
  removeFromPlaylist: (id: string, song: string, set_id: string | null) => post(`/api/playlists/${enc(id)}/remove`, { song, set_id }),
  moveInPlaylist: (id: string, set_id: string, before: string | null) => post(`/api/playlists/${enc(id)}/move`, { set_id, before }),
  playlistDetails: (id: string, signal?: AbortSignal) => get<{ privacy: Privacy | null }>(`/api/playlists/${enc(id)}/details`, signal),
  editPlaylist: (id: string, title: string, description: string, privacy?: Privacy) => post(`/api/playlists/${enc(id)}/details`, { title, description, privacy }),
  deletePlaylist: (id: string) => post(`/api/playlists/${enc(id)}/delete`),
  playStarted: (song: string) => post<Schedule>("/api/plays/" + enc(song)),
  /** Sent even while the app closes. */
  playHeard: (play: string, h: Heard) => post(`/api/plays/${enc(play)}/time`, h, true),
  /** What the server knows of a song's stream; `loudness_db`: over YouTube's target. */
  resolve: (videoId: string, quality?: string) => get<{ loudness_db: number | null }>("/api/resolve/" + enc(videoId) + (quality ? "?quality=" + quality : "")),
  /**
   * For `<audio src>`: a media element can't send headers, so the token goes in the URL.
   * `low`: the small stream, for mobile data; `max`: Premium's, when the account has it.
   */
  audioUrl: (videoId: string, quality?: "low" | "max") => "/api/audio/" + enc(videoId) + "?token=" + enc(token()) + (quality ? "&quality=" + quality : ""),
};
