import type { Point } from "./series";

// Deterministic: the same seed always yields the same series, so tests,
// screenshots and the preview page agree run to run.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MockOptions {
  readonly seed: number;
  readonly count: number;
  readonly end: number;
  readonly stepMs: number;
  readonly start: number;
  readonly drift: number;
  readonly volatility: number;
}

export function mockSeries(o: MockOptions): readonly Point[] {
  const rand = mulberry32(o.seed);
  const out: Point[] = [];
  let v = o.start;
  for (let i = 0; i < o.count; i++) {
    // Sum of uniforms approximates a normal step without needing Box-Muller.
    const shock = rand() + rand() + rand() - 1.5;
    v = Math.max(1, v * (1 + o.drift + o.volatility * shock));
    out.push({ t: o.end - (o.count - 1 - i) * o.stepMs, v });
  }
  return out;
}

export interface BandPoint extends Point {
  readonly lo: number;
  readonly hi: number;
}

/** Confidence band that widens with the horizon, like a forecast cone. */
export function mockBand(points: readonly Point[], width: number): readonly BandPoint[] {
  const n = points.length;
  return points.map((p, i) => {
    const spread = p.v * width * Math.sqrt((i + 1) / n);
    return { t: p.t, v: p.v, lo: p.v - spread, hi: p.v + spread };
  });
}
