// The equalizer (Block 11, on trial). It needs Web Audio, which may stutter with the phone
// locked, so nothing here runs until it's turned on. An <audio> that goes through Web Audio
// can't leave it: turning the equalizer off takes new elements (see player.tsx).
import { useSyncExternalStore } from "react";
import { BANDS, PRESETS } from "./soundcore";

/** What the trial looks at: whether the sound engine kept up. */
export interface EqHealth {
  state: string;
  /** Seconds of music watched. */
  watched: number;
  /** Times the engine fell behind the clock, and seconds lost in all. */
  cuts: number;
  lost: number;
  /** Times Android stopped it (a call, another app). */
  stops: number;
}

const none: EqHealth = { state: "apagado", watched: 0, cuts: 0, lost: 0, stops: 0 };
let health = none;
const listeners = new Set<() => void>();
function report(change: Partial<EqHealth>) {
  health = { ...health, ...change };
  for (const f of listeners) f();
}

/** How often the engine's clock is compared (ms), and how far behind (s) counts as a cut. */
const CHECK = 5000;
const BEHIND = 0.08;

let ctx: AudioContext | null = null;
let input: GainNode;
let filters: BiquadFilterNode[] = [];
const sources = new WeakSet<HTMLAudioElement>();
let sounding: () => boolean = () => false;
let last: { wall: number; audio: number } | null = null;

function watch() {
  if (!ctx) return;
  if (sounding()) wake();
  const now = { wall: performance.now() / 1000, audio: ctx.currentTime };
  if (ctx.state === "running" && sounding()) {
    if (last) {
      const wall = now.wall - last.wall;
      const behind = wall - (now.audio - last.audio);
      report({ state: ctx.state, watched: health.watched + wall, ...(behind > BEHIND ? { cuts: health.cuts + 1, lost: health.lost + behind } : {}) });
    }
    last = now;
  } else {
    last = null;
  }
}

function open(): AudioContext {
  if (ctx) return ctx;
  // "playback": larger buffers, the least likely to run dry.
  const c = new AudioContext({ latencyHint: "playback" });
  ctx = c;
  input = c.createGain();
  filters = BANDS.map((hz) => {
    const f = c.createBiquadFilter();
    f.type = "peaking";
    f.frequency.value = hz;
    f.Q.value = 1;
    f.gain.value = 0;
    return f;
  });
  let node: AudioNode = input;
  for (const f of filters) { node.connect(f); node = f; }
  node.connect(c.destination);
  c.addEventListener("statechange", () => {
    last = null;
    if (c !== ctx) return;
    const stopped = c.state !== "running" && sounding();
    report({ state: c.state, stops: health.stops + (stopped ? 1 : 0) });
    if (stopped) wake();
  });
  setInterval(watch, CHECK);
  return c;
}

/** Lets the engine run again: browsers stop it until there's a tap, or during a call. */
function wake() {
  if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
}

export const eq = {
  /** Sends these elements through the equalizer. */
  attach(els: HTMLAudioElement[], isSounding: () => boolean) {
    const c = open();
    sounding = isSounding;
    for (const el of els) {
      if (sources.has(el)) continue;
      sources.add(el);
      c.createMediaElementSource(el).connect(input);
    }
    wake();
  },
  wake,
  setPreset(id: string) {
    if (!ctx) return;
    const gains = (PRESETS.find((p) => p.id === id) ?? PRESETS[0]).gains;
    // The curve's highest point goes down to 0 dB, so boosts don't distort.
    const hz = new Float32Array(200).map((_, i) => 20 * 1000 ** (i / 199));
    const total = new Float32Array(200).fill(1);
    const mag = new Float32Array(200);
    const phase = new Float32Array(200);
    filters.forEach((f, i) => {
      f.gain.cancelScheduledValues(0);
      f.gain.value = gains[i];
      f.getFrequencyResponse(hz, mag, phase);
      for (let k = 0; k < total.length; k++) total[k] *= mag[k];
    });
    input.gain.setTargetAtTime(1 / Math.max(1, ...total), ctx.currentTime, 0.03);
  },
  /** The elements that went through it are gone: the engine rests. */
  release() {
    sounding = () => false;
    last = null;
    ctx?.suspend().catch(() => {});
  },
  resetHealth() {
    last = null;
    report({ ...none, state: ctx?.state ?? none.state });
  },
};

export function useEqHealth(): EqHealth {
  return useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => health);
}
