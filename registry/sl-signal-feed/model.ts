export type SignalKind = "divergence" | "bot" | "agent" | "news";
export type Severity = "info" | "watch" | "act";
export type Signal = { id: string; t: number; kind: SignalKind; severity: Severity; asset?: string; text: string; source: string };

export const KINDS: readonly SignalKind[] = ["divergence", "bot", "agent", "news"];

export function filterSignals(signals: readonly Signal[], kinds: ReadonlySet<SignalKind>, minSeverity: Severity): Signal[] {
  const rank: Record<Severity, number> = { info: 0, watch: 1, act: 2 };
  return signals.filter((s) => kinds.has(s.kind) && rank[s.severity] >= rank[minSeverity]).sort((a, b) => b.t - a.t || a.id.localeCompare(b.id));
}

/** Relative time against an explicit clock, so the same inputs always render the same text. */
export function ago(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

export function mockSignals(now: number): Signal[] {
  const m = 60_000;
  return [
    { id: "s1", t: now - 3 * m, kind: "divergence", severity: "watch", asset: "BTC", text: "Price up 9.4% while consensus sentiment fell 0.80.", source: "sentiment field" },
    { id: "s2", t: now - 11 * m, kind: "bot", severity: "act", asset: "ETH", text: "ETH range grid health is degraded and it is still trading.", source: "bot-grid-eth" },
    { id: "s3", t: now - 42 * m, kind: "agent", severity: "info", text: "Agent staged a pause for the quarterly rebalance. Waiting for you.", source: "agent dock" },
    { id: "s4", t: now - 3 * 60 * m, kind: "news", severity: "info", asset: "NVDA", text: "Headline volume on NVDA is 2.1 times its 30 day average.", source: "mock news" },
    { id: "s5", t: now - 26 * 60 * m, kind: "bot", severity: "info", asset: "BTC", text: "Weekly DCA bought on schedule.", source: "bot-dca-btc" },
  ];
}
