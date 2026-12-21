import { SOURCES, type SentimentSample, type SentimentSeries, type SentimentSource } from "./contract";

export interface PricePoint {
  readonly t: number;
  readonly v: number;
}

export type DivergenceKind = "bearish" | "bullish";

export interface Divergence {
  readonly kind: DivergenceKind;
  readonly priceChange: number; // fraction, e.g. 0.12 = +12%
  readonly sentimentShift: number; // later third minus earlier third, in score units
}

export type Weights = Readonly<Partial<Record<SentimentSource, number>>>;

const DEFAULT_WEIGHTS: Weights = { news: 1, social: 0.6, onchain: 1, agent: 0.8 };

/** Volume-weighted consensus across sources at each timestamp of the densest source. */
export function consensus(series: SentimentSeries, weights: Weights = DEFAULT_WEIGHTS): readonly SentimentSample[] {
  const times = new Set<number>();
  for (const source of SOURCES) for (const s of series.bySource[source]) times.add(s.t);
  const out: SentimentSample[] = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    let num = 0;
    let den = 0;
    let vol = 0;
    for (const source of SOURCES) {
      const s = series.bySource[source].find((x) => x.t === t);
      if (!s) continue;
      const w = (weights[source] ?? 0) * Math.max(s.volume, 0.05);
      num += s.score * w;
      den += w;
      vol += s.volume;
    }
    if (den > 0) out.push({ t, score: num / den, volume: Math.min(1, vol / SOURCES.length) });
  }
  return out;
}

const mean = (xs: readonly number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export interface DivergenceOptions {
  /** Minimum absolute price move to count, as a fraction. */
  readonly minPriceMove?: number;
  /** Minimum sentiment shift to count, in score units. */
  readonly minSentimentShift?: number;
  /** Fewer samples than this and we say nothing rather than guess. */
  readonly minSamples?: number;
}

/**
 * Price and sentiment moving in opposite directions over the window. Sentiment shift is
 * the mean of the last third against the first third, which ignores single noisy samples.
 * Returns null when the data is too thin or the moves are too small to mean anything.
 */
export function detectDivergence(
  price: readonly PricePoint[],
  sentiment: readonly SentimentSample[],
  { minPriceMove = 0.03, minSentimentShift = 0.15, minSamples = 9 }: DivergenceOptions = {},
): Divergence | null {
  const first = price[0];
  const last = price[price.length - 1];
  if (!first || !last || first.v === 0 || sentiment.length < minSamples) return null;
  const third = Math.floor(sentiment.length / 3);
  const early = mean(sentiment.slice(0, third).map((s) => s.score));
  const late = mean(sentiment.slice(sentiment.length - third).map((s) => s.score));
  const priceChange = (last.v - first.v) / first.v;
  const sentimentShift = late - early;
  if (Math.abs(priceChange) < minPriceMove || Math.abs(sentimentShift) < minSentimentShift) return null;
  if (Math.sign(priceChange) === Math.sign(sentimentShift)) return null;
  return { kind: priceChange > 0 ? "bearish" : "bullish", priceChange, sentimentShift };
}
