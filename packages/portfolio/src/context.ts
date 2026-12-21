// The serializable snapshot an agent and the UI both read. Plain JSON, so it can be passed into a
// prompt, returned over MCP, or diffed in a test. `createContextStore` matches the shape React's
// useSyncExternalStore wants, which is how the registry's `usePortfolioContext` hook is built.

import type { BotAdapter, BotHealth, BotStatus, PortfolioAdapter } from "./adapters.ts";

export type PositionView = {
  symbol: string;
  theme: string;
  value: number;
  weight: number;
  unrealizedPnl: number;
};

export type BotView = { id: string; name: string; status: BotStatus; health: BotHealth; pnl: number };

export type PortfolioSnapshot = {
  asOf: string;
  currency: "EUR";
  totalValue: number;
  cash: number;
  positions: PositionView[];
  allocationByTheme: { [theme: string]: number };
  bots: BotView[];
  pendingProposals: number;
};

const cents = (n: number): number => Math.round(n * 100) / 100;
const weight = (n: number): number => Math.round(n * 10_000) / 10_000;

export interface SnapshotSources {
  portfolio: PortfolioAdapter;
  bots: BotAdapter;
  now: () => Date;
  pendingProposals: () => number;
}

export async function buildSnapshot(src: SnapshotSources): Promise<PortfolioSnapshot> {
  const [positions, balances, bots] = await Promise.all([src.portfolio.getPositions(), src.portfolio.getBalances(), src.bots.listBots()]);
  // The mock books cash in EUR and USDC at par. A live adapter converts before it returns.
  if (src.portfolio.id !== "mock-portfolio" && balances.some((b) => b.currency !== "EUR"))
    throw new Error("Convert cash to EUR before building a valued snapshot.");
  const cash = balances.reduce((sum, b) => sum + b.amount, 0);
  const invested = positions.reduce((sum, p) => sum + p.qty * p.price, 0);
  const total = invested + cash;

  const views = positions.map((p): PositionView => {
    const value = p.qty * p.price;
    return {
      symbol: p.symbol,
      theme: p.theme,
      value: cents(value),
      weight: total === 0 ? 0 : weight(value / total),
      unrealizedPnl: cents(p.qty * (p.price - p.costBasis)),
    };
  });

  const byTheme: { [theme: string]: number } = {};
  for (const v of views) byTheme[v.theme] = weight((byTheme[v.theme] ?? 0) + v.weight);

  return {
    asOf: src.now().toISOString(),
    currency: "EUR",
    totalValue: cents(total),
    cash: cents(cash),
    positions: views,
    allocationByTheme: byTheme,
    bots: bots.map((b) => ({ id: b.id, name: b.name, status: b.status, health: b.health, pnl: cents(b.pnl) })),
    pendingProposals: src.pendingProposals(),
  };
}

export interface ContextStore {
  getSnapshot(): PortfolioSnapshot | null;
  subscribe(listener: () => void): () => void;
  refresh(): Promise<PortfolioSnapshot>;
}

export function createContextStore(src: SnapshotSources): ContextStore {
  let current: PortfolioSnapshot | null = null;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: async () => {
      current = await buildSnapshot(src);
      for (const l of listeners) l();
      return current;
    },
  };
}
