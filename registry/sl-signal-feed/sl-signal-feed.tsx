"use client";

import { useState } from "react";
import { KINDS, ago, filterSignals } from "./model";
import type { Severity, Signal, SignalKind } from "./model";

export interface SlSignalFeedProps {
  signals: readonly Signal[];
  /** Explicit clock so relative times are stable in tests and screenshots. */
  now: number;
  className?: string;
}

const LABEL: Record<SignalKind, string> = { divergence: "Divergence", bot: "Bots", agent: "Agent", news: "News" };
const MARK: Record<Severity, { text: string; color: string }> = {
  info: { text: "Info", color: "var(--muted-foreground)" },
  watch: { text: "Watch", color: "var(--risk)" },
  act: { text: "Act", color: "var(--loss)" },
};

export function SlSignalFeed({ signals, now, className }: SlSignalFeedProps) {
  const [kinds, setKinds] = useState<ReadonlySet<SignalKind>>(new Set(KINDS));
  const [min, setMin] = useState<Severity>("info");
  const shown = filterSignals(signals, kinds, min);

  const toggle = (k: SignalKind): void =>
    setKinds((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  return (
    <section className={className} aria-label="Signals">
      <div className="sl-glass-strong flex flex-col gap-3 rounded-xl p-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="sl-ticker text-sm font-medium">Signals</h2>
          <div className="sl-ticker flex flex-wrap gap-1 text-xs" role="group" aria-label="Filter by kind">
            {KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kinds.has(k)} onClick={() => toggle(k)} className="min-h-9 rounded-full border px-3 aria-pressed:bg-muted">{LABEL[k]}</button>
            ))}
            <label className="sr-only" htmlFor="sl-sig-min">Minimum severity</label>
            <select id="sl-sig-min" value={min} onChange={(e) => setMin(e.target.value as Severity)} className="bg-background min-h-9 rounded-full border px-2">
              <option value="info">All</option><option value="watch">Watch and up</option><option value="act">Act only</option>
            </select>
          </div>
        </header>
        <ol className="flex flex-col gap-3" aria-live="polite">
          {shown.length === 0 ? <li className="text-muted-foreground text-sm">Nothing matches these filters.</li> : null}
          {shown.map((s) => (
            <li key={s.id} className="grid grid-cols-[3.5rem_1fr] gap-x-3" data-severity={s.severity}>
              <span className="sl-ticker text-xs font-medium" style={{ color: MARK[s.severity].color }}>{MARK[s.severity].text}</span>
              <div>
                <p className="text-sm">{s.asset ? <span className="sl-ticker font-medium">{s.asset} </span> : null}{s.text}</p>
                <p className="sl-ticker text-muted-foreground text-xs">{s.source} · {ago(s.t, now)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
