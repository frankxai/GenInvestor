"use client";

import * as React from "react";
import { SlBotGrid } from "@/components/starlight/sl-bot-grid/sl-bot-grid";
import { mockMarkets } from "@/components/starlight/sl-markets-table/model";
import { SlPortfolioLine } from "@/components/starlight/sl-portfolio-line/sl-portfolio-line";
import { mockBand, mockSeries } from "@/components/starlight/sl-portfolio-line/mock-series";
import type { RangeKey } from "@/components/starlight/sl-portfolio-line/series";
import type { RiskInput } from "@/components/starlight/sl-risk-optics/model";
import { SlSentimentField } from "@/components/starlight/sl-sentiment-field/sl-sentiment-field";
import { createMockSentimentAdapter } from "@/components/starlight/sl-sentiment-field/mock-adapter";
import type { SentimentSeries } from "@/components/starlight/sl-sentiment-field/contract";
import { SlSignalFeed } from "@/components/starlight/sl-signal-feed/sl-signal-feed";
import { mockSignals } from "@/components/starlight/sl-signal-feed/model";
import { registerPortfolioActions } from "@/lib/starlight/portfolio/actions";
import { createMockBotDesk, createMockPortfolioAdapter } from "@/lib/starlight/portfolio/adapters";
import type { Balance, Bot } from "@/lib/starlight/portfolio/adapters";
import { createContextStore } from "@/lib/starlight/portfolio/context";
import type { PortfolioSnapshot } from "@/lib/starlight/portfolio/context";
import { createRuntime } from "@/lib/starlight/portfolio/runtime";

import dynamic from "next/dynamic";

const Reconciliation = dynamic(() => import("@/components/starlight/reconciliation"));
const SlAgentDock = dynamic(() => import("@/components/starlight/sl-agent-dock/sl-agent-dock").then((m) => m.SlAgentDock));
const SlApprovalCards = dynamic(() => import("@/components/starlight/sl-agent-dock/sl-approval-cards").then((m) => m.SlApprovalCards));
const SlAllocationOrbit = dynamic(() => import("@/components/starlight/sl-allocation-orbit/sl-allocation-orbit").then((m) => m.SlAllocationOrbit));
const SlMarketsTable = dynamic(() => import("@/components/starlight/sl-markets-table/sl-markets-table").then((m) => m.SlMarketsTable));
const SlRiskOptics = dynamic(() => import("@/components/starlight/sl-risk-optics/sl-risk-optics").then((m) => m.SlRiskOptics));

