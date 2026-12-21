"use client";

import { useState } from "react";
import type { PortfolioSnapshot } from "@/lib/starlight/portfolio/context";
import { arcPath, arcs, holdingPath, percent, treemap } from "./model";
import type { Slice } from "./model";

export interface SlAllocationOrbitProps {
  snapshot: PortfolioSnapshot;
  className?: string;
}

const SIZE = 320;
const C = SIZE / 2;
const RING = [{ r0: 58, r1: 92 }, { r0: 98, r1: 132 }, { r0: 138, r1: 152 }];
const TONES = ["var(--signal)", "var(--agent)", "var(--gain)", "var(--risk)", "var(--lumen)"];

export function SlAllocationOrbit({ snapshot, className }: SlAllocationOrbitProps) {
  const [view, setView] = useState<"orbit" | "treemap">("orbit");
  const [focus, setFocus] = useState<string | null>(null);

  const themes: Slice[] = Object.entries(snapshot.allocationByTheme).map(([k, w]) => ({ key: k, label: k, weight: w }));
  if (snapshot.cash > 0) themes.push({ key: "cash", label: "cash", weight: snapshot.cash / snapshot.totalValue });
  const holdings: Slice[] = snapshot.positions.map((p) => ({ key: p.symbol, label: p.symbol, weight: p.weight }));
  const toneOf = (theme: string): string => TONES[Math.max(0, themes.findIndex((t) => t.key === theme)) % TONES.length] as string;
  const themeOf = (symbol: string): string => snapshot.positions.find((p) => p.symbol === symbol)?.theme ?? "cash";

  const themeArcs = arcs(themes);
  const slices = [...holdings, ...themes.filter((theme) => theme.key === "cash")].filter((h) => h.weight > 0);
  const holdingArcs = arcs(slices);
  const rects = new Map(treemap(slices, SIZE, SIZE).map((r) => [r.key, r]));
  const tiles = view === "treemap";
  const transition = "var(--sl-dur-slow) var(--ease-sl-out)";

  const readout = focus ? [...themes, ...holdings].find((s) => s.key === focus) : undefined;

  return (
    <section className={className} aria-label="Allocation">
      <div className="sl-glass-strong flex flex-col gap-3 rounded-xl p-4">
        <header className="flex items-center justify-between gap-3">
          <h2 className="sl-ticker text-sm font-medium">Allocation</h2>
          <div role="radiogroup" aria-label="Allocation view" className="sl-ticker flex gap-1 text-xs">
            {(["orbit", "treemap"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => { setFocus(null); setView(v); }} className="min-h-9 rounded-full border px-3 aria-checked:bg-muted">
                {v === "orbit" ? "Rings" : "Tiles"}
              </button>
            ))}
          </div>
        </header>

        <svg viewBox="0 0 320 320" className="w-full" role="img" aria-label="Portfolio allocation by theme and holding">
          <g opacity={tiles ? 0 : 1} pointerEvents={tiles ? "none" : "auto"} style={{ transition: "opacity " + transition }}>
              {themeArcs.map((a) => (
                <path key={a.key} d={arcPath(C, C, RING[0]!.r0, RING[0]!.r1, a.a0, a.a1)} fill={toneOf(a.key)} fillOpacity={focus && focus !== a.key ? 0.25 : 0.85} onPointerEnter={() => setFocus(a.key)} onPointerLeave={() => setFocus(null)} />
              ))}
            <circle cx={C} cy={C} r={RING[2]!.r0} fill="none" stroke="var(--border)" strokeDasharray="2 5" />
          </g>
          {holdingArcs.map((a) => {
            const r = rects.get(a.key)!;
            return (
              <g key={a.key} onPointerEnter={() => setFocus(a.key)} onPointerLeave={() => setFocus(null)}>
                <path d={holdingPath(a, r, tiles)} style={{ transition: "d " + transition }}
                  stroke="var(--background)" strokeWidth={1} fill={toneOf(themeOf(a.key))}
                  fillOpacity={focus && focus !== a.key ? 0.25 : 0.55} />
                {tiles && r.w > 16 + r.label.length * 7 && r.h > 24 ? (
                  <text x={r.x + 8} y={r.y + 18} className="sl-ticker" fontSize={11} fill="var(--foreground)" pointerEvents="none">{r.label}</text>
                ) : null}
              </g>
            );
          })}
        </svg>

        <p aria-live="polite" className="sl-ticker min-h-5 text-xs">
          {readout ? `${readout.label} ${percent(readout.weight)}` : "Hover a ring or tile."}
        </p>

        <table className="sl-ticker w-full text-xs">
          <caption className="sr-only">Allocation by holding</caption>
          <tbody>
            {slices.map((h) => (
              <tr key={h.key}>
                <th scope="row" className="py-0.5 text-left font-medium">{h.label}</th>
                <td className="text-muted-foreground">{themeOf(h.key)}</td>
                <td className="text-right">{percent(h.weight)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
