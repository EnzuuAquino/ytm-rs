// Tests for src/playscore.ts. Run: npm test
import assert from "node:assert/strict";
import { Reporter, type Heard, type Schedule } from "../src/playscore.ts";

let now = 0;
let sent: [string, Heard][] = [];
let started: string[] = [];
const waiting: ((s: Schedule) => void)[] = [];
const r = new Reporter({
  start: (song) => { started.push(song); return new Promise((ok) => waiting.push(ok)); },
  time: async (play, h) => { sent.push([play, h]); },
}, () => now);
const answer = async (play: string) => { waiting.shift()!({ play, at: [10, 20], every: 40 }); await new Promise((f) => setTimeout(f, 0)); };
const run = (from: number, to: number) => { for (let t = from; t <= to; t++) { r.tick(t); now++; } };

// On schedule, each report from where the last one ended.
r.begin(1, "a", 0);
await answer("A");
run(0, 25);
assert.deepEqual(sent.map(([p, h]) => [p, h.from, h.to, h.last]), [["A", 0, 10, false], ["A", 10, 20, false]]);
// The same play going on (a pause, a reconnection) doesn't start another.
r.begin(1, "a", 25);
assert.deepEqual(started, ["a"]);
// A seek isn't listening.
r.tick(100); r.tick(101);
r.end();
assert.deepEqual([sent[2][1].from, sent[2][1].to, sent[2][1].last], [100, 101, true]);
r.end();
assert.equal(sent.length, 3);
// The same place again after it ended is a new play; left before the answer came, it's still closed.
r.begin(1, "a", 0);
r.tick(1); r.tick(2);
r.begin(2, "b", 0);
await answer("A2");
assert.deepEqual(started, ["a", "a", "b"]);
assert.deepEqual([sent[3][0], sent[3][1].to, sent[3][1].last], ["A2", 2, true]);
console.log("plays: ok");
