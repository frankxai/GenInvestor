import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSentimentSeries, SOURCES } from "../sl-sentiment-field/contract.ts";
import type { SentimentSeries } from "../sl-sentiment-field/contract.ts";
import { consensus, detectDivergence } from "../sl-sentiment-field/divergence.ts";
import { createMockSentimentAdapter } from "../sl-sentiment-field/mock-adapter.ts";

const WINDOW = { from: Date.UTC(2026, 10, 20), to: Date.UTC(2026, 11, 20) };
const adapter = createMockSentimentAdapter({ divergent: ["BTC"] });
const load = async (assets: string[]): Promise<readonly SentimentSeries[]> => adapter.load(assets, WINDOW);
const rising = (n: number, up: boolean) => Array.from({ length: n }, (_, i) => ({ t: i, v: 100 * (1 + (up ? 1 : -1) * 0.002 * i) }));

test("mock adapter is deterministic and every series passes the contract", async () => {
  const a = await load(["BTC", "ETH"]);
  const b = await load(["BTC", "ETH"]);
  assert.deepEqual(a, b);
  for (const s of a) assertSentimentSeries(s);
  assert.equal(a[0]?.bySource.news.length, 48);
});

test("contract rejects out-of-range, unsorted and missing sources", async () => {
  const [s] = await load(["ETH"]);
  const ok = s as SentimentSeries;
  const bad = (mutate: (x: Record<string, unknown[]>) => void): unknown => {
    const copy = JSON.parse(JSON.stringify(ok)) as { bySource: Record<string, unknown[]> };
    mutate(copy.bySource);
    return copy;
  };
  assert.throws(() => assertSentimentSeries(bad((b) => { (b.news as { score: number }[])[3]!.score = 1.5; })), /out-of-range/);
  assert.throws(() => assertSentimentSeries(bad((b) => { (b.social as { t: number }[])[5]!.t = 0; })), /not sorted/);
  assert.throws(() => assertSentimentSeries(bad((b) => { delete b.onchain; })), /missing source onchain/);
  assert.throws(() => assertSentimentSeries(null), /malformed/);
});

test("planted divergence is flagged bearish when price rises and sentiment falls", async () => {
  const [btc] = await load(["BTC"]);
  const d = detectDivergence(rising(48, true), consensus(btc as SentimentSeries));
  assert.equal(d?.kind, "bearish");
  assert.ok((d?.sentimentShift ?? 0) < -0.15);
});

test("rising sentiment against a falling price is a bullish divergence", async () => {
  const [btc] = await load(["BTC"]);
  const inverted = consensus(btc as SentimentSeries).map((x) => ({ ...x, score: -x.score }));
  const d = detectDivergence(rising(48, false), inverted);
  assert.equal(d?.kind, "bullish");
  assert.ok((d?.priceChange ?? 0) < 0 && (d?.sentimentShift ?? 0) > 0.15);
});

test("agreeing price and sentiment is not a divergence", async () => {
  const [btc] = await load(["BTC"]);
  assert.equal(detectDivergence(rising(48, false), consensus(btc as SentimentSeries)), null);
});

test("thin data and tiny moves say nothing instead of guessing", async () => {
  const [btc] = await load(["BTC"]);
  const c = consensus(btc as SentimentSeries);
  assert.equal(detectDivergence(rising(48, true), c.slice(0, 5)), null);
  assert.equal(detectDivergence(rising(48, true).map((p) => ({ ...p, v: 100 + p.t * 0.001 })), c), null);
  assert.equal(detectDivergence([], c), null);
});

test("consensus covers every sampled time and stays in range", async () => {
  const [eth] = await load(["ETH"]);
  const c = consensus(eth as SentimentSeries);
  assert.equal(c.length, 48);
  for (const s of c) assert.ok(s.score >= -1 && s.score <= 1 && s.volume >= 0 && s.volume <= 1);
  assert.equal(SOURCES.length, 4);
});

import { nearestSample, ribbonPath } from "../sl-sentiment-field/ribbon.ts";

const LANE = { height: 40, amplitude: 14, maxThickness: 16 };
const samp = (t: number, score: number, volume: number) => ({ t, score, volume });

test("ribbon is a closed path with one upper and one lower vertex per sample", () => {
  const d = ribbonPath([samp(0, 0, 0.5), samp(10, 0.5, 0.5), samp(20, -0.5, 0.5)], (t) => t, 0, LANE);
  assert.ok(d.startsWith("M") && d.endsWith("Z"));
  assert.equal(d.split("L").length, 6);
});

test("positive score moves the ribbon up (smaller y) and volume sets thickness", () => {
  const ys = (d: string): number[] => d.slice(1, -1).split("L").map((p) => Number(p.split(",")[1]));
  const up = ys(ribbonPath([samp(0, 1, 1), samp(10, 1, 1)], (t) => t, 0, LANE));
  const down = ys(ribbonPath([samp(0, -1, 1), samp(10, -1, 1)], (t) => t, 0, LANE));
  assert.ok((up[0] as number) < (down[0] as number));
  const thin = ys(ribbonPath([samp(0, 0, 0.1), samp(10, 0, 0.1)], (t) => t, 0, LANE));
  const fat = ys(ribbonPath([samp(0, 0, 1), samp(10, 0, 1)], (t) => t, 0, LANE));
  assert.ok((fat[3] as number) - (fat[0] as number) > (thin[3] as number) - (thin[0] as number));
});

test("a ribbon with fewer than two samples draws nothing", () => {
  assert.equal(ribbonPath([samp(0, 0, 1)], (t) => t, 0, LANE), "");
  assert.equal(ribbonPath([], (t) => t, 0, LANE), "");
});

test("nearestSample picks the closer neighbour and clamps at the ends", () => {
  const s = [samp(10, 0, 1), samp(20, 0, 1), samp(40, 0, 1)];
  assert.equal(nearestSample(s, 0), 0);
  assert.equal(nearestSample(s, 99), 2);
  assert.equal(nearestSample(s, 24), 1);
  assert.equal(nearestSample(s, 31), 2);
  assert.equal(nearestSample([], 5), -1);
});
