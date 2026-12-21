// Pure series maths for sl-portfolio-line. No React, no DOM: it must be testable
// and fast enough that scrubbing 5,000 points never blocks a frame.

export interface Point {
  readonly t: number; // epoch ms
  readonly v: number;
}

export type RangeKey = "1D" | "1W" | "1M" | "3M" | "YTD" | "1Y" | "ALL";

const DAY = 86_400_000;
const SPAN: Record<Exclude<RangeKey, "YTD" | "ALL">, number> = {
  "1D": DAY,
  "1W": 7 * DAY,
  "1M": 30 * DAY,
  "3M": 91 * DAY,
  "1Y": 365 * DAY,
};

/** Start time of a range, given the last point's time. */
export function rangeStart(range: RangeKey, end: number, first: number): number {
  if (range === "ALL") return first;
  if (range === "YTD") return Date.UTC(new Date(end).getUTCFullYear(), 0, 1);
  return end - SPAN[range];
}

/** First index with t >= from. Series must be sorted by t. */
export function lowerBound(points: readonly Point[], from: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((points[mid] as Point).t < from) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function sliceFrom(points: readonly Point[], from: number): readonly Point[] {
  return points.slice(lowerBound(points, from));
}

/** Index of the point nearest in time. O(log n), so a scrub costs the same at 5k or 500k. */
export function nearestIndex(points: readonly Point[], t: number): number {
  if (points.length === 0) return -1;
  const i = lowerBound(points, t);
  if (i === 0) return 0;
  if (i === points.length) return points.length - 1;
  const before = points[i - 1] as Point;
  const after = points[i] as Point;
  return t - before.t <= after.t - t ? i - 1 : i;
}

/**
 * Largest-Triangle-Three-Buckets downsampling. Keeps the first and last point and
 * picks, per bucket, the point that forms the largest triangle with its neighbours,
 * so spikes and drawdowns survive where naive striding would erase them.
 */
export function lttb(points: readonly Point[], threshold: number): readonly Point[] {
  const n = points.length;
  if (threshold >= n || threshold < 3) return points;
  const out: Point[] = [points[0] as Point];
  const every = (n - 2) / (threshold - 2);
  let a = 0;
  for (let i = 0; i < threshold - 2; i++) {
    const nextStart = Math.floor((i + 1) * every) + 1;
    const nextEnd = Math.min(Math.floor((i + 2) * every) + 1, n);
    let avgT = 0;
    let avgV = 0;
    for (let j = nextStart; j < nextEnd; j++) {
      avgT += (points[j] as Point).t;
      avgV += (points[j] as Point).v;
    }
    const span = nextEnd - nextStart;
    avgT /= span;
    avgV /= span;

    const start = Math.floor(i * every) + 1;
    const end = Math.floor((i + 1) * every) + 1;
    const pa = points[a] as Point;
    let best = -1;
    let pick = start;
    for (let j = start; j < end; j++) {
      const p = points[j] as Point;
      const area = Math.abs((pa.t - avgT) * (p.v - pa.v) - (pa.t - p.t) * (avgV - pa.v));
      if (area > best) {
        best = area;
        pick = j;
      }
    }
    out.push(points[pick] as Point);
    a = pick;
  }
  out.push(points[n - 1] as Point);
  return out;
}

/** Rebase a series to 100 at its first point so a benchmark overlays honestly. */
export function rebase(points: readonly Point[]): readonly Point[] {
  const base = (points[0] as Point | undefined)?.v;
  if (base === undefined || base === 0) return points;
  return points.map((p) => ({ t: p.t, v: (p.v / base) * 100 }));
}
