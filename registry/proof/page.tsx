"use client";

import { SlPortfolioLine } from "@/components/starlight/sl-portfolio-line/sl-portfolio-line";
import { mockBand, mockSeries } from "@/components/starlight/sl-portfolio-line/mock-series";

const END = Date.UTC(2026, 11, 20);
const series = mockSeries({ seed: 7, count: 5000, end: END, stepMs: 3_600_000, start: 100_000, drift: 0.0001, volatility: 0.01 });
const benchmark = mockSeries({ seed: 11, count: 5000, end: END, stepMs: 3_600_000, start: 4_000, drift: 0.00008, volatility: 0.006 });
const band = mockBand(series, 0.04);

export default function ProofPage() {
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
    </main>
  );
}