// Once mounted, keep panels alive so scrolling preserves filters and proposals.
function Deferred({ children, className, label }: { children: React.ReactNode; className: string; label: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    if (!ref.current || ready) return;
    if (!window.IntersectionObserver) {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setReady(true);
    }, { rootMargin: "160px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ready]);
  return (
    <div ref={ref} className={className}>
      {ready ? children : <button type="button" className="sl-ticker p-4 text-sm" onClick={() => setReady(true)}>Load {label}</button>}
    </div>
  );
}

function Markets() {
  const [rows] = React.useState(() => mockMarkets(2000));
  return <SlMarketsTable rows={rows} />;
}

// Everything below the adapters is mock data. Swap the adapters for server-backed, read-only ones
// to go live; nothing in this page can place an order.
const END = Date.UTC(2026, 11, 20);
const HOUR = 3_600_000;
const historyShape = mockSeries({ seed: 7, count: 5000, end: END, stepMs: HOUR, start: 100_000, drift: 0.0001, volatility: 0.01 });
const benchmark = mockSeries({ seed: 11, count: 5000, end: END, stepMs: HOUR, start: 4_000, drift: 0.00008, volatility: 0.006 });
const btcPrice = Array.from({ length: 48 }, (_, i) => ({ t: i, v: 100 * (1 + 0.002 * i) }));
const WINDOW = { from: END - 30 * 86_400_000, to: END };
const signals = mockSignals(END);
const assetSeeds: Record<string, number> = { BTC: 21, ETH: 22, NVDA: 23, MSFT: 24, VWCE: 25 };
const assets = Object.fromEntries(Object.entries(assetSeeds).map(([k, seed]) => [k, mockSeries({ seed, count: 240, end: END, stepMs: HOUR, start: 100, drift: 0.0001, volatility: 0.012 })]));

function createDesk() {
  const runtime = createRuntime();
  const desk = createMockBotDesk();
  const portfolio = createMockPortfolioAdapter();
  const context = createContextStore({
    portfolio,
    bots: desk,
    now: () => new Date(),
    pendingProposals: () => runtime.human.proposals().filter((p) => p.status === "pending").length,
  });
  registerPortfolioActions(runtime, { context, bots: desk, kill: desk });
  return { runtime, desk, context, portfolio };
}

const eur = (n: number): string => n.toLocaleString("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export default function PortfolioPage() {
  const [{ runtime, desk, context, portfolio }] = React.useState(createDesk);
  const [range, setRange] = React.useState<RangeKey>("ALL");
  const [showCash, setShowCash] = React.useState(false);
  const [balances, setBalances] = React.useState<Balance[]>([]);
  const [bots, setBots] = React.useState<Bot[]>([]);
  const [snapshot, setSnapshot] = React.useState<PortfolioSnapshot | null>(null);
  const [version, setVersion] = React.useState(0);
  const [sentiment, setSentiment] = React.useState<readonly SentimentSeries[]>([]);

  const refresh = React.useCallback(() => {
    void portfolio.getBalances().then(setBalances);
    void desk.listBots().then(setBots);
    void context.refresh().then(setSnapshot);
    setVersion((n) => n + 1);
  }, [desk, context, portfolio]);

  React.useEffect(refresh, [refresh]);
  React.useEffect(() => {
    void createMockSentimentAdapter({ divergent: ["BTC"] }).load(["BTC", "ETH"], WINDOW).then(setSentiment);
  }, []);

  // Preserve the mock returns while anchoring the last point to the EUR book.
  const total = snapshot?.totalValue;
  const { series, band } = React.useMemo(() => {
    if (total === undefined) return { series: [], band: [] };
    const factor = total / historyShape[historyShape.length - 1]!.v;
    const series = historyShape.map(({ t, v }) => ({ t, v: v * factor }));
    return { series, band: mockBand(series, 0.04) };
  }, [total]);
  const risk: RiskInput = React.useMemo(() => ({ equity: series, assets, exposure: snapshot?.allocationByTheme ?? {} }), [snapshot, series]);

  return (
    <main className="bg-background text-foreground mx-auto flex max-w-[96rem] flex-col gap-6 p-4 sm:p-6 xl:grid xl:grid-cols-[minmax(0,1fr)_22rem] xl:items-start">
      <title>Starlight Portfolio | Read-only demo</title>
      <header className="max-xl:order-1 flex flex-wrap items-end justify-between gap-3 xl:col-span-2">
        <div>
          <h1 className="sl-ticker text-muted-foreground text-xs">Portfolio · mock data · read-only</h1>
          <p className="sl-numeral text-5xl leading-none" data-testid="total">{snapshot ? eur(snapshot.totalValue) : "\u00a0"}</p>
        </div>
        <button type="button" aria-expanded={showCash} aria-controls="cash-check"
          className="sl-ticker rounded-full border px-4 py-3 text-sm hover:bg-muted" onClick={() => setShowCash(!showCash)}>
          {showCash ? "Close comparison" : "Reconcile cash"}
        </button>
        <div id="cash-check" hidden={!showCash} className="w-full">
          {showCash && <Reconciliation balances={balances} asOf={END} />}
        </div>
      </header>

      <div className="max-xl:order-9 xl:col-span-2">
        <SlSentimentField series={sentiment} prices={{ BTC: btcPrice }} />
      </div>

      <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-6">
        <div className="sl-glass-strong max-xl:order-2 rounded-2xl p-4 sm:p-6">
          <SlPortfolioLine series={series} benchmark={benchmark} benchmarkLabel="S&P 500" band={band} renderer="svg" format={eur} range={range} onRangeChange={setRange} events={[{ t: series[1800]?.t ?? END, label: "Rebalance" }]} />
        </div>
        <Deferred label="markets" className="min-w-0 min-h-96 max-xl:order-8">
          <Markets />
        </Deferred>
        <Deferred label="allocation and risk" className="grid min-h-96 min-w-0 gap-6 md:grid-cols-2 md:items-start max-xl:order-6">
          {snapshot ? <SlAllocationOrbit snapshot={snapshot} className="max-xl:order-6" /> : null}
          <SlRiskOptics input={risk} className="max-xl:order-7" />
        </Deferred>
        <SlSignalFeed signals={signals} now={END} className="max-xl:order-3" />
      </div>

      <div className="contents xl:sticky xl:top-6 xl:flex xl:flex-col xl:gap-6">
        <SlBotGrid bots={bots} runtime={runtime} onChanged={refresh} className="max-xl:order-4" />
        <Deferred label="agent dock" className="min-h-64 min-w-0 max-xl:order-5">
          <SlAgentDock
            agent={runtime.agent}
            getContext={context.getSnapshot}
            onActivity={() => setVersion((n) => n + 1)}
            approvals={<SlApprovalCards human={runtime.human} version={version} onSettled={refresh} />}
          />
        </Deferred>
      </div>
    </main>
  );
}
