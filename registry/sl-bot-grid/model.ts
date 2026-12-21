import type { Bot, BotHealth, BotStatus } from "@/lib/starlight/portfolio/adapters";

export const MIN_REASON = 8;
/** Matches the runtime default. The runtime enforces it; the button only waits so a click is never refused for being early. */
export const DWELL_MS = 600;

const MINUS = "\u2212";

export function formatSigned(n: number): string {
  const abs = Math.abs(n).toLocaleString("en-IE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n > 0) return `+\u20ac${abs}`;
  if (n < 0) return `${MINUS}\u20ac${abs}`;
  return `\u20ac${abs}`;
}

export type Tone = "gain" | "loss" | "flat";
export const toneOf = (n: number): Tone => (n > 0 ? "gain" : n < 0 ? "loss" : "flat");

export const STATUS_LABEL: Record<BotStatus, string> = { running: "Running", paused: "Paused", halted: "Halted", error: "Error" };
export const HEALTH_LABEL: Record<BotHealth, string> = { ok: "Healthy", degraded: "Degraded", down: "Down" };

export const canHalt = (bot: Pick<Bot, "status">): boolean => bot.status !== "halted";

export const reasonProblem = (reason: string): string | null =>
  reason.trim().length >= MIN_REASON ? null : `Give a reason of at least ${MIN_REASON} characters.`;

/** Largest absolute contribution first, with each bar's width relative to the biggest one. */
export function attributionBars(bot: Pick<Bot, "attribution">): { symbol: string; pnl: number; share: number }[] {
  const max = Math.max(0, ...bot.attribution.map((a) => Math.abs(a.pnl)));
  return [...bot.attribution]
    .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl))
    .map((a) => ({ symbol: a.symbol, pnl: a.pnl, share: max === 0 ? 0 : Math.abs(a.pnl) / max }));
}
