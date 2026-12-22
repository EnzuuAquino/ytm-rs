import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import { downloads } from "./downloads";
import * as Q from "./queue";
import type { Track } from "./types";
import { names, thumb } from "./util";
import { account } from "./account";
import { plays } from "./plays";

interface PlayerState {
  queue: Q.Item[];
  index: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  /** Plays `tracks` from `start`, replacing the queue (mixed if shuffle is on). */
  playList: (tracks: Track[], start: number) => void;
  /** Turns shuffle on and plays `tracks` mixed. */
  playShuffled: (tracks: Track[]) => void;
  /** Right after the song playing. */
  playNext: (tracks: Track[]) => void;
  /** At the end of the queue. */
  addToQueue: (tracks: Track[]) => void;
  remove: (index: number) => void;
  move: (from: number, to: number) => void;
  /** Leaves only the song playing. */
  clearQueue: () => void;
  shuffle: boolean;
  setShuffle: (on: boolean) => void;
  repeat: Q.Repeat;
  /** Off → all → one → off. */
  cycleRepeat: () => void;
  /** Whether "next" has somewhere to go. */
  hasNext: boolean;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (secs: number) => void;
  jump: (index: number) => void;
  /** Data saver: the small stream (about half the data). Kept on this phone. */
  lowData: boolean;
  setLowData: (on: boolean) => void;
}

interface TimeState { time: number; duration: number }

const PlayerCtx = createContext<PlayerState | null>(null);
const TimeCtx = createContext<TimeState>({ time: 0, duration: 0 });

export function usePlayer(): PlayerState {
  const p = useContext(PlayerCtx);
  if (!p) throw new Error("usePlayer outside PlayerProvider");
  return p;
}

/** Position and length of the song, updated several times a second (kept apart so pages don't re-render). */
export function useTime(): TimeState {
  return useContext(TimeCtx);
}

const ms = "mediaSession" in navigator ? navigator.mediaSession : null;

const LOW_KEY = "ytml.lowData";

/** What to ask the server for: the small stream to save data, else Premium's with Premium. */
function streamQuality(low: boolean): "low" | "max" | undefined {
  if (low) return "low";
  return account.snapshot()?.premium ? "max" : undefined;
}
/** Waits before each new try when the connection drops mid-song (s); then it gives up. */
const RETRY_WAIT = [1, 3, 6, 12, 20, 30, 30];
/** Buffering this long (s) with no sound counts as a dropped connection. */
const STALL_SECS = 20;
/** How often the position is saved while playing (s). */
const SAVE_EVERY = 5;

function artwork(t: Track): MediaImage[] {
  const sizes = [96, 256, 512];
  const seen = new Set<string>();
  const out: MediaImage[] = [];
  for (const px of sizes) {
    const src = thumb(t.thumbs, px);
    if (src && !seen.has(src)) {
      seen.add(src);
      out.push({ src, sizes: `${px}x${px}` });
    }
  }
  return out;
}

