"use client";

import { useMemo, useState } from "react";
import { filterMarkets, sortMarkets, sparkPath, toCsv, visibleWindow } from "./model";
import type { AssetClass, Market, SortDir, SortKey } from "./model";

export interface SlMarketsTableProps {
  rows: readonly Market[];
  className?: string;
  /** Height of the scrolling body in px. */
  height?: number;
}

const ROW = 44;
const COLS: { key: SortKey; label: string; align: string }[] = [
  { key: "symbol", label: "Asset", align: "text-left" },
  { key: "price", label: "Price", align: "text-right" },
  { key: "change24h", label: "24h", align: "text-right" },
  { key: "volume", label: "Volume", align: "text-right" },
];

const signed = (n: number): string => `${n < 0 ? "\u2212" : "+"}${Math.abs(n * 100).toFixed(2)}%`;

export function SlMarketsTable({ rows, className, height = 352 }: SlMarketsTableProps) {
  const [query, setQuery] = useState("");
  const [klass, setKlass] = useState<AssetClass | "all">("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "volume", dir: "desc" });
  const [scrollTop, setScrollTop] = useState(0);

  const shown = useMemo(() => sortMarkets(filterMarkets(rows, query, klass), sort.key, sort.dir), [rows, query, klass, sort]);
  const win = visibleWindow(shown.length, scrollTop, height, ROW);

  function exportCsv(): void {
    const url = URL.createObjectURL(new Blob([toCsv(shown)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "markets.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className={className} aria-label="Markets">
      <div className="sl-glass-strong flex flex-col gap-3 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="sl-mkt-q" className="sr-only">Search markets</label>
          <input id="sl-mkt-q" type="search" placeholder="Search" value={query} onChange={(e) => { setQuery(e.target.value); setScrollTop(0); }} className="bg-background min-h-11 min-w-0 flex-1 rounded-lg border px-3 text-base" />
          <label htmlFor="sl-mkt-k" className="sr-only">Asset class</label>
          <select id="sl-mkt-k" value={klass} onChange={(e) => { setKlass(e.target.value as AssetClass | "all"); setScrollTop(0); }} className="bg-background min-h-11 rounded-lg border px-2 text-base">
            <option value="all">All</option><option value="crypto">Crypto</option><option value="equity">Equity</option><option value="etf">ETF</option>
          </select>
          <button type="button" onClick={exportCsv} className="sl-ticker min-h-11 rounded-lg border px-3 text-sm">Export CSV</button>
        </div>

        <div role="table" aria-label="Markets" aria-rowcount={shown.length + 1} className="sl-ticker text-sm">
          <div role="row" aria-rowindex={1} className="text-muted-foreground grid grid-cols-[1fr_5rem_4.5rem_5rem] items-center gap-2 px-2 text-xs sm:grid-cols-[1fr_5rem_5rem_4.5rem_5rem]">
            {COLS.map((c, i) => (
              <div key={c.key} role="columnheader" aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className={`${c.align} ${i === 2 ? "sm:col-start-4" : ""}`}>
                <button type="button" className="min-h-9" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key && s.dir === "desc" ? "asc" : "desc" }))}>{c.label}</button>
              </div>
            ))}
          </div>
          <div role="rowgroup" style={{ height, overflowY: "auto" }} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} data-testid="markets-body" tabIndex={0} aria-label="Scroll the list">
            <div style={{ height: win.padTop }} aria-hidden="true" />
            {shown.slice(win.start, win.end).map((m, i) => (
              <div key={m.symbol} role="row" aria-rowindex={win.start + i + 2} style={{ height: ROW }} className="grid grid-cols-[1fr_5rem_4.5rem_5rem] items-center gap-2 px-2 sm:grid-cols-[1fr_5rem_5rem_4.5rem_5rem]">
                <div role="cell" className="min-w-0"><span className="font-medium">{m.symbol}</span> <span className="text-muted-foreground hidden truncate text-xs sm:inline">{m.klass}</span></div>
                <div role="cell" className="text-right">{m.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                <svg aria-hidden="true" viewBox="0 0 60 20" className="hidden w-full sm:block"><path d={sparkPath(m.spark, 60, 20)} fill="none" stroke={m.change24h < 0 ? "var(--loss)" : "var(--gain)"} strokeWidth={1.25} /></svg>
                <div role="cell" className="text-right" style={{ color: m.change24h < 0 ? "var(--loss)" : "var(--gain)" }}>{signed(m.change24h)}</div>
                <div role="cell" className="text-muted-foreground text-right">{(m.volume / 1e6).toFixed(1)}M</div>
              </div>
            ))}
            <div style={{ height: win.padBottom }} aria-hidden="true" />
          </div>
        </div>
        <p className="text-muted-foreground text-xs" aria-live="polite">{shown.length} of {rows.length} markets. Mock data.</p>
      </div>
    </section>
  );
}
