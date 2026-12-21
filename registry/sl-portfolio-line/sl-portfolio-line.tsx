"use client";

import * as React from "react";
import { Area, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import {
  lttb,
  nearestIndex,
  rangeStart,
  rebase,
  sliceFrom,
  type Point,
  type RangeKey,
} from "./series";

export interface BandPoint extends Point {
  readonly lo: number;
  readonly hi: number;
}

export interface ChartEvent {
  readonly t: number;
  readonly label: string;
}

export interface SlPortfolioLineProps {
  /** Full-resolution series, sorted by time. Scrubbing reads this, never the decimated copy. */
  readonly series: readonly Point[];
  readonly benchmark?: readonly Point[];
  readonly benchmarkLabel?: string;
  readonly band?: readonly BandPoint[];
  readonly events?: readonly ChartEvent[];
  readonly range?: RangeKey;
  readonly onRangeChange?: (range: RangeKey) => void;
  readonly format?: (value: number) => string;
  readonly className?: string;
}

const RANGES: readonly RangeKey[] = ["1D", "1W", "1M", "3M", "YTD", "1Y", "ALL"];
const HEIGHT = 280;
const MARGIN = { top: 12, right: 12, bottom: 4, left: 12 } as const;
const MAX_POINTS = 900;

const defaultFormat = (v: number): string =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = React.useState(640);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

export function SlPortfolioLine({
  series,
  benchmark,
  benchmarkLabel = "Benchmark",
  band,
  events = [],
  range: controlled,
  onRangeChange,
  format = defaultFormat,
  className,
}: SlPortfolioLineProps): React.ReactElement {
  const [inner, setInner] = React.useState<RangeKey>("1M");
  const range = controlled ?? inner;
  const wrap = React.useRef<HTMLDivElement>(null);
  const cross = React.useRef<HTMLDivElement>(null);
  const valueEl = React.useRef<HTMLSpanElement>(null);
  const dateEl = React.useRef<HTMLSpanElement>(null);
  const sliderEl = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef(0);
  const width = useWidth(wrap);

  const visible = React.useMemo(() => {
    const last = series[series.length - 1];
    const first = series[0];
    if (!last || !first) return [] as readonly Point[];
    return sliceFrom(series, rangeStart(range, last.t, first.t));
  }, [series, range]);

  const rows = React.useMemo(() => {
    const first = visible[0];
    const last = visible[visible.length - 1];
    if (!first || !last) return [];
    const target = Math.min(MAX_POINTS, Math.max(3, width * 2));
    const bench =
      benchmark && benchmark.length > 1
        ? rebase(sliceFrom(benchmark, first.t)).map((p) => ({ t: p.t, v: (p.v / 100) * first.v }))
        : [];
    const bandByT = new Map((band ?? []).map((b) => [b.t, b]));
    return lttb(visible, target).map((p) => {
      const b = bandByT.get(p.t);
      const bm = bench.length ? bench[nearestIndex(bench, p.t)] : undefined;
      return { t: p.t, v: p.v, bench: bm?.v, band: b ? [b.lo, b.hi] : undefined };
    });
  }, [visible, benchmark, band, width]);

  const first = visible[0];
  const last = visible[visible.length - 1];
  const direction = first && last && last.v < first.v ? "loss" : "gain";
  const config = {
    v: { label: "Portfolio", color: `var(--${direction})` },
    bench: { label: benchmarkLabel, color: "var(--muted-foreground)" },
    band: { label: "Range", color: "var(--signal)" },
  } satisfies ChartConfig;

  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);
  const xOf = React.useCallback(
    (t: number): number => {
      if (!first || !last || last.t === first.t) return MARGIN.left;
      return MARGIN.left + ((t - first.t) / (last.t - first.t)) * plotWidth;
    },
    [first, last, plotWidth],
  );

  // Scrub path: pointer -> time -> binary search on the FULL series -> two DOM writes.
  // No React state, so a pointer move never re-renders the chart.
  const paint = React.useCallback(
    (index: number): void => {
      const p = visible[index];
      if (!p || !cross.current) return;
      cross.current.style.transform = `translateX(${xOf(p.t)}px)`;
      cross.current.style.opacity = "1";
      if (valueEl.current) valueEl.current.textContent = format(p.v);
      if (dateEl.current) dateEl.current.textContent = dateFormat.format(p.t);
      const slider = sliderEl.current;
      if (slider) {
        slider.setAttribute("aria-valuenow", String(index));
        slider.setAttribute("aria-valuetext", `${dateFormat.format(p.t)}: ${format(p.v)}`);
      }
    },
    [visible, xOf, format],
  );

  const onMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (!first || !last) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left - MARGIN.left) / plotWidth));
    const t = first.t + ratio * (last.t - first.t);
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => paint(nearestIndex(visible, t)));
  };

  const onKey = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const now = Number(sliderEl.current?.getAttribute("aria-valuenow") ?? visible.length - 1);
    const step = event.shiftKey ? 10 : 1;
    const moves: Record<string, number> = {
      ArrowLeft: now - step,
      ArrowRight: now + step,
      Home: 0,
      End: visible.length - 1,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    paint(Math.min(visible.length - 1, Math.max(0, next)));
  };

  const rest = (): void => {
    if (last) paint(visible.length - 1);
    if (cross.current) cross.current.style.opacity = "0";
  };

  React.useEffect(() => {
    if (last) paint(visible.length - 1);
    if (cross.current) cross.current.style.opacity = "0";
  }, [visible, last, paint]);

  const setRange = (next: RangeKey): void => {
    setInner(next);
    onRangeChange?.(next);
  };

  return (
    <div className={className}>
      <div className="flex items-end justify-between gap-4 pb-3">
        <div>
          <span ref={dateEl} className="text-muted-foreground block text-sm" />
          <span ref={valueEl} className="sl-numeral block text-5xl leading-none" />
        </div>
        <div role="radiogroup" aria-label="Time range" className="flex gap-1">
          {RANGES.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={range === key}
              onClick={() => setRange(key)}
              className="sl-ticker text-muted-foreground aria-checked:bg-secondary aria-checked:text-foreground rounded-full px-2.5 py-1 text-xs transition-colors duration-(--sl-dur-fast)"
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div ref={wrap} className="relative" style={{ height: HEIGHT }}>
        <ChartContainer config={config} className="h-full w-full">
          <ComposedChart data={rows} margin={MARGIN}>
            <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} hide />
            <YAxis domain={["auto", "auto"]} hide />
            {band ? <Area dataKey="band" stroke="none" fill="var(--color-band)" fillOpacity={0.14} isAnimationActive={false} /> : null}
            {benchmark ? <Line dataKey="bench" stroke="var(--color-bench)" strokeDasharray="4 4" strokeWidth={1.25} dot={false} isAnimationActive={false} /> : null}
            <Line dataKey="v" stroke="var(--color-v)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ChartContainer>

        {events
          .filter((e) => first && last && e.t >= first.t && e.t <= last.t)
          .map((e) => (
            <span
              key={`${e.t}-${e.label}`}
              title={e.label}
              className="bg-lumen absolute top-1 size-2 -translate-x-1/2 rounded-full"
              style={{ left: xOf(e.t) }}
            />
          ))}

        <div
          ref={cross}
          aria-hidden="true"
          className="bg-foreground/60 pointer-events-none absolute inset-y-0 left-0 w-px opacity-0"
        />

        <div
          ref={sliderEl}
          role="slider"
          tabIndex={0}
          aria-label="Scrub portfolio value over time"
          aria-valuemin={0}
          aria-valuemax={Math.max(0, visible.length - 1)}
          aria-valuenow={Math.max(0, visible.length - 1)}
          className="focus-visible:ring-ring absolute inset-0 cursor-crosshair touch-none rounded-lg outline-none focus-visible:ring-2"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={rest}
          onBlur={rest}
          onKeyDown={onKey}
        />
      </div>
    </div>
  );
}