/** The next place to play: with no connection, the next downloaded song. */
function playableAfter(q: Q.Queue): number {
  let i = Q.after(q);
  if (navigator.onLine) return i;
  for (let n = 0; i >= 0 && n < q.items.length; n++) {
    if (downloads.isDone(q.items[i].track.id)) return i;
    if (i === q.index) return -1;
    i = Q.after({ ...q, index: i });
  }
  return -1;
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  // The queue (and where it was) from the last time the app was open.
  const [q, setQ] = useState<Q.Queue>(() => Q.load());
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState<TimeState>({ time: 0, duration: 0 });
  const [lowData, setLowDataState] = useState(() => localStorage.getItem(LOW_KEY) === "1");
  const item = Q.current(q);
  const current = item?.track ?? null;
  const qRef = useRef(q);
  qRef.current = q;
  /** Where the app was closed: the first song waits there, paused, with nothing downloaded yet. */
  const restorePos = useRef(Q.loadPos());
  /** The place playing when the app opened, until another one plays. */
  const openedKey = useRef(Q.current(q)?.key ?? null);
  /** When the position was last saved (ms). */
  const savedAt = useRef(0);
  /** Where the song was last heard playing (s): a new try starts there. */
  const resumeAt = useRef(0);
  /** Tries since the song last played. */
  const tries = useRef(0);
  /** A pending try: its timer and the `online` listener that can start it sooner. */
  const pending = useRef<(() => void) | null>(null);
  const lowRef = useRef(lowData);
  lowRef.current = lowData;

  /** The timer that turns a long wait for data into a new try. */
  const stall = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelStall = () => {
    if (stall.current) clearTimeout(stall.current);
    stall.current = null;
  };

  const cancelRetry = () => {
    cancelStall();
    pending.current?.();
    pending.current = null;
  };

  /** Which load is the latest: a downloaded file is read before it plays. */
  const loads = useRef(0);
  /** The blob URL of the downloaded file playing, freed when another plays. */
  const fileUrl = useRef<string | null>(null);

  /** (Re)loads the current song at `at` seconds, playing unless `paused`: from the phone
   * if it's downloaded, else from the server. */
  const load = useCallback((id: string, at: number, paused = false) => {
    const a = audio.current;
    if (!a) return;
    cancelRetry();
    const n = ++loads.current;
    const start = (src: string) => {
      if (fileUrl.current && fileUrl.current !== src) URL.revokeObjectURL(fileUrl.current);
      fileUrl.current = src.startsWith("blob:") ? src : null;
      a.src = src;
      // Before the metadata arrives this sets where it starts.
      if (at > 0) a.currentTime = at;
      if (paused) return;
      a.play().catch((e: Error) => {
        // A newer song replaced this one before it started: not an error.
        if (e.name !== "AbortError" && e.name !== "NotSupportedError") setError("No se pudo reproducir: " + e.message);
      });
    };
    if (!downloads.isDone(id)) return start(api.audioUrl(id, streamQuality(lowRef.current)));
    void downloads.blob(id).then((b) => {
      if (n !== loads.current) {
        return;
      }
      start(b ? URL.createObjectURL(b) : api.audioUrl(id, streamQuality(lowRef.current)));
    });
  }, []);

  const savePos = useCallback((at: number) => {
    const it = Q.current(qRef.current);
    if (it) Q.savePos({ key: it.key, at });
    savedAt.current = Date.now();
  }, []);

  // The queue is kept on the phone, to find it again when the app opens.
  useEffect(() => Q.save(q), [q]);

  // Starts the current song whenever another place in the queue becomes the current one.
  useEffect(() => {
    plays.end();
    const a = audio.current;
    // The song the app opened with: never start playing by itself then.
    const opening = item !== null && item.key === openedKey.current;
    if (!opening) openedKey.current = null;
    const saved = restorePos.current;
    if (!a || !current || !item) {
      if (a && !current) { cancelRetry(); a.removeAttribute("src"); a.load(); }
      return;
    }
    setError(null);
    tries.current = 0;
    if (opening) {
      // Just opened: wait paused where it was. Play starts the download from there.
      const at = saved && saved.key === item.key ? saved.at : 0;
      resumeAt.current = at;
      setTime({ time: at, duration: current.duration ?? 0 });
      if (ms) ms.playbackState = "paused";
    } else {
      setLoading(true);
      setTime({ time: 0, duration: current.duration ?? 0 });
      resumeAt.current = 0;
      load(current.id, 0);
      savePos(0);
    }
    if (ms) {
      ms.metadata = new MediaMetadata({
        title: current.title,
        artist: names(current.artists),
        album: current.album?.name ?? "",
        artwork: artwork(current),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.key]);

  // New places each time, so playing the same song again restarts it.
  const playList = useCallback((tracks: Track[], start: number) => {
    setQ((q) => Q.play(q, tracks, start, q.original !== null));
  }, []);
  const playShuffled = useCallback((tracks: Track[]) => {
    setQ((q) => Q.play(q, tracks, Math.floor(Math.random() * tracks.length), true));
  }, []);
  const playNext = useCallback((tracks: Track[]) => setQ((q) => Q.playNext(q, tracks)), []);
  const addToQueue = useCallback((tracks: Track[]) => setQ((q) => Q.append(q, tracks)), []);
  const remove = useCallback((i: number) => setQ((q) => Q.remove(q, i)), []);
  const move = useCallback((from: number, to: number) => setQ((q) => Q.move(q, from, to)), []);
  const clearQueue = useCallback(() => setQ((q) => Q.clear(q)), []);
  const setShuffle = useCallback((on: boolean) => setQ((q) => Q.shuffle(q, on)), []);
  const cycleRepeat = useCallback(() => setQ((q) => ({ ...q, repeat: Q.nextRepeat(q.repeat) })), []);

  /** After an error, or while waiting to try again: from where it stopped, now. */
  const restart = useCallback(() => {
    if (!current) return;
    tries.current = 0;
    setError(null);
    setLoading(true);
    load(current.id, resumeAt.current);
  }, [current, load]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    // Nothing loaded yet (just opened), an error, or waiting to try again: from where it was.
    if (!a.src || a.error || pending.current) restart();
    else if (a.paused) a.play().catch(() => {});
    else a.pause();
  }, [restart]);

  const setLowData = useCallback((on: boolean) => {
    localStorage.setItem(LOW_KEY, on ? "1" : "0");
    setLowDataState(on);
    lowRef.current = on;
    // The song playing switches too, from where it is.
    const a = audio.current;
    if (a && current && a.src) {
      const at = a.currentTime || resumeAt.current;
      const paused = a.paused && !pending.current;
      setLoading(!paused);
      load(current.id, at, paused);
    }
  }, [current, load]);

  /** From the start of the song playing (the same place again, e.g. a one-song queue on repeat). */
  const again = useCallback(() => {
    const a = audio.current;
    if (!a || !current) return;
    resumeAt.current = 0;
    if (!a.src || a.error || pending.current) {
      tries.current = 0;
      setError(null);
      setLoading(true);
      load(current.id, 0);
    } else {
      a.currentTime = 0;
      a.play().catch(() => {});
    }
  }, [current, load]);

  const goTo = useCallback((i: number) => {
    if (i < 0) return;
    if (qRef.current.items[i]?.key === Q.current(qRef.current)?.key) again();
    else setQ((q) => ({ ...q, index: i }));
  }, [again]);

  const jump = goTo;

  const next = useCallback(() => goTo(playableAfter(qRef.current)), [goTo]);

  const prev = useCallback(() => {
    const a = audio.current;
    if (a && a.currentTime > 3) {
      a.currentTime = 0;
      return;
    }
    const i = Q.before(qRef.current);
    if (i < 0) {
      if (a?.src) a.currentTime = 0;
      return;
    }
    goTo(i);
  }, [goTo]);

  const seek = useCallback((secs: number) => {
    const a = audio.current;
    if (!a || !isFinite(secs)) return;
    const at = Math.max(0, secs);
    if (a.src) a.currentTime = at;
    else {
      // Not loaded yet: play will start there.
      resumeAt.current = at;
      setTime((t) => ({ ...t, time: at }));
      savePos(at);
    }
  }, [savePos]);

  // Closing the app or switching to another one: keep the second it was at.
  useEffect(() => {
    const keep = () => {
      const a = audio.current;
      if (a?.src) savePos(a.currentTime || resumeAt.current);
    };
    const onHide = () => { if (document.visibilityState === "hidden") keep(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", keep);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", keep);
    };
  }, [savePos]);

  // The lock screen and notification controls.
  const handlers = useRef({ toggle, next, prev, seek, restart });
  handlers.current = { toggle, next, prev, seek, restart };
  useEffect(() => {
    if (!ms) return;
    const a = () => audio.current;
    const set = (action: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, h);
      } catch {
        // This browser doesn't know the action.
      }
    };
    set("play", () => {
      const el = a();
      if (!el?.src || el.error || pending.current) handlers.current.restart();
      else el?.play().catch(() => {});
    });
    set("pause", () => a()?.pause());
    set("nexttrack", () => handlers.current.next());
    set("previoustrack", () => handlers.current.prev());
    set("seekto", (d) => d.seekTime != null && handlers.current.seek(d.seekTime));
    set("seekbackward", (d) => handlers.current.seek((a()?.currentTime ?? 0) - (d.seekOffset ?? 10)));
    set("seekforward", (d) => handlers.current.seek((a()?.currentTime ?? 0) + (d.seekOffset ?? 10)));
    set("stop", () => a()?.pause());
  }, []);

  const position = () => {
    const a = audio.current;
    if (!ms || !a || !isFinite(a.duration) || a.duration <= 0) return;
    try {
      ms.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate });
    } catch {
      // A position past the end while seeking: the next update fixes it.
    }
  };

  const onTime = () => {
    const a = audio.current;
    if (a && !a.paused) plays.tick(a.currentTime);
    if (a && a.currentTime > 0) resumeAt.current = a.currentTime;
    if (a && !a.paused && Date.now() - savedAt.current > SAVE_EVERY * 1000) savePos(a.currentTime);
    if (a) setTime({ time: a.currentTime, duration: isFinite(a.duration) ? a.duration : current?.duration ?? 0 });
  };

  // The connection dropped (another antenna, a tunnel, the PC's Wi-Fi): try again from
  // where it was, a few times, sooner once the phone is back online.
  const onError = () => {
    const a = audio.current;
    if (!a || !a.src || !current) return;
    cancelStall();
    const wait = RETRY_WAIT[tries.current];
    if (wait === undefined) {
      cancelRetry();
      setLoading(false);
      setPlaying(false);
      setError("No se pudo cargar el audio. Tocá reproducir para intentar de nuevo.");
      return;
    }
    tries.current++;
    setLoading(true);
    setError(navigator.onLine ? "Se cortó la conexión, reintentando…" : "Sin conexión, esperando señal…");
    const id = current.id;
    const go = () => load(id, resumeAt.current);
    const timer = setTimeout(go, wait * 1000);
    const online = () => { clearTimeout(timer); window.removeEventListener("online", online); go(); };
    window.addEventListener("online", online);
    pending.current = () => { clearTimeout(timer); window.removeEventListener("online", online); };
  };

  const onWaiting = () => {
    setLoading(true);
    cancelStall();
    stall.current = setTimeout(() => {
      stall.current = null;
      const a = audio.current;
      // Still nothing to play: drop this request and start a fresh one.
      if (a && !a.paused && a.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) onErrorRef.current();
    }, STALL_SECS * 1000);
  };
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // The app closes: what was heard until now.
  useEffect(() => {
    const leave = (e: PageTransitionEvent) => { if (!e.persisted) plays.end(); };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  // No try left waiting once the page goes away.
  useEffect(() => cancelRetry, []);

  const hasNext = playableAfter(q) >= 0;
  const value = useMemo<PlayerState>(
    () => ({
      queue: q.items, index: q.index, current, playing, loading, error,
      playList, playShuffled, playNext, addToQueue, remove, move, clearQueue,
      shuffle: q.original !== null, setShuffle, repeat: q.repeat, cycleRepeat, hasNext,
      toggle, next, prev, seek, jump, lowData, setLowData,
    }),
    [q, current, playing, loading, error, playList, playShuffled, playNext, addToQueue, remove, move, clearQueue,
      setShuffle, cycleRepeat, hasNext, toggle, next, prev, seek, jump, lowData, setLowData],
  );

  return (
    <PlayerCtx.Provider value={value}>
      <TimeCtx.Provider value={time}>
        {children}
        <audio
          ref={audio}
          preload="auto"
          onPlay={() => { setPlaying(true); if (ms) ms.playbackState = "playing"; position(); }}
          onPause={() => {
            cancelStall(); setPlaying(false); if (ms) ms.playbackState = "paused"; position();
            const a = audio.current;
            if (a && !a.ended) savePos(a.currentTime);
          }}
          onWaiting={onWaiting}
          onPlaying={() => { if (item && audio.current) plays.begin(item.key, item.track.id, audio.current.currentTime); cancelStall(); setLoading(false); tries.current = 0; setError(null); position(); }}
          onCanPlay={() => setLoading(false)}
          onLoadedMetadata={() => { onTime(); position(); }}
          onDurationChange={() => { onTime(); position(); }}
          onSeeked={() => { onTime(); position(); }}
          onTimeUpdate={onTime}
          onEnded={() => {
            plays.end();
            const cur = qRef.current;
            if (cur.repeat === "one") return again();
            const i = playableAfter(cur);
            if (i >= 0) return goTo(i);
            // End of the queue: next time it starts this song from the beginning.
            setPlaying(false);
            resumeAt.current = 0;
            savePos(0);
          }}
          onError={onError}
        />
      </TimeCtx.Provider>
    </PlayerCtx.Provider>
  );
}
