import type { Evidence, SentimentAdapter, SentimentSample, SentimentSeries, SentimentSource, SentimentWindow } from "./contract";
import { SOURCES } from "./contract";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const HEADLINES: Record<SentimentSource, readonly string[]> = {
  news: ["Earnings beat expectations", "Regulator opens inquiry", "Partnership announced", "Guidance lowered"],
  social: ["Retail chatter spikes", "Influencer thread goes wide", "Sentiment cools after rally"],
  onchain: ["Large wallets accumulate", "Exchange inflows rise", "Active addresses at 30-day high"],
  agent: ["Agent consensus: hold", "Agent flags momentum fade", "Agent sees support holding"],
};

export interface MockOptions {
  readonly samples?: number;
  /** Assets whose sentiment is planted to run opposite to a rising price, for demos and tests. */
  readonly divergent?: readonly string[];
}

/** Deterministic: same asset and window give the same series on every run. */
export function createMockSentimentAdapter({ samples = 48, divergent = [] }: MockOptions = {}): SentimentAdapter {
  return {
    async load(assets: readonly string[], window: SentimentWindow): Promise<readonly SentimentSeries[]> {
      return assets.map((asset) => {
        const bySource = {} as Record<SentimentSource, readonly SentimentSample[]>;
        SOURCES.forEach((source, si) => {
          const r = rng(hash(`${asset}:${source}`));
          const step = (window.to - window.from) / (samples - 1);
          const planted = divergent.includes(asset);
          bySource[source] = Array.from({ length: samples }, (_, i) => {
            const t = Math.round(window.from + i * step);
            const progress = i / (samples - 1);
            const trend = planted ? 0.6 - 1.2 * progress : Math.sin(progress * Math.PI * 2 + si) * 0.35;
            const score = Math.max(-1, Math.min(1, trend + (r() - 0.5) * 0.2));
            const volume = Math.min(1, 0.25 + r() * 0.6);
            const headline = HEADLINES[source][Math.floor(r() * HEADLINES[source].length)] ?? "Update";
            const evidence: Evidence[] = i % 6 === 0 ? [{ id: `${asset}-${source}-${i}`, source, title: headline, t }] : [];
            return { t, score, volume, evidence };
          });
        });
        return { asset, bySource };
      });
    },
  };
}
