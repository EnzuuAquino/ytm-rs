// Tests for src/dlcore.ts. Run: npm test (Node 22.6+ with type stripping).
import * as D from "../src/dlcore.ts";
import assert from "node:assert/strict";

const MB = 1024 * 1024;
// Ranges: 1 MB at a time, the last one cut to the file.
assert.deepEqual(D.nextRange(0, null), { start: 0, end: MB - 1 });
assert.deepEqual(D.nextRange(MB, 2.5 * MB), { start: MB, end: 2 * MB - 1 });
assert.deepEqual(D.nextRange(2 * MB, 2.5 * MB), { start: 2 * MB, end: 2.5 * MB - 1 });
assert.equal(D.nextRange(2.5 * MB, 2.5 * MB), null);
assert.equal(D.nextRange(0, 0), null);

// Content-Range.
assert.deepEqual(D.contentRange("bytes 0-1048575/3500000"), { start: 0, end: 1048575, total: 3500000 });
assert.equal(D.contentRange("bytes */3500000"), null);
assert.equal(D.contentRange("bytes 5-4/10"), null);
assert.equal(D.contentRange("bytes 0-10/10"), null);
assert.equal(D.contentRange(null), null);

// The same cover at any size.
const a = D.coverKey("https://lh3.googleusercontent.com/abcDEF=w60-h60-l90-rj");
assert.equal(a, D.coverKey("https://lh3.googleusercontent.com/abcDEF=w544-h544-l90-rj"));
assert.notEqual(a, D.coverKey("https://lh3.googleusercontent.com/other=w60-h60"));
assert.equal(D.coverKey("https://i.ytimg.com/vi/abc/hqdefault.jpg"), D.coverKey("https://i.ytimg.com/vi/abc/sddefault.jpg?sqp=x"));
assert.notEqual(D.coverKey("https://i.ytimg.com/vi/abc/hqdefault.jpg"), D.coverKey("https://i.ytimg.com/vi/xyz/hqdefault.jpg"));

// Qualities and sizes.
assert.ok(D.isQuality("normal") && D.isQuality("max") && !D.isQuality("best") && !D.isQuality(null));
assert.deepEqual(D.QUALITIES.map((q) => q.id), ["low", "normal", "high", "max"]);
assert.equal(D.percent(50, 200), 25);
assert.equal(D.percent(5, null), 0);
assert.equal(D.percent(300, 200), 100);
assert.match(D.bytes(1.5 * MB), /^1,5 MB$/);
assert.match(D.bytes(800 * 1024), /^800 KB$/);
console.log("downloads: ok");
