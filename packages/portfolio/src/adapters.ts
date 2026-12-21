// Read-only data ports and their deterministic mocks.
//
// Nothing here can write to a venue: the types expose reads only. Live adapters (eToro, Revolut X,
// Coinbase) implement the same interfaces on the server, with keys from the environment, and stay
// out of the client bundle. `BotKillPort` is the one control port. It halts a bot's own schedule and
// moves no money, and only the human-approved `bots.halt` action is wired to it.

export type Position = {
  symbol: string;
  qty: number;
  price: number;
  costBasis: number;
  theme: string;
};

export type Balance = { currency: string; amount: number };

export type BotStatus = "running" | "paused" | "halted" | "error";
export type BotHealth = "ok" | "degraded" | "down";

export type Bot = {
  id: string;
  name: string;
  status: BotStatus;
  health: BotHealth;
  schedule: string;
  pnl: number;
  attribution: { symbol: string; pnl: number }[];
};

export interface PortfolioAdapter {
  readonly id: string;
  getPositions(): Promise<Position[]>;
  getBalances(): Promise<Balance[]>;
}

export interface BotAdapter {
  readonly id: string;
  listBots(): Promise<Bot[]>;
}

export interface BotKillPort {
  halt(botId: string): Promise<void>;
}

const POSITIONS: Position[] = [
  { symbol: "BTC", qty: 0.42, price: 91_200, costBasis: 61_000, theme: "crypto" },
  { symbol: "ETH", qty: 4.1, price: 3_150, costBasis: 2_400, theme: "crypto" },
  { symbol: "NVDA", qty: 40, price: 186.5, costBasis: 120, theme: "ai" },
  { symbol: "MSFT", qty: 22, price: 512, costBasis: 410, theme: "ai" },
  { symbol: "VWCE", qty: 90, price: 134.2, costBasis: 118, theme: "index" },
];

const BOTS: Bot[] = [
  {
    id: "bot-dca-btc",
    name: "BTC weekly DCA",
    status: "running",
    health: "ok",
    schedule: "Mondays 09:00 UTC",
    pnl: 1_284.5,
    attribution: [{ symbol: "BTC", pnl: 1_284.5 }],
  },
  {
    id: "bot-rebalance",
    name: "Quarterly rebalance",
    status: "paused",
    health: "ok",
    schedule: "First day of quarter",
    pnl: -92.1,
    attribution: [
      { symbol: "NVDA", pnl: -140.6 },
      { symbol: "VWCE", pnl: 48.5 },
    ],
  },
  {
    id: "bot-grid-eth",
    name: "ETH range grid",
    status: "running",
    health: "degraded",
    schedule: "Every 15 minutes",
    pnl: 310.75,
    attribution: [{ symbol: "ETH", pnl: 310.75 }],
  },
];

const MOCK_CASH: Balance[] = [
  { currency: "EUR", amount: 4_250 },
  { currency: "USDC", amount: 1_800 },
];

// The simulation values USDC at par. Use the same fixtures for the static
// first paint and the async adapter. Never substitute this for a live balance.
export function mockOpeningValue(): number {
  const cash = MOCK_CASH.reduce((sum, b) => sum + b.amount, 0);
  const invested = POSITIONS.reduce((sum, p) => sum + p.qty * p.price, 0);
  return Math.round((cash + invested) * 100) / 100;
}

export function createMockPortfolioAdapter(): PortfolioAdapter {
  return {
    id: "mock-portfolio",
    getPositions: async () => POSITIONS.map((p) => ({ ...p })),
    getBalances: async () => MOCK_CASH.map((b) => ({ ...b })),
  };
}

/** One in-memory desk that is both the read adapter and the kill port, so a test can see a halt land. */
export function createMockBotDesk(): BotAdapter & BotKillPort {
  const bots = BOTS.map((b) => ({ ...b, attribution: b.attribution.map((a) => ({ ...a })) }));
  return {
    id: "mock-bots",
    listBots: async () => bots.map((b) => ({ ...b, attribution: b.attribution.map((a) => ({ ...a })) })),
    halt: async (botId) => {
      const bot = bots.find((b) => b.id === botId);
      if (!bot) throw new Error(`Unknown bot: ${botId}`);
      bot.status = "halted";
    },
  };
}
