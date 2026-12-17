import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import type { Track } from "./types";
import { names, thumb } from "./util";

interface PlayerState {
  queue: Track[];
  index: number;
  current: Track | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  /** Plays `tracks` from `start`, replacing the queue. */
  playList: (tracks: Track[], start: number) => void;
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
/** Waits before each new try when the connection drops mid-song (s); then it gives up. */
const RETRY_WAIT = [1, 3, 6, 12, 20, 30, 30];
/** Buffering this long (s) with no sound counts as a dropped connection. */
const STALL_SECS = 20;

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

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState<TimeState>({ time: 0, duration: 0 });
  const [lowData, setLowDataState] = useState(() => localStorage.getItem(LOW_KEY) === "1");
  const current = index >= 0 && index < queue.length ? queue[index] : null;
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

  /** (Re)loads the current song at `at` seconds, playing unless `paused`. */
  const load = useCallback((id: string, at: number, paused = false) => {
    const a = audio.current;
    if (!a) return;
    cancelRetry();
    a.src = api.audioUrl(id, lowRef.current);
    // Before the metadata arrives this sets where it starts.
    if (at > 0) a.currentTime = at;
    if (paused) return;
    a.play().catch((e: Error) => {
      // A newer song replaced this one before it started: not an error.
      if (e.name !== "AbortError" && e.name !== "NotSupportedError") setError("No se pudo reproducir: " + e.message);
    });
  }, []);

  // Starts the current song whenever the queue or position changes.
  useEffect(() => {
    const a = audio.current;
    if (!a || !current) return;
    setError(null);
    setLoading(true);
    setTime({ time: 0, duration: current.duration ?? 0 });
    resumeAt.current = 0;
    tries.current = 0;
    load(current.id, 0);
    if (ms) {
      ms.metadata = new MediaMetadata({
        title: current.title,
        artist: names(current.artists),
        album: current.album?.name ?? "",
        artwork: artwork(current),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, index]);

  const playList = useCallback((tracks: Track[], start: number) => {
    // A new array each time, so playing the same song again restarts it.
    setQueue([...tracks]);
    setIndex(start);
  }, []);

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
    if (!a || !a.src) return;
    if (a.error || pending.current) restart();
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

  const jump = useCallback((i: number) => setIndex(i), []);

  const next = useCallback(() => {
    setIndex((i) => (i + 1 < queue.length ? i + 1 : i));
  }, [queue.length]);

  const prev = useCallback(() => {
    const a = audio.current;
    if (a && a.currentTime > 3) {
      a.currentTime = 0;
      return;
    }
    setIndex((i) => (i > 0 ? i - 1 : i));
  }, []);

  const seek = useCallback((secs: number) => {
    const a = audio.current;
    if (a && isFinite(secs)) a.currentTime = Math.max(0, secs);
  }, []);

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
      if (el?.error || pending.current) handlers.current.restart();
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
    if (a && a.currentTime > 0) resumeAt.current = a.currentTime;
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

  // No try left waiting once the page goes away.
  useEffect(() => cancelRetry, []);

  const value = useMemo<PlayerState>(
    () => ({ queue, index, current, playing, loading, error, playList, toggle, next, prev, seek, jump, lowData, setLowData }),
    [queue, index, current, playing, loading, error, playList, toggle, next, prev, seek, jump, lowData, setLowData],
  );

  return (
    <PlayerCtx.Provider value={value}>
      <TimeCtx.Provider value={time}>
        {children}
        <audio
          ref={audio}
          preload="auto"
          onPlay={() => { setPlaying(true); if (ms) ms.playbackState = "playing"; position(); }}
          onPause={() => { cancelStall(); setPlaying(false); if (ms) ms.playbackState = "paused"; position(); }}
          onWaiting={onWaiting}
          onPlaying={() => { cancelStall(); setLoading(false); tries.current = 0; setError(null); position(); }}
          onCanPlay={() => setLoading(false)}
          onLoadedMetadata={() => { onTime(); position(); }}
          onDurationChange={() => { onTime(); position(); }}
          onSeeked={() => { onTime(); position(); }}
          onTimeUpdate={onTime}
          onEnded={() => {
            if (index + 1 < queue.length) setIndex(index + 1);
            else setPlaying(false);
          }}
          onError={onError}
        />
      </TimeCtx.Provider>
    </PlayerCtx.Provider>
  );
}
