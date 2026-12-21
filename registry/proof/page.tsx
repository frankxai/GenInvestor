"use client";

import * as React from "react";
import { SlPortfolioLine } from "@/components/starlight/sl-portfolio-line/sl-portfolio-line";
import { mockBand, mockSeries } from "@/components/starlight/sl-portfolio-line/mock-series";

import { SlSentimentField } from "@/components/starlight/sl-sentiment-field/sl-sentiment-field";
import { createMockSentimentAdapter } from "@/components/starlight/sl-sentiment-field/mock-adapter";
import type { SentimentSeries } from "@/components/starlight/sl-sentiment-field/contract";

const END = Date.UTC(2026, 11, 20);
const series = mockSeries({ seed: 7, count: 5000, end: END, stepMs: 3_600_000, start: 100_000, drift: 0.0001, volatility: 0.01 });
const benchmark = mockSeries({ seed: 11, count: 5000, end: END, stepMs: 3_600_000, start: 4_000, drift: 0.00008, volatility: 0.006 });
const band = mockBand(series, 0.04);
const btcPrice = Array.from({ length: 48 }, (_, i) => ({ t: i, v: 100 * (1 + 0.002 * i) }));
const WINDOW = { from: END - 30 * 86_400_000, to: END };

export default function ProofPage() {
  const [sentiment, setSentiment] = React.useState<readonly SentimentSeries[]>([]);
  React.useEffect(() => {
    void createMockSentimentAdapter({ divergent: ["BTC"] }).load(["BTC", "ETH"], WINDOW).then(setSentiment);
  }, []);
  return (
    <main className="bg-background text-foreground min-h-screen p-6">
      <div className="sl-glass-strong mx-auto max-w-3xl rounded-2xl p-6">
        <SlPortfolioLine
          series={series}
          benchmark={benchmark}
          benchmarkLabel="S&P 500"
          band={band}
          range="ALL"
          events={[{ t: series[2500]?.t ?? END, label: "Rebalance" }]}
        />
      </div>
      <div className="mx-auto mt-6 max-w-3xl">
        <SlSentimentField series={sentiment} prices={{ BTC: btcPrice }} />
      </div>
    </main>
  );
}
