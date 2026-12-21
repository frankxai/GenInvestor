import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS, ago, filterSignals, mockSignals } from "../sl-signal-feed/model.ts";

const NOW = Date.UTC(2026, 11, 21, 9);
const all = mockSignals(NOW);

test("newest first, and severity filters are a floor", () => {
  const out = filterSignals(all, new Set(KINDS), "info");
  assert.ok(out.every((s, i) => i === 0 || (out[i - 1] as typeof s).t >= s.t));
  assert.ok(filterSignals(all, new Set(KINDS), "watch").every((s) => s.severity !== "info"));
  assert.deepEqual(filterSignals(all, new Set(KINDS), "act").map((s) => s.id), ["s2"]);
});

test("kind filter removes kinds and an empty set shows nothing", () => {
  assert.ok(filterSignals(all, new Set(["bot"] as const), "info").every((s) => s.kind === "bot"));
  assert.deepEqual(filterSignals(all, new Set(), "info"), []);
});

test("relative time is deterministic and never negative", () => {
  assert.equal(ago(NOW - 5_000, NOW), "5s ago");
  assert.equal(ago(NOW - 11 * 60_000, NOW), "11m ago");
  assert.equal(ago(NOW - 3 * 3_600_000, NOW), "3h ago");
  assert.equal(ago(NOW - 2 * 86_400_000, NOW), "2d ago");
  assert.equal(ago(NOW + 10_000, NOW), "0s ago");
});
