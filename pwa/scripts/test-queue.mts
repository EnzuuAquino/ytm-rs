// Tests for src/queue.ts. Run: npm test (Node 22.6+ with type stripping).
import * as Q from "../src/queue.ts";
import assert from "node:assert/strict";
const T = (id: string) => ({ id, title: id, artists: [], album: null, duration: 10, thumbs: [], track_nr: null, plays: null });
const ids = (q: Q.Queue) => q.items.map((i) => i.track.id).join("");
const tr = [..."abcde"].map(T);
let q = Q.play(Q.empty, tr, 2, false);
assert.equal(ids(q), "abcde"); assert.equal(q.index, 2);
q = Q.playNext(q, [T("x")]); assert.equal(ids(q), "abcxde");
q = Q.append(q, [T("y"), T("z")]); assert.equal(ids(q), "abcxdeyz");
q = Q.remove(q, 0); assert.equal(ids(q), "bcxdeyz"); assert.equal(q.index, 1);
assert.equal(Q.remove(q, 1), q);
q = Q.move(q, 6, 0); assert.equal(ids(q), "zbcxdey"); assert.equal(Q.current(q)!.track.id, "c");
q = Q.move(q, 2, 5); assert.equal(Q.current(q)!.track.id, "c"); assert.equal(q.index, 5);
// shuffle round trip
let s = Q.play(Q.empty, tr, 1, false);
const on = Q.shuffle(s, true);
assert.equal(on.index, 0); assert.equal(Q.current(on)!.track.id, "b"); assert.equal([...ids(on)].sort().join(""), "abcde");
const on2 = Q.playNext(Q.remove(on, 1), [T("n")]);
const removed = on.items[1].track.id;
const off = Q.shuffle(on2, false);
assert.equal(ids(off), "abcde".replace(removed, "").replace("b", "bn")); assert.equal(Q.current(off)!.track.id, "b");
// play shuffled
const ps = Q.play(Q.empty, tr, 3, true); assert.equal(Q.current(ps)!.track.id, "d"); assert.equal(ps.original!.length, 5);
assert.equal(ids(Q.shuffle(ps, false)), "abcde");
// after / before with repeat
let e = Q.play(Q.empty, tr, 4, false); assert.equal(Q.after(e), -1); assert.equal(Q.after({ ...e, repeat: "all" }), 0);
assert.equal(Q.before({ ...e, index: 0 }), -1); assert.equal(Q.before({ ...e, index: 0, repeat: "all" }), 4);
assert.equal(Q.nextRepeat("off"), "all"); assert.equal(Q.nextRepeat("one"), "off");
// clear
const c = Q.clear(q); assert.equal(c.items.length, 1); assert.equal(c.index, 0);
// save / load
const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
Q.save(on2); const l = Q.load();
assert.equal(ids(l), ids(on2)); assert.equal(l.index, on2.index); assert.equal(ids({ ...l, items: l.original! }), ids({ ...on2, items: on2.original! }));
const fresh = Q.items([T("q")]); assert.ok(fresh[0].key > Math.max(...l.items.map((i) => i.key)));
store.set("ytml.queue", "garbage"); assert.equal(Q.load(), Q.empty);
Q.savePos({ key: 3, at: 42.5 }); assert.deepEqual(Q.loadPos(), { key: 3, at: 42.5 });
console.log("queue tests OK");
