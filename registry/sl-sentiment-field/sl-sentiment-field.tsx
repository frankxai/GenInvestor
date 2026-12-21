"use client";

import * as React from "react";
import { SOURCES, type Evidence, type SentimentSeries, type SentimentSource } from "./contract";
import { consensus, detectDivergence, type PricePoint } from "./divergence";
import { nearestSample, ribbonPath, type Lane } from "./ribbon";

export interface SlSentimentFieldProps {
  readonly series: readonly SentimentSeries[];
  /** Price per asset, used only to flag price/sentiment divergence. */
  readonly prices?: Readonly<Record<string, readonly PricePoint[]>>;
  readonly className?: string;
}

const LANE: Lane = { height: 42, amplitude: 16, maxThickness: 16 };
const GAP = 2;
const W = 640;
/** Left gutter reserved for lane labels, so a label never sits on a ribbon. */
const GUTTER = 58;
const LABEL: Record<SentimentSource, string> = { news: "News", social: "Social", onchain: "On-chain", agent: "Agent" };
const FILL: Record<SentimentSource, string> = {
  news: "var(--signal)",
  social: "var(--signal)",
  onchain: "var(--signal)",
  agent: "var(--agent)",
};

const pct = (n: number): string => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n * 100).toFixed(1)}%`;
const signed = (n: number): string => `${n >= 0 ? "+" : "\u2212"}${Math.abs(n).toFixed(2)}`;

function Row({ series, price }: { series: SentimentSeries; price?: readonly PricePoint[] }): React.ReactElement {
  const [hover, setHover] = React.useState<{ source: SentimentSource; index: number } | null>(null);
  const merged = React.useMemo(() => consensus(series), [series]);
  const divergence = React.useMemo(() => (price ? detectDivergence(price, merged) : null), [price, merged]);
  const times = SOURCES.flatMap((s) => series.bySource[s].map((x) => x.t));
  const t0 = Math.min(...times);
  const t1 = Math.max(...times);
  const x = (t: number): number => (t1 === t0 ? GUTTER : GUTTER + ((t - t0) / (t1 - t0)) * (W - GUTTER));
  const latest = merged[merged.length - 1];
  const height = SOURCES.length * (LANE.height + GAP);

  const onMove = (source: SentimentSource) => (event: React.PointerEvent<SVGRectElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    const t = t0 + ((event.clientX - box.left) / box.width) * (t1 - t0);
    setHover({ source, index: nearestSample(series.bySource[source], t) });
  };

  const active = hover ? series.bySource[hover.source][hover.index] : undefined;
  const evidence: readonly Evidence[] = active?.evidence ?? [];

  return (
    <section className="sl-glass-strong rounded-xl p-4" aria-label={`${series.asset} sentiment`}>
      <header className="flex items-baseline justify-between gap-3 pb-3">
        <span className="sl-ticker text-sm font-medium">{series.asset}</span>
        <span className="sl-numeral text-3xl leading-none" style={{ color: latest && latest.score < 0 ? "var(--loss)" : "var(--gain)" }}>
          {latest ? signed(latest.score) : "n/a"}
        </span>
      </header>

      {divergence ? (
        <p role="status" className="text-risk mb-3 text-sm">
          <span className="sl-ticker font-medium">{divergence.kind === "bearish" ? "Bearish" : "Bullish"} divergence.</span>{" "}
          Price {pct(divergence.priceChange)}, sentiment {signed(divergence.sentimentShift)} over the window.
        </p>
      ) : null}

      <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={`${series.asset} sentiment by source over time`}>
        {SOURCES.map((source, i) => {
          const top = i * (LANE.height + GAP);
          const samples = series.bySource[source];
          return (
            <g key={source}>
              <line x1={0} x2={W} y1={top + LANE.height / 2} y2={top + LANE.height / 2} stroke="var(--border)" strokeDasharray="2 4" />
              <path d={ribbonPath(samples, x, top, LANE)} fill={FILL[source]} fillOpacity={0.5} stroke={FILL[source]} strokeWidth={1} />
              <rect x={0} y={top} width={W} height={LANE.height} fill="transparent" onPointerMove={onMove(source)} onPointerLeave={() => setHover(null)} />
            </g>
          );
        })}
      </svg>
        {SOURCES.map((source, i) => (
          <span
            key={source}
            aria-hidden="true"
            className="sl-ticker text-muted-foreground pointer-events-none absolute left-0 text-[10px] leading-none"
            style={{ top: `${((i * (LANE.height + GAP) + LANE.height / 2) / height) * 100}%`, transform: "translateY(-50%)" }}
          >
            {LABEL[source]}
          </span>
        ))}
      </div>

      <div aria-live="polite" className="mt-3 min-h-10 text-sm">
        {hover && active ? (
          <>
            <p className="sl-ticker">
              {LABEL[hover.source]} {signed(active.score)}, attention {Math.round(active.volume * 100)}%
            </p>
            {evidence.map((e) => (
              <p key={e.id} className="text-muted-foreground">
                {e.title}
              </p>
            ))}
          </>
        ) : (
          <p className="text-muted-foreground">Hover a lane for the evidence behind a reading.</p>
        )}
      </div>
    </section>
  );
}

export function SlSentimentField({ series, prices, className }: SlSentimentFieldProps): React.ReactElement {
  return (
    <div className={className}>
      <div className="grid gap-3 md:grid-cols-2">
        {series.map((s) => (
          <Row key={s.asset} series={s} price={prices?.[s.asset]} />
        ))}
      </div>
    </div>
  );
}
