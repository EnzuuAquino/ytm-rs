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
  const current = index >= 0 && index < queue.length ? queue[index] : null;

  // Starts the current song whenever the queue or position changes.
  useEffect(() => {
    const a = audio.current;
    if (!a || !current) return;
    setError(null);
    setLoading(true);
    setTime({ time: 0, duration: current.duration ?? 0 });
    a.src = api.audioUrl(current.id);
    a.play().catch((e: Error) => {
      // A newer song replaced this one before it started: not an error.
      if (e.name !== "AbortError") setError("No se pudo reproducir: " + e.message);
    });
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

  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a || !a.src) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }, []);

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
  const handlers = useRef({ toggle, next, prev, seek });
  handlers.current = { toggle, next, prev, seek };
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
    set("play", () => a()?.play().catch(() => {}));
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
    if (a) setTime({ time: a.currentTime, duration: isFinite(a.duration) ? a.duration : current?.duration ?? 0 });
  };

  const onError = () => {
    const a = audio.current;
    if (!a || !a.src) return;
    setLoading(false);
    setPlaying(false);
    setError("No se pudo cargar el audio de esta canción");
  };

  const value = useMemo<PlayerState>(
    () => ({ queue, index, current, playing, loading, error, playList, toggle, next, prev, seek, jump }),
    [queue, index, current, playing, loading, error, playList, toggle, next, prev, seek, jump],
  );

  return (
    <PlayerCtx.Provider value={value}>
      <TimeCtx.Provider value={time}>
        {children}
        <audio
          ref={audio}
          preload="auto"
          onPlay={() => { setPlaying(true); if (ms) ms.playbackState = "playing"; position(); }}
          onPause={() => { setPlaying(false); if (ms) ms.playbackState = "paused"; position(); }}
          onWaiting={() => setLoading(true)}
          onPlaying={() => { setLoading(false); position(); }}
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
