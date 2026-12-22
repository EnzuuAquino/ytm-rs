// Tests for src/soundcore.ts. Run: npm test
import assert from "node:assert/strict";
import { albumRun, BANDS, fadeGains, levelGain, mixLength, PRESETS } from "../src/soundcore.ts";
import type { Track } from "../src/types.ts";

const t = (album: string | null, track_nr: number | null, duration: number | null = 200): Track =>
  ({ id: "x", title: "x", artists: [], album: album ? { name: album, id: album } : null, duration, thumbs: [], track_nr, plays: null });

// Loud songs come down; quiet ones and unknown ones stay.
assert.ok(Math.abs(levelGain(6.0206) - 0.5) < 1e-4);
assert.equal(levelGain(-5), 1);
assert.equal(levelGain(null), 1);
assert.equal(levelGain(undefined), 1);

// Equal power all along, and whole at the ends.
for (const p of [0, 0.2, 0.5, 0.9, 1]) { const g = fadeGains(p); assert.ok(Math.abs(g.in ** 2 + g.out ** 2 - 1) < 1e-9); }
assert.equal(fadeGains(0).in, 0);
assert.equal(fadeGains(2).in, 1);

// Songs in a row on an album.
assert.equal(albumRun(t("A", 1), t("A", 2)), true);
assert.equal(albumRun(t("A", 2), t("A", 1)), false);
assert.equal(albumRun(t("A", 1), t("B", 2)), false);
assert.equal(albumRun(t("A", null), t("A", null)), true);
assert.equal(albumRun(t(null, null), t(null, null)), false);

// The transition's length.
const a = t("A", 5), b = t("B", 1);
assert.equal(mixLength(6, a, 200, b, "off"), 6);
assert.equal(mixLength(0, a, 200, b, "off"), 0);
assert.equal(mixLength(6, a, 200, b, "one"), 0);
assert.equal(mixLength(6, a, 200, t("A", 6), "all"), 0);
assert.equal(mixLength(12, a, 30, b, "off"), 10);
assert.equal(mixLength(12, a, 200, t("B", 1, 15), "off"), 5);
assert.equal(mixLength(12, a, NaN, b, "off"), 0);
assert.equal(mixLength(12, a, 2, b, "off"), 0);

for (const p of PRESETS) assert.equal(p.gains.length, BANDS.length);
console.log("sound: ok");
