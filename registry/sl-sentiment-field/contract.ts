// Data contract for sl-sentiment-field. Adapters return this shape; the component
// never sees a vendor payload. Scores are -1 (bearish) to 1 (bullish).

export type SentimentSource = "news" | "social" | "onchain" | "agent";
export const SOURCES: readonly SentimentSource[] = ["news", "social", "onchain", "agent"];

export interface Evidence {
  readonly id: string;
  readonly source: SentimentSource;
  readonly title: string;
  readonly t: number;
  /** Provenance link. Rendered as text, never fetched by the component. */
  readonly url?: string;
}

export interface SentimentSample {
  readonly t: number;
  readonly score: number;
  /** Relative attention, 0 to 1. Drives ribbon thickness. */
  readonly volume: number;
  readonly evidence?: readonly Evidence[];
}

export interface SentimentSeries {
  readonly asset: string;
  readonly bySource: Readonly<Record<SentimentSource, readonly SentimentSample[]>>;
}

export interface SentimentWindow {
  readonly from: number;
  readonly to: number;
}

/** Read-only by construction: there is no method here that can place or change anything. */
export interface SentimentAdapter {
  load(assets: readonly string[], window: SentimentWindow): Promise<readonly SentimentSeries[]>;
}

function validSample(s: unknown): s is SentimentSample {
  if (typeof s !== "object" || s === null) return false;
  const o = s as Record<string, unknown>;
  return (
    typeof o.t === "number" && Number.isFinite(o.t) &&
    typeof o.score === "number" && o.score >= -1 && o.score <= 1 &&
    typeof o.volume === "number" && o.volume >= 0 && o.volume <= 1
  );
}

/**
 * Boundary guard. An adapter that returns out-of-range or malformed data is rejected
 * outright rather than clamped, so a broken feed shows as an error, not a confident chart.
 */
export function assertSentimentSeries(value: unknown): asserts value is SentimentSeries {
  const o = value as { asset?: unknown; bySource?: Record<string, unknown> } | null;
  if (!o || typeof o.asset !== "string" || !o.bySource) throw new Error("sentiment: malformed series");
  for (const source of SOURCES) {
    const samples = o.bySource[source];
    if (!Array.isArray(samples)) throw new Error(`sentiment: ${o.asset} is missing source ${source}`);
    let prev = -Infinity;
    for (const s of samples) {
      if (!validSample(s)) throw new Error(`sentiment: ${o.asset}/${source} has an out-of-range sample`);
      if (s.t <= prev) throw new Error(`sentiment: ${o.asset}/${source} is not sorted by time`);
      prev = s.t;
    }
  }
}
