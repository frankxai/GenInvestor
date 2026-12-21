"use client";

import { useMemo } from "react";
import { cone, corrFill, corrMatrix, logReturns, maxDrawdown, pct, rollingVol, stdev } from "./model";
import type { RiskInput } from "./model";

export interface SlRiskOpticsProps {
  input: RiskInput;
  /** Steps of history shown before the cone, and steps projected. */
  history?: number;
  horizon?: number;
  className?: string;
}

const W = 320;
const H = 120;

const yOf = (v: number, lo: number, hi: number): number => H - ((v - lo) / (hi - lo || 1)) * H;

export function SlRiskOptics({ input, history = 90, horizon = 30, className }: SlRiskOpticsProps) {
  const model = useMemo(() => {
    const tail = input.equity.slice(-history);
    const rets = logReturns(input.equity);
    const sigma = stdev(rets.slice(-history));
    const mu = rets.slice(-history).reduce((s, r) => s + r, 0) / Math.max(1, Math.min(history, rets.length));
    const last = input.equity[input.equity.length - 1]?.v ?? 0;
    return { tail, sigma, cone: cone(last, mu, sigma, horizon), vol: rollingVol(rets, 20), corr: corrMatrix(input.assets), dd: maxDrawdown(tail) };
  }, [input, history, horizon]);

  const all = [...model.tail.map((p) => p.v), ...model.cone.low, ...model.cone.high];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const n = model.tail.length + horizon;
  const step = 1 / Math.max(1, n - 1);
  const x = (i: number): number => i * step * W;
  const from = model.tail.length - 1;
  const upper = model.cone.high.map((v, i) => `${i === 0 ? "M" : "L"}${x(from + i).toFixed(1)} ${yOf(v, lo, hi).toFixed(1)}`);
  const lower = model.cone.low.map((v, i) => `L${x(from + i).toFixed(1)} ${yOf(v, lo, hi).toFixed(1)}`).reverse();
  const band = `${upper.join("")}${lower.join("")}Z`;
  const volMax = Math.max(0, ...model.vol);
  const exposure = Object.entries(input.exposure).sort((a, b) => b[1] - a[1]);
  const lastVol = model.vol[model.vol.length - 1] ?? 0;

  return (
    <section className={className} aria-label="Risk">
      <div className="sl-glass-strong flex flex-col gap-5 rounded-xl p-4">
        <header className="flex items-baseline justify-between gap-3">
          <h2 className="sl-ticker text-sm font-medium">Risk</h2>
          <span className="sl-ticker text-xs" data-testid="max-drawdown">Max drawdown {pct(model.dd)} over {model.tail.length} steps</span>
        </header>

        <figure>
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Value history with a 90 percent range over the next steps">
            <path d={band} fill="var(--risk)" fillOpacity={0.15} />
            <path d={model.tail.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${yOf(p.v, lo, hi).toFixed(1)}`).join("")} fill="none" stroke="var(--foreground)" strokeWidth={1.5} />
          </svg>
          <figcaption className="text-muted-foreground text-xs">Range from the last {history} steps of volatility. A model of the past, not a forecast.</figcaption>
        </figure>

        <div>
          <p className="sl-ticker mb-1 text-xs">Rolling volatility, now {pct(lastVol, 2)} per step</p>
          <svg viewBox={`0 0 ${W} 48`} className="w-full" role="img" aria-label="Rolling volatility">
            <path d={model.vol.map((v, i) => `${i === 0 ? "M" : "L"}${((i / Math.max(1, model.vol.length - 1)) * W).toFixed(1)} ${(48 - (v / (volMax || 1)) * 44).toFixed(1)}`).join("")} fill="none" stroke="var(--signal)" strokeWidth={1.5} />
          </svg>
        </div>

        <div>
          <p className="sl-ticker mb-1 text-xs">Correlation</p>
          <table className="sl-ticker w-full text-center text-xs" aria-label="Correlation matrix">
            <thead>
              <tr><td />{model.corr.symbols.map((s) => <th key={s} scope="col" className="font-medium">{s}</th>)}</tr>
            </thead>
            <tbody>
              {model.corr.matrix.map((row, i) => (
                <tr key={model.corr.symbols[i]}>
                  <th scope="row" className="text-left font-medium">{model.corr.symbols[i]}</th>
                  {row.map((r, j) => {
                    const fill = corrFill(r);
                    return (
                      <td key={j} className="p-1">
                        <span className="block rounded px-1 py-1" style={{ background: `color-mix(in oklab, ${fill.token} ${Math.round(fill.opacity * 100)}%, transparent)` }}>{r.toFixed(2)}</span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="flex flex-col gap-1" aria-label="Exposure by theme">
          {exposure.map(([theme, w]) => (
            <li key={theme} className="sl-ticker grid grid-cols-[5rem_1fr_3.5rem] items-center gap-2 text-xs">
              <span>{theme}</span>
              <span aria-hidden="true" className="bg-muted h-1.5 overflow-hidden rounded-full"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, w * 100)}%`, background: "var(--signal)" }} /></span>
              <span className="text-right">{pct(w)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
