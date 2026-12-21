// Tests for src/lyricscore.ts. Run: npm test (Node 22.6+ with type stripping).
import * as L from "../src/lyricscore.ts";
import assert from "node:assert/strict";

const lines = [
  { start: 1000, end: 3000, text: "uno" },
  { start: 3000, end: 5000, text: "dos" },
  { start: 9000, end: 12000, text: "tres" },
];
assert.equal(L.currentLine(lines, 0), -1);
assert.equal(L.currentLine(lines, 999), -1);
assert.equal(L.currentLine(lines, 1000), 0);
assert.equal(L.currentLine(lines, 4999), 1);
// In a gap the last line sung stays lit.
assert.equal(L.currentLine(lines, 7000), 1);
assert.equal(L.currentLine(lines, 60000), 2);
assert.equal(L.currentLine([], 5000), -1);

const DAY = 24 * 3600 * 1000;
const found: L.Kept = { data: { sources: [{ provider: "lrclib-synced", name: "LRCLib", synced: true, lines }] }, saved: 0 };
const none: L.Kept = { data: { sources: [] }, saved: 0 };
assert.equal(L.fresh(found, 13 * DAY, false), true);
assert.equal(L.fresh(found, 15 * DAY, false), false);
assert.equal(L.fresh(found, 400 * DAY, true), true);
assert.equal(L.fresh(none, 2 * DAY, false), true);
assert.equal(L.fresh(none, 4 * DAY, false), false);
// "None" is asked again even for a downloaded song.
assert.equal(L.fresh(none, 4 * DAY, true), false);

const kept = [
  { id: "a", saved: 1 },
  { id: "b", saved: 5 },
  { id: "c", saved: 3 },
  { id: "d", saved: 2 },
];
assert.deepEqual(L.toForget(kept, () => false, 2).sort(), ["a", "d"]);
assert.deepEqual(L.toForget(kept, (id) => id === "a", 2), ["d"]);
assert.deepEqual(L.toForget(kept, () => false, 10), []);

const two: L.LyricsData = { sources: [found.data.sources[0], { provider: "youtube", name: "YouTube Music", synced: false, lines }] };
assert.equal(L.pick(two, null), 0);
assert.equal(L.pick(two, "youtube"), 1);
assert.equal(L.pick(two, "gone"), 0);

console.log("lyrics: ok");
