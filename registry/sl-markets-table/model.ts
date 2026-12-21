export type AssetClass = "crypto" | "equity" | "etf";
export type Market = { symbol: string; name: string; klass: AssetClass; price: number; change24h: number; volume: number; spark: readonly number[] };
export type SortKey = "symbol" | "price" | "change24h" | "volume";
export type SortDir = "asc" | "desc";

export function filterMarkets(rows: readonly Market[], query: string, klass: AssetClass | "all"): Market[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (klass === "all" || r.klass === klass) && (q === "" || r.symbol.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)));
}

export function sortMarkets(rows: readonly Market[], key: SortKey, dir: SortDir): Market[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const cmp = key === "symbol" ? a.symbol.localeCompare(b.symbol) : a[key] - b[key];
    return cmp === 0 ? a.symbol.localeCompare(b.symbol) : sign * cmp;
  });
}

/** Text cells that start with a formula character are prefixed so a spreadsheet will not run them. Numbers are written as they are. */
const guard = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
const cell = (s: string): string => (/[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);

export function toCsv(rows: readonly Market[]): string {
  const head = "symbol,name,class,price,change24h,volume";
  const body = rows.map((r) => [cell(guard(r.symbol)), cell(guard(r.name)), r.klass, r.price, r.change24h, r.volume].join(","));
  return [head, ...body].join("\n");
}

export type Window = { start: number; end: number; padTop: number; padBottom: number };

/** Rows to mount for a scroll position. Everything else is replaced by spacer height. */
export function visibleWindow(total: number, scrollTop: number, viewport: number, rowHeight: number, overscan = 6): Window {
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const last = Math.min(total, Math.ceil((scrollTop + viewport) / rowHeight) + overscan);
  const start = Math.min(first, total);
  const end = Math.max(start, last);
  return { start, end, padTop: start * rowHeight, padBottom: (total - end) * rowHeight };
}

export function sparkPath(values: readonly number[], w: number, h: number): string {
  if (values.length < 2) return "";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return values.map((v, i) => `${i === 0 ? "M" : "L"}${((i / (values.length - 1)) * w).toFixed(1)} ${(h - ((v - lo) / (hi - lo || 1)) * h).toFixed(1)}`).join("");
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KLASS: AssetClass[] = ["crypto", "equity", "etf"];
const LETTERS = "ABCDEFGHIJKLMNOPRSTUVWXYZ";

/** Deterministic mock list. Not market data. */
export function mockMarkets(count: number, seed = 5): Market[] {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => {
    const symbol = `${LETTERS[i % LETTERS.length]}${LETTERS[Math.floor(i / LETTERS.length) % LETTERS.length]}${LETTERS[Math.floor(r() * LETTERS.length)]}${i}`;
    let v = 20 + r() * 400;
    const spark = Array.from({ length: 24 }, () => (v *= 1 + (r() - 0.5) * 0.04));
    const first = spark[0] as number;
    const last = spark[spark.length - 1] as number;
    return { symbol, name: `Mock asset ${i}`, klass: KLASS[i % 3] as AssetClass, price: Math.round(last * 100) / 100, change24h: Math.round((last / first - 1) * 10_000) / 10_000, volume: Math.round(r() * 5e7), spark };
  });
}
