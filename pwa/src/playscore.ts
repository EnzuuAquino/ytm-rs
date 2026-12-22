// What was heard of each song, for the account's history (Block 10): when a report is due
// and which stretch it covers. No browser or server here (see plays.ts), so it's testable.

export interface Schedule {
  play: string;
  /** Seconds after the start for the first reports, then one every `every`. */
  at: number[];
  every: number;
}
export interface Heard { from: number; to: number; elapsed: number; last: boolean }
export interface PlaysApi {
  start: (song: string) => Promise<Schedule>;
  time: (play: string, h: Heard) => Promise<unknown>;
}

interface Play {
  key: unknown;
  started: number;
  /** The start of the stretch not reported yet, and where the song was last. */
  from: number;
  at: number;
  schedule: Schedule | null;
  due: number;
  ended: boolean;
}

/** A jump longer than this (s) is a seek, not listening. */
const SEEK = 5;

export class Reporter {
  private cur: Play | null = null;

  private api: PlaysApi;
  private now: () => number;

  constructor(api: PlaysApi, now: () => number = () => Date.now() / 1000) {
    this.api = api;
    this.now = now;
  }

  /** A song started sounding at `pos`. The same `key` again is the same play going on. */
  begin(key: unknown, song: string, pos: number) {
    if (this.cur?.key === key) return;
    this.end();
    const p: Play = { key, started: this.now(), from: pos, at: pos, schedule: null, due: 0, ended: false };
    this.cur = p;
    this.api.start(song).then(
      (s) => {
        p.schedule = { ...s, at: [...s.at] };
        p.due = p.schedule.at.shift() ?? s.every;
        // It was left before the answer came.
        if (p.ended) this.send(p, true);
      },
      () => { /* Not reported: listening goes on the same. */ },
    );
  }

  /** The song is at `pos`, playing. */
  tick(pos: number) {
    const p = this.cur;
    if (!p) return;
    if (pos < p.at || pos > p.at + SEEK) p.from = pos;
    p.at = pos;
    if (!p.schedule || this.now() - p.started < p.due) return;
    if (p.at > p.from) this.send(p, false);
    p.due = p.schedule.at.shift() ?? p.due + p.schedule.every;
  }

  /** The song ended or was left. */
  end() {
    const p = this.cur;
    if (!p) return;
    this.cur = null;
    p.ended = true;
    if (p.schedule) this.send(p, true);
  }

  private send(p: Play, last: boolean) {
    const h = { from: p.from, to: p.at, elapsed: this.now() - p.started, last };
    p.from = p.at;
    this.api.time(p.schedule!.play, h).catch(() => {});
  }
}
