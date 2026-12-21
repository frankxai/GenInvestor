"use client";

import { Area, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";

export default function RechartsPlot({ rows, domain, benchmarkLabel, direction, benchmark, band, margin: MARGIN }: {
  rows: { t: number; v: number; bench?: number; band?: number[] }[];
  domain: [number, number];
  benchmarkLabel: string;
  direction: string;
  benchmark: boolean;
  band: boolean;
  margin: { top: number; right: number; bottom: number; left: number };
}) {
  const config = {
    v: { label: "Portfolio", color: `var(--${direction})` },
    bench: { label: benchmarkLabel, color: "var(--muted-foreground)" },
    band: { label: "Range", color: "var(--signal)" },
  } satisfies ChartConfig;

  return (
    <ChartContainer config={config} className="h-full w-full">
      <ComposedChart data={rows} margin={MARGIN}>
        <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} hide />
        <YAxis domain={domain} hide />
        {band ? <Area dataKey="band" stroke="none" fill="var(--color-band)" fillOpacity={0.14} isAnimationActive={false} /> : null}
        {benchmark ? <Line dataKey="bench" stroke="var(--color-bench)" strokeDasharray="4 4" strokeWidth={1.25} dot={false} isAnimationActive={false} /> : null}
        <Line dataKey="v" stroke="var(--color-v)" strokeWidth={2} dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ChartContainer>
  );
}
