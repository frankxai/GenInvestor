"use client";

import * as React from "react";
import { SlPortfolioLine } from "@/components/starlight/sl-portfolio-line/sl-portfolio-line";
import { mockBand, mockSeries } from "@/components/starlight/sl-portfolio-line/mock-series";

import { SlSentimentField } from "@/components/starlight/sl-sentiment-field/sl-sentiment-field";
import { createMockSentimentAdapter } from "@/components/starlight/sl-sentiment-field/mock-adapter";
import type { SentimentSeries } from "@/components/starlight/sl-sentiment-field/contract";

import { SlAgentDock } from "@/components/starlight/sl-agent-dock/sl-agent-dock";
import { SlApprovalCards } from "@/components/starlight/sl-agent-dock/sl-approval-cards";
import { SlBotGrid } from "@/components/starlight/sl-bot-grid/sl-bot-grid";
import { createMockBotDesk, createMockPortfolioAdapter } from "@/lib/starlight/portfolio/adapters";
import type { Bot } from "@/lib/starlight/portfolio/adapters";
import { registerPortfolioActions } from "@/lib/starlight/portfolio/actions";
import { createContextStore } from "@/lib/starlight/portfolio/context";
import { createRuntime } from "@/lib/starlight/portfolio/runtime";

function createDesk() {
  const runtime = createRuntime();
  const desk = createMockBotDesk();
  const context = createContextStore({
    portfolio: createMockPortfolioAdapter(),
    bots: desk,
    now: () => new Date(),
    pendingProposals: () => runtime.human.proposals().filter((x) => x.status === "pending").length,
  });
  registerPortfolioActions(runtime, { context, bots: desk, kill: desk });
  return { runtime, desk, context };
}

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
  const [{ runtime, desk, context }] = React.useState(createDesk);
  const [version, setVersion] = React.useState(0);
  const bump = React.useCallback(() => setVersion((n) => n + 1), []);
  const [bots, setBots] = React.useState<Bot[]>([]);
  const refreshBots = React.useCallback(() => void desk.listBots().then(setBots), [desk]);
  React.useEffect(refreshBots, [refreshBots]);
  React.useEffect(() => void context.refresh(), [context]);
  return (
    <main className="bg-background text-foreground min-h-screen p-6">
      <div className="sl-glass-strong mx-auto max-w-3xl rounded-2xl p-6">
        <SlPortfolioLine
          series={series}
          benchmark={benchmark}
          benchmarkLabel="S&P 500"
          band={band}
          range="ALL"
          events={[{ t: series[1800]?.t ?? END, label: "Rebalance" }]}
        />
      </div>
      <div className="mx-auto mt-6 max-w-3xl">
        <SlSentimentField series={sentiment} prices={{ BTC: btcPrice }} />
      </div>
      <div className="mx-auto mt-6 max-w-3xl">
        <SlBotGrid bots={bots} runtime={runtime} onChanged={() => { refreshBots(); bump(); }} />
      </div>
      <div className="mx-auto mt-6 max-w-3xl">
        <SlAgentDock
          agent={runtime.agent}
          getContext={context.getSnapshot}
          onActivity={bump}
          approvals={<SlApprovalCards human={runtime.human} version={version} onSettled={() => { refreshBots(); bump(); }} />}
        />
      </div>
    </main>
  );
}
