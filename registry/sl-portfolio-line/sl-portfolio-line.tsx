"use client";

import * as React from "react";
import {
  lttb,
  nearestIndex,
  rangeStart,
  sliceFrom,
  type Point,
  type RangeKey,
} from "./series";

const RechartsPlot = React.lazy(() => import("./recharts-plot"));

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
  readonly renderer?: "svg" | "recharts";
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
  renderer = "recharts",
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

  const bandByT = React.useMemo(() => new Map((band ?? []).map((b) => [b.t, b])), [band]);
  const rows = React.useMemo(() => {
    const first = visible[0];
    const last = visible[visible.length - 1];
    if (!first || !last) return [];
    const target = Math.min(MAX_POINTS, Math.max(3, width * 2));
    // Scale only sampled benchmark points. The cursor still uses the full series.
    const bench = benchmark && benchmark.length > 1 ? sliceFrom(benchmark, first.t) : [];
    const base = bench[0]?.v;
    return lttb(visible, target).map((p) => {
      const b = bandByT.get(p.t);
      const bm = bench.length ? bench[nearestIndex(bench, p.t)] : undefined;
      return { t: p.t, v: p.v, bench: bm && base ? (bm.v / base) * first.v : undefined, band: b ? [b.lo, b.hi] : undefined };
    });
  }, [visible, benchmark, bandByT, width]);

  // Explicit domain: Recharts "auto" rounds out to nice ticks and leaves dead space under the line.
  const domain = React.useMemo((): [number, number] => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of rows) {
      const values = [r.v, r.bench, r.band?.[0], r.band?.[1]];
      for (const v of values) {
        if (v === undefined) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (!Number.isFinite(lo)) return [0, 1];
    const pad = (hi - lo) * 0.06 || 1;
    return [lo - pad, hi + pad];
  }, [rows]);

  const first = visible[0];
  const last = visible[visible.length - 1];
  const direction = first && last && last.v < first.v ? "loss" : "gain";
  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);
  const xOf = React.useCallback(
    (t: number): number => {
      if (!first || !last || last.t === first.t) return MARGIN.left;
      return MARGIN.left + ((t - first.t) / (last.t - first.t)) * plotWidth;
    },
    [first, last, plotWidth],
  );

  // The compact renderer shares the sampled data, scale and full-resolution cursor.
  const paths = React.useMemo(() => {
    if (renderer !== "svg") return { value: "", bench: "", band: "" };
    const scale = (HEIGHT - MARGIN.top - MARGIN.bottom) / (domain[1] - domain[0]);
    const point = (t: number, v: number) =>
      xOf(t).toFixed(2) + "," + (MARGIN.top + (domain[1] - v) * scale).toFixed(2);
    const top: string[] = [];
    const bottom: string[] = [];
    const bench: string[] = [];
    const value: string[] = [];
    for (const row of rows) {
      value.push(point(row.t, row.v));
      if (row.bench !== undefined) bench.push(point(row.t, row.bench));
      if (row.band?.[0] !== undefined && row.band[1] !== undefined) {
        top.push(point(row.t, row.band[1]));
        bottom.push(point(row.t, row.band[0]));
      }
    }
    return { value: value.join(" "), bench: bench.join(" "), band: top.concat(bottom.reverse()).join(" ") };
  }, [renderer, rows, xOf, domain]);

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
      <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span ref={dateEl} className="text-muted-foreground block min-h-5 text-sm" />
          <span ref={valueEl} data-testid="line-readout" className="sl-numeral block min-h-12 text-5xl leading-none" />
        </div>
        <div role="radiogroup" aria-label="Time range" className="-mx-1 flex gap-1 overflow-x-auto px-1">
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
        {renderer === "svg" ? (
          <svg aria-hidden="true" viewBox={`0 0 ${width} ${HEIGHT}`} preserveAspectRatio="none" className="size-full">
            {band && paths.band && <polygon points={paths.band} fill="var(--signal)" fillOpacity={0.14} />}
            {benchmark && <polyline points={paths.bench} fill="none" stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeWidth={1.25} />}
            <polyline points={paths.value} fill="none" stroke={`var(--${direction})`} strokeWidth={2} strokeLinejoin="round" />
          </svg>
        ) : (
          <React.Suspense fallback={null}>
            <RechartsPlot rows={rows} domain={domain} benchmarkLabel={benchmarkLabel} direction={direction}
              benchmark={!!benchmark} band={!!band} margin={MARGIN} />
          </React.Suspense>
        )}

        {events
          .filter((e) => first && last && e.t >= first.t && e.t <= last.t)
          .map((e) => (
            <span key={`${e.t}-${e.label}`} aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-2 -translate-x-1/2" style={{ left: xOf(e.t) }}>
              <span className="bg-lumen absolute top-1 left-0 size-2 rounded-full" />
              <span className="absolute top-4 bottom-0 left-1/2 border-l border-dashed" style={{ borderColor: "var(--border)" }} />
            </span>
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

      <ul className="sl-ticker text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-0.5 w-4" style={{ background: `var(--${direction})` }} />
          Portfolio
        </li>
        {benchmark ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block w-4 border-t border-dashed" style={{ borderColor: "var(--muted-foreground)" }} />
            {benchmarkLabel}
          </li>
        ) : null}
        {band ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2 w-4 rounded-sm" style={{ background: "var(--signal)", opacity: 0.3 }} />
            Range
          </li>
        ) : null}
        {events.length ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-lumen inline-block size-2 rounded-full" />
            Event
          </li>
        ) : null}
      </ul>
    </div>
  );
}
