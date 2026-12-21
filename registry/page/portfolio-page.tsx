"use client";

import * as React from "react";
import { SlAgentDock } from "@/components/starlight/sl-agent-dock/sl-agent-dock";
import { SlApprovalCards } from "@/components/starlight/sl-agent-dock/sl-approval-cards";
import { SlAllocationOrbit } from "@/components/starlight/sl-allocation-orbit/sl-allocation-orbit";
import { SlBotGrid } from "@/components/starlight/sl-bot-grid/sl-bot-grid";
import { SlMarketsTable } from "@/components/starlight/sl-markets-table/sl-markets-table";
import { mockMarkets } from "@/components/starlight/sl-markets-table/model";
import { SlPortfolioLine } from "@/components/starlight/sl-portfolio-line/sl-portfolio-line";
import { mockBand, mockSeries } from "@/components/starlight/sl-portfolio-line/mock-series";
import { SlRiskOptics } from "@/components/starlight/sl-risk-optics/sl-risk-optics";
import type { RiskInput } from "@/components/starlight/sl-risk-optics/model";
import { SlSentimentField } from "@/components/starlight/sl-sentiment-field/sl-sentiment-field";
import { createMockSentimentAdapter } from "@/components/starlight/sl-sentiment-field/mock-adapter";
import type { SentimentSeries } from "@/components/starlight/sl-sentiment-field/contract";
import { SlSignalFeed } from "@/components/starlight/sl-signal-feed/sl-signal-feed";
import { mockSignals } from "@/components/starlight/sl-signal-feed/model";
import { registerPortfolioActions } from "@/lib/starlight/portfolio/actions";
import { createMockBotDesk, createMockPortfolioAdapter } from "@/lib/starlight/portfolio/adapters";
import type { Bot } from "@/lib/starlight/portfolio/adapters";
import { createContextStore } from "@/lib/starlight/portfolio/context";
import type { PortfolioSnapshot } from "@/lib/starlight/portfolio/context";
import { createRuntime } from "@/lib/starlight/portfolio/runtime";

// Everything below the adapters is mock data. Swap the adapters for server-backed, read-only ones
// to go live; nothing in this page can place an order.
const END = Date.UTC(2026, 11, 20);
const HOUR = 3_600_000;
const series = mockSeries({ seed: 7, count: 5000, end: END, stepMs: HOUR, start: 100_000, drift: 0.0001, volatility: 0.01 });
const benchmark = mockSeries({ seed: 11, count: 5000, end: END, stepMs: HOUR, start: 4_000, drift: 0.00008, volatility: 0.006 });
const band = mockBand(series, 0.04);
const btcPrice = Array.from({ length: 48 }, (_, i) => ({ t: i, v: 100 * (1 + 0.002 * i) }));
const WINDOW = { from: END - 30 * 86_400_000, to: END };
const markets = mockMarkets(2000);
const signals = mockSignals(END);
const assetSeeds: Record<string, number> = { BTC: 21, ETH: 22, NVDA: 23, MSFT: 24, VWCE: 25 };
const assets = Object.fromEntries(Object.entries(assetSeeds).map(([k, seed]) => [k, mockSeries({ seed, count: 240, end: END, stepMs: HOUR, start: 100, drift: 0.0001, volatility: 0.012 })]));

function createDesk() {
  const runtime = createRuntime();
  const desk = createMockBotDesk();
  const context = createContextStore({
    portfolio: createMockPortfolioAdapter(),
    bots: desk,
    now: () => new Date(),
    pendingProposals: () => runtime.human.proposals().filter((p) => p.status === "pending").length,
  });
  registerPortfolioActions(runtime, { context, bots: desk, kill: desk });
  return { runtime, desk, context };
}

const eur = (n: number): string => n.toLocaleString("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export default function PortfolioPage() {
  const [{ runtime, desk, context }] = React.useState(createDesk);
  const [bots, setBots] = React.useState<Bot[]>([]);
  const [snapshot, setSnapshot] = React.useState<PortfolioSnapshot | null>(null);
  const [version, setVersion] = React.useState(0);
  const [sentiment, setSentiment] = React.useState<readonly SentimentSeries[]>([]);

  const refresh = React.useCallback(() => {
    void desk.listBots().then(setBots);
    void context.refresh().then(setSnapshot);
    setVersion((n) => n + 1);
  }, [desk, context]);

  React.useEffect(refresh, [refresh]);
  React.useEffect(() => {
    void createMockSentimentAdapter({ divergent: ["BTC"] }).load(["BTC", "ETH"], WINDOW).then(setSentiment);
  }, []);

  const risk: RiskInput = React.useMemo(() => ({ equity: series, assets, exposure: snapshot?.allocationByTheme ?? {} }), [snapshot]);

  return (
    <main className="bg-background text-foreground mx-auto flex max-w-[96rem] flex-col gap-6 p-4 sm:p-6 xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <header className="max-xl:order-1 flex flex-wrap items-end justify-between gap-3 xl:col-span-2">
        <div>
          <p className="sl-ticker text-muted-foreground text-xs">Portfolio · mock data · read-only</p>
          <p className="sl-numeral text-5xl leading-none" data-testid="total">{snapshot ? eur(snapshot.totalValue) : "\u00a0"}</p>
        </div>
        <p className="sl-ticker text-muted-foreground max-w-sm text-xs">Information only. Nothing here places an order. Anything that changes a bot waits for your confirmation.</p>
      </header>

      <div className="max-xl:order-9 grid gap-3 md:grid-cols-2 xl:col-span-2" aria-label="Sentiment">
        <SlSentimentField series={sentiment} prices={{ BTC: btcPrice }} />
      </div>

      <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-6">
        <div className="sl-glass-strong max-xl:order-2 rounded-2xl p-4 sm:p-6">
          <SlPortfolioLine series={series} benchmark={benchmark} benchmarkLabel="S&P 500" band={band} range="ALL" events={[{ t: series[1800]?.t ?? END, label: "Rebalance" }]} />
        </div>
        <SlMarketsTable rows={markets} className="max-xl:order-8" />
        <div className="contents md:grid md:grid-cols-2 md:items-start md:gap-6 max-xl:order-6">
          {snapshot ? <SlAllocationOrbit snapshot={snapshot} className="max-xl:order-6" /> : null}
          <SlRiskOptics input={risk} className="max-xl:order-7" />
        </div>
        <SlSignalFeed signals={signals} now={END} className="max-xl:order-3" />
      </div>

      <div className="contents xl:flex xl:flex-col xl:gap-6">
        <SlBotGrid bots={bots} runtime={runtime} onChanged={refresh} className="max-xl:order-4" />
        <SlAgentDock
          agent={runtime.agent}
          getContext={context.getSnapshot}
          onActivity={() => setVersion((n) => n + 1)}
          approvals={<SlApprovalCards human={runtime.human} version={version} onSettled={refresh} />}
          className="max-xl:order-5"
        />
      </div>
    </main>
  );
}
