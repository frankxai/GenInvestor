import { test } from "node:test";
import assert from "node:assert/strict";
import { lttb, nearestIndex, lowerBound, rebase, rangeStart, sliceFrom } from "../sl-portfolio-line/series.ts";
import type { Point } from "../sl-portfolio-line/series.ts";
import { mockSeries, mockBand } from "../sl-portfolio-line/mock-series.ts";

const END = Date.UTC(2026, 11, 20);
const five = (): readonly Point[] =>
  mockSeries({ seed: 7, count: 5000, end: END, stepMs: 3_600_000, start: 100_000, drift: 0.0001, volatility: 0.01 });

test("mock series is deterministic and sorted", () => {
  const a = five();
  const b = five();
  assert.deepEqual(a, b);
  assert.equal(a.length, 5000);
  for (let i = 1; i < a.length; i++) assert.ok((a[i] as Point).t > (a[i - 1] as Point).t);
});

test("lttb returns exactly the threshold and keeps both endpoints", () => {
  const s = five();
  const d = lttb(s, 600);
  assert.equal(d.length, 600);
  assert.deepEqual(d[0], s[0]);
  assert.deepEqual(d[599], s[4999]);
});

test("lttb keeps a lone spike that striding would erase", () => {
  const flat: Point[] = Array.from({ length: 5000 }, (_, i) => ({ t: i, v: 100 }));
  flat[2503] = { t: 2503, v: 900 };
  const d = lttb(flat, 300);
  assert.ok(d.some((p) => p.v === 900), "spike lost by decimation");
  // A naive every-nth stride of the same size does lose it, which is why lttb exists.
  const stride = flat.filter((_, i) => i % Math.floor(5000 / 300) === 0);
  assert.ok(!stride.some((p) => p.v === 900), "control: stride should miss the spike");
});

test("lttb passes small inputs through untouched", () => {
  const s = five().slice(0, 50);
  assert.equal(lttb(s, 600), s);
});

test("lttb output stays sorted by time", () => {
  const d = lttb(five(), 400);
  for (let i = 1; i < d.length; i++) assert.ok((d[i] as Point).t > (d[i - 1] as Point).t);
});

test("nearestIndex handles edges, exact hits and midpoints", () => {
  const s: Point[] = [{ t: 10, v: 1 }, { t: 20, v: 2 }, { t: 40, v: 3 }];
  assert.equal(nearestIndex(s, -5), 0);
  assert.equal(nearestIndex(s, 99), 2);
  assert.equal(nearestIndex(s, 20), 1);
  assert.equal(nearestIndex(s, 29), 1);
  assert.equal(nearestIndex(s, 31), 2);
  assert.equal(nearestIndex([], 5), -1);
});

test("rangeStart and sliceFrom cut the series by window", () => {
  const s = five();
  const last = (s[s.length - 1] as Point).t;
  const week = sliceFrom(s, rangeStart("1W", last, (s[0] as Point).t));
  assert.ok(week.length >= 167 && week.length <= 170, `1W at hourly steps, got ${week.length}`);
  assert.equal(lowerBound(s, last + 1), s.length);
  assert.equal(rangeStart("ALL", last, 123), 123);
});

test("rebase starts at 100 so a benchmark overlays honestly", () => {
  const r = rebase(five());
  assert.equal((r[0] as Point).v, 100);
});

test("band widens with the horizon", () => {
  const b = mockBand(five(), 0.05);
  const first = (b[0] as { hi: number; lo: number }).hi - (b[0] as { hi: number; lo: number }).lo;
  const last = (b[4999] as { hi: number; lo: number; v: number });
  assert.ok(last.hi - last.lo > first);
  assert.ok(last.lo < last.v && last.hi > last.v);
});

test("budget: decimating 5,000 points and 100k scrub lookups stay inside a frame", () => {
  const s = five();
  const t0 = performance.now();
  const d = lttb(s, 600);
  const decimate = performance.now() - t0;
  const t1 = performance.now();
  let acc = 0;
  const span = (s[4999] as Point).t - (s[0] as Point).t;
  for (let i = 0; i < 100_000; i++) acc += nearestIndex(s, (s[0] as Point).t + (i / 100_000) * span);
  const lookups = performance.now() - t1;
  console.log(`measured locally: lttb 5000->${d.length} ${decimate.toFixed(2)} ms, 100k lookups ${lookups.toFixed(1)} ms (${acc > 0 ? "ok" : "?"})`);
  assert.ok(decimate < 16, `decimation ${decimate} ms exceeds one 60fps frame`);
  assert.ok(lookups / 100_000 < 0.05, "one lookup must cost far under a frame");
});
