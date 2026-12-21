import type { SentimentSample } from "./contract";

export interface Lane {
  readonly height: number;
  /** Largest vertical swing a score of +/-1 produces, in px. */
  readonly amplitude: number;
  /** Ribbon thickness at volume 1, in px. */
  readonly maxThickness: number;
}

const round = (n: number): number => Math.round(n * 10) / 10;

/**
 * Closed SVG path for one source's ribbon. The centre line moves with score, the
 * thickness with attention (volume), so a loud-but-neutral source reads as a fat flat
 * band and a quiet-but-extreme one as a thin displaced line.
 */
export function ribbonPath(
  samples: readonly SentimentSample[],
  x: (t: number) => number,
  laneTop: number,
  lane: Lane,
): string {
  if (samples.length < 2) return "";
  const mid = laneTop + lane.height / 2;
  const upper: string[] = [];
  const lower: string[] = [];
  for (const s of samples) {
    const centre = mid - s.score * lane.amplitude;
    const half = (Math.max(s.volume, 0.08) * lane.maxThickness) / 2;
    const px = round(x(s.t));
    upper.push(`${px},${round(centre - half)}`);
    lower.push(`${px},${round(centre + half)}`);
  }
  return `M${upper.join("L")}L${lower.reverse().join("L")}Z`;
}

/** Index of the sample nearest a time, for hover. Samples are sorted by time. */
export function nearestSample(samples: readonly SentimentSample[], t: number): number {
  if (samples.length === 0) return -1;
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((samples[mid] as SentimentSample).t < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return 0;
  const before = samples[lo - 1] as SentimentSample;
  const after = samples[lo] as SentimentSample;
  return t - before.t <= after.t - t ? lo - 1 : lo;
}
