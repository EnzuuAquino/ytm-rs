import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { api } from "./api";
import { downloads } from "./downloads";
import * as Q from "./queue";
import type { Track } from "./types";
import { names, thumb } from "./util";
import { account } from "./account";
import { plays } from "./plays";
import { eq } from "./eq";
import { askLoudness, knownLoudness, sound, useSound } from "./sound";
import { fadeGains, levelGain, mixLength } from "./soundcore";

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
/** The next song starts loading this long (s) before the transition, or the end. */
const PREPARE_SECS = 30;
/** Steps of a transition, and of a change of volume (ms). */
const FADE_STEP = 40;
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
  // Two elements: one plays the current song, the other loads the next one and, during a
  // transition, plays the end of the one before. `audio` is always the current song's.
  const audio = useRef<HTMLAudioElement | null>(null);
  const decks = useRef<(HTMLAudioElement | null)[]>([null, null]);
  const deckRefs = useMemo(() => [0, 1].map((i) => (el: HTMLAudioElement | null) => {
    if (!el && audio.current === decks.current[i]) audio.current = null;
    decks.current[i] = el;
    if (el && !audio.current) audio.current = el;
  }), []);
  /** New elements when it changes: the only way out of the equalizer. */
  const [deckSet, setDeckSet] = useState(0);
  const { level: leveling, eq: eqOn, preset } = useSound();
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
  /** The blob URL of the downloaded file each element has, freed when it takes another. */
  const fileUrls = useRef(new Map<HTMLAudioElement, string>());
  /** The next song, loading in the other element. */
  const prepared = useRef<{ key: number; el: HTMLAudioElement; ok: boolean } | null>(null);
  /** The song going out in a transition `secs` long. */
  const tail = useRef<{ el: HTMLAudioElement; secs: number } | null>(null);
  /** The place the queue is moving to with a transition, and its length. */
  const mixing = useRef<{ key: number; secs: number } | null>(null);
  /** Each element's leveled volume. */
  const levels = useRef(new Map<HTMLAudioElement, number>());
  const fader = useRef<ReturnType<typeof setInterval> | null>(null);

  const setSrc = (el: HTMLAudioElement, src: string | null) => {
    const old = fileUrls.current.get(el);
    if (old && old !== src) { URL.revokeObjectURL(old); fileUrls.current.delete(el); }
    if (src === null) {
      if (el.hasAttribute("src")) { el.pause(); el.removeAttribute("src"); el.load(); }
      return;
    }
    if (src.startsWith("blob:")) fileUrls.current.set(el, src);
    el.src = src;
  };

  /** Sets both volumes for where the transition is: it goes by the new song's own time, so
   * it waits while that one buffers. Changes of level go in small steps. */
  const setVolumes = () => {
    const a = audio.current;
    const t = tail.current;
    if (t && (t.el.ended || !a || a.currentTime >= t.secs)) {
      setSrc(t.el, null);
      // Ended early (the new one buffering): the new one still comes in from where it is.
      tail.current = null;
    }
    const secs = fadeIn.current;
    const g = a && secs > 0 && a.currentTime < secs ? fadeGains(a.currentTime / secs) : { in: 1, out: 0 };
    if (g.in === 1) fadeIn.current = 0;
    let moving = fadeIn.current > 0;
    if (a) {
      const want = levels.current.get(a) ?? 1;
      const now = shown.current.get(a) ?? want;
      const step = Math.abs(want - now) < 0.02 ? want : now + (want - now) * 0.15;
      if (step !== want) moving = true;
      shown.current.set(a, step);
      a.volume = step * g.in;
    }
    if (tail.current) tail.current.el.volume = (levels.current.get(tail.current.el) ?? 1) * g.out;
    if (!moving && !tail.current && fader.current) { clearInterval(fader.current); fader.current = null; }
    else if ((moving || tail.current) && !fader.current) fader.current = setInterval(() => setVolumesRef.current(), FADE_STEP);
  };
  /** Seconds the current song takes to come in; 0 once it's in. */
  const fadeIn = useRef(0);
  /** The level each element sounds at now, on its way to `levels`. */
  const shown = useRef(new Map<HTMLAudioElement, number>());
  const setVolumesRef = useRef(setVolumes);
  setVolumesRef.current = setVolumes;

  /** Cuts a transition short: only the current song, at its volume. */
  const endMix = () => {
    mixing.current = null;
    if (tail.current) setSrc(tail.current.el, null);
    tail.current = null;
    fadeIn.current = 0;
    setVolumesRef.current();
  };

  const dropPrepared = () => {
    if (prepared.current) setSrc(prepared.current.el, null);
    prepared.current = null;
  };

  /** Gives `el` the volume of the song `id`: at once if known, else when the server says. */
  const levelFor = (el: HTMLAudioElement, id: string) => {
    songOf.current.set(el, id);
    const known = knownLoudness(id);
    const want = sound.get().level ? levelGain(known) : 1;
    levels.current.set(el, want);
    shown.current.set(el, want);
    if (known !== undefined || !sound.get().level) return;
    void askLoudness(id, streamQuality(lowRef.current)).then((db) => {
      if (songOf.current.get(el) !== id || !sound.get().level) return;
      levels.current.set(el, levelGain(db));
      // Not heard yet: no need to go there in steps.
      if (el !== audio.current || el.currentTime < 0.1) shown.current.set(el, levelGain(db));
      setVolumesRef.current();
    });
  };
  const songOf = useRef(new Map<HTMLAudioElement, string>());

  /** Loads the place `it` in the other element, to go on with it without a wait. */
  const prepare = (it: Q.Item) => {
    const el = decks.current.find((d) => d && d !== audio.current);
    if (!el || tail.current) return;
    dropPrepared();
    const p = { key: it.key, el, ok: true };
    prepared.current = p;
    const id = it.track.id;
    levelFor(el, id);
    const start = (src: string) => { setSrc(el, src); el.load(); };
    if (!downloads.isDone(id)) return start(api.audioUrl(id, streamQuality(lowRef.current)));
    void downloads.blob(id).then((b) => {
      if (prepared.current !== p) return;
      start(b ? URL.createObjectURL(b) : api.audioUrl(id, streamQuality(lowRef.current)));
    });
  };

  /** (Re)loads the current song at `at` seconds, playing unless `paused`: from the phone
   * if it's downloaded, else from the server. */
  const load = useCallback((id: string, at: number, paused = false) => {
    const a = audio.current;
    if (!a) return;
    cancelRetry();
    endMix();
    levelFor(a, id);
    setVolumesRef.current();
    const n = ++loads.current;
    const start = (src: string) => {
      setSrc(a, src);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Goes on with the prepared song: over the end of this one for `secs`, or right away. */
  const swap = (secs: number) => {
    const old = audio.current;
    const el = prepared.current?.el;
    if (!old || !el) return;
    cancelRetry();
    // A downloaded file still being read for the other song no longer matters.
    loads.current++;
    endMix();
    prepared.current = null;
    audio.current = el;
    if (secs > 0) {
      tail.current = { el: old, secs };
      fadeIn.current = secs;
    } else {
      setSrc(old, null);
    }
    setVolumesRef.current();
    setLoading(el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
    el.play().catch((e: Error) => {
      if (e.name !== "AbortError" && e.name !== "NotSupportedError") setError("No se pudo reproducir: " + e.message);
    });
  };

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
    const mix = mixing.current?.key === item?.key ? mixing.current?.secs ?? 0 : 0;
    mixing.current = null;
    if (!a || !current || !item) {
      if (a && !current) { cancelRetry(); endMix(); dropPrepared(); loads.current++; setSrc(a, null); }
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
      const p = prepared.current;
      if (p && p.key === item.key && p.ok && p.el.readyState >= HTMLMediaElement.HAVE_METADATA) {
        swap(mix);
        onTime();
        position();
      } else {
        dropPrepared();
        load(current.id, 0);
      }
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
    dropPrepared();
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
      endMix();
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
      endMix();
      a.currentTime = 0;
      return;
    }
    const i = Q.before(qRef.current);
    if (i < 0) {
      endMix();
      if (a?.src) a.currentTime = 0;
      return;
    }
    goTo(i);
  }, [goTo]);

  const seek = useCallback((secs: number) => {
    const a = audio.current;
    if (!a || !isFinite(secs)) return;
    const at = Math.max(0, secs);
    endMix();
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

  /** Near the end: loads the next song, and starts the transition when it's time. */
  const lookAhead = (a: HTMLAudioElement) => {
    const cur = qRef.current;
    if (!current || a.paused || !isFinite(a.duration) || mixing.current || cur.repeat === "one") return;
    const left = a.duration - a.currentTime;
    if (left > PREPARE_SECS + sound.get().mix) return;
    const i = playableAfter(cur);
    const it = cur.items[i];
    if (!it || i === cur.index) return dropPrepared();
    if (prepared.current?.key !== it.key) prepare(it);
    const p = prepared.current;
    const secs = mixLength(sound.get().mix, current, a.duration, it.track, cur.repeat);
    if (!p?.ok || left > secs || left < 1 || p.el.readyState < HTMLMediaElement.HAVE_METADATA) return;
    mixing.current = { key: it.key, secs: Math.min(secs, left) };
    goTo(i);
  };

  const onTime = () => {
    const a = audio.current;
    if (a) lookAhead(a);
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
  useEffect(() => () => { cancelRetry(); if (fader.current) clearInterval(fader.current); fader.current = null; }, []);

  // The leveling switch, for the songs already loaded.
  useEffect(() => {
    for (const el of decks.current) {
      const id = el && songOf.current.get(el);
      if (!el || !id) continue;
      if (!leveling) { levels.current.set(el, 1); continue; }
      void askLoudness(id, streamQuality(lowRef.current)).then((db) => {
        if (songOf.current.get(el) !== id || !sound.get().level) return;
        levels.current.set(el, levelGain(db));
        setVolumesRef.current();
      });
    }
    setVolumesRef.current();
  }, [leveling]);

  // The equalizer: on, both elements go through it; off, new ones that never did.
  const throughEq = useRef(false);
  /** What to go on with in the new elements. */
  const goOn = useRef<{ id: string; at: number; paused: boolean } | null>(null);
  useEffect(() => {
    if (!eqOn) {
      if (!throughEq.current) return;
      throughEq.current = false;
      const a = audio.current;
      goOn.current = a?.src && current ? { id: current.id, at: a.currentTime || resumeAt.current, paused: a.paused && !pending.current } : null;
      endMix();
      dropPrepared();
      cancelRetry();
      loads.current++;
      if (a) setSrc(a, null);
      eq.release();
      setDeckSet((n) => n + 1);
      return;
    }
    // Opened with it on: it starts with the first tap on play (see onPlay).
    if (audio.current?.src) attachEq();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eqOn]);
  useEffect(() => {
    const g = goOn.current;
    goOn.current = null;
    if (g) load(g.id, g.at, g.paused);
  }, [deckSet, load]);
  const attachEq = () => {
    throughEq.current = true;
    eq.attach(decks.current.filter((d) => d !== null), () => !!audio.current && !audio.current.paused && audio.current.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA);
    eq.setPreset(sound.get().preset);
  };
  useEffect(() => eq.setPreset(preset), [preset]);

  /** Events of the current song's element only: the other one's are not the player's. */
  const mine = (f: () => void) => (e: SyntheticEvent<HTMLAudioElement>) => { if (e.currentTarget === audio.current) f(); };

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
        {deckRefs.map((ref, n) => (
          <audio
            key={`${deckSet}:${n}`}
            ref={ref}
            preload="auto"
            onPlay={mine(() => { if (eqOn) attachEq(); setPlaying(true); if (ms) ms.playbackState = "playing"; position(); })}
            onPause={mine(() => {
              endMix(); cancelStall(); setPlaying(false); if (ms) ms.playbackState = "paused"; position();
              const a = audio.current;
              if (a && !a.ended) savePos(a.currentTime);
            })}
            onWaiting={mine(onWaiting)}
            onPlaying={mine(() => { if (item && audio.current) plays.begin(item.key, item.track.id, audio.current.currentTime); cancelStall(); setLoading(false); tries.current = 0; setError(null); position(); })}
            onCanPlay={mine(() => setLoading(false))}
            onLoadedMetadata={mine(() => { onTime(); position(); })}
            onDurationChange={mine(() => { onTime(); position(); })}
            onSeeked={mine(() => { onTime(); position(); })}
            onTimeUpdate={mine(onTime)}
            onEnded={mine(() => {
              plays.end();
              const cur = qRef.current;
              if (cur.repeat === "one") return again();
              const i = playableAfter(cur);
              if (i >= 0) return goTo(i);
              // End of the queue: next time it starts this song from the beginning.
              setPlaying(false);
              resumeAt.current = 0;
              savePos(0);
            })}
            onError={(e) => {
              if (e.currentTarget === audio.current) onError();
              // The next song didn't load: it's tried again as usual when its turn comes.
              else if (prepared.current?.el === e.currentTarget) prepared.current.ok = false;
            }}
          />
        ))}
      </TimeCtx.Provider>
    </PlayerCtx.Provider>
  );
}
