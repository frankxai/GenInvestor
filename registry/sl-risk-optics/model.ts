import type { Point } from "@/components/starlight/sl-portfolio-line/series";

export type RiskInput = {
  equity: readonly Point[];
  assets: Readonly<Record<string, readonly Point[]>>;
  exposure: Readonly<Record<string, number>>;
};

export function logReturns(series: readonly Point[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < series.length; i++) {
    const a = (series[i - 1] as Point).v;
    const b = (series[i] as Point).v;
    out.push(a > 0 && b > 0 ? Math.log(b / a) : 0);
  }
  return out;
}

const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length);
export const stdev = (xs: readonly number[]): number => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};

/** Pearson correlation over the shared tail. Flat series have no defined correlation, reported as 0. */
export function pearson(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const x = a.slice(a.length - n);
  const y = b.slice(b.length - n);
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = (x[i] as number) - mx;
    const dy = (y[i] as number) - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
}

export function corrMatrix(assets: Readonly<Record<string, readonly Point[]>>): { symbols: string[]; matrix: number[][] } {
  const symbols = Object.keys(assets);
  const rets = symbols.map((s) => logReturns(assets[s] as readonly Point[]));
  return { symbols, matrix: rets.map((a) => rets.map((b) => pearson(a, b))) };
}

export function rollingVol(returns: readonly number[], window: number): number[] {
  const out: number[] = [];
  for (let i = window; i <= returns.length; i++) out.push(stdev(returns.slice(i - window, i)));
  return out;
}

export function maxDrawdown(series: readonly Point[]): number {
  let peak = -Infinity;
  let worst = 0;
  for (const p of series) {
    peak = Math.max(peak, p.v);
    if (peak > 0) worst = Math.min(worst, p.v / peak - 1);
  }
  return worst;
}

const Z = { low: -1.645, mid: 0, high: 1.645 } as const;

/** Lognormal percentile paths from the last value. Describes a model of the past, not a forecast. */
export function cone(last: number, mu: number, sigma: number, steps: number): { low: number[]; mid: number[]; high: number[] } {
  const path = (z: number): number[] => Array.from({ length: steps + 1 }, (_, t) => last * Math.exp((mu - 0.5 * sigma * sigma) * t + z * sigma * Math.sqrt(t)));
  return { low: path(Z.low), mid: path(Z.mid), high: path(Z.high) };
}

/** Diverging correlation colour: magnitude is opacity, sign picks the token. The number is always printed too. */
export const corrFill = (r: number): { token: string; opacity: number } => ({ token: r >= 0 ? "var(--signal)" : "var(--risk)", opacity: Math.min(1, Math.abs(r)) * 0.7 });

export const pct = (n: number, digits = 1): string => `${n < 0 ? "\u2212" : ""}${Math.abs(n * 100).toFixed(digits)}%`;
