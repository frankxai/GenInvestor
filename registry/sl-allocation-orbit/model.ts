export type Slice = { key: string; label: string; weight: number };
export type Arc = Slice & { a0: number; a1: number };
export type Rect = Slice & { x: number; y: number; w: number; h: number };

const TAU = Math.PI * 2;

/** Angles start at 12 o'clock and run clockwise. Weights are normalised, so rounding in the input cannot leave a gap. */
export function arcs(slices: readonly Slice[], gap = 0.012): Arc[] {
  const total = slices.reduce((s, x) => s + Math.max(0, x.weight), 0);
  if (total === 0) return [];
  let cursor = 0;
  return slices.map((s) => {
    const span = (Math.max(0, s.weight) / total) * TAU;
    const half = Math.min(gap / 2, span / 4);
    const arc = { ...s, a0: cursor + half, a1: cursor + span - half };
    cursor += span;
    return arc;
  });
}

const pt = (cx: number, cy: number, r: number, a: number): [number, number] => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
const f = (n: number): string => n.toFixed(2);

export function arcPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pt(cx, cy, r1, a0);
  const [x1, y1] = pt(cx, cy, r1, a1);
  const [x2, y2] = pt(cx, cy, r0, a1);
  const [x3, y3] = pt(cx, cy, r0, a0);
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)}Z`;
}

/** Slice-and-dice that alternates direction by depth of the cut. Area is proportional to weight and the rects tile the box exactly. */
export function treemap(slices: readonly Slice[], w: number, h: number): Rect[] {
  const sorted = [...slices].filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight);
  const out: Rect[] = [];
  const place = (items: Slice[], x: number, y: number, bw: number, bh: number): void => {
    if (items.length === 0) return;
    if (items.length === 1) {
      const only = items[0] as Slice;
      out.push({ ...only, x, y, w: bw, h: bh });
      return;
    }
    const total = items.reduce((s, i) => s + i.weight, 0);
    let acc = 0;
    let split = 0;
    for (let i = 0; i < items.length - 1; i++) {
      const next = acc + (items[i] as Slice).weight;
      if (Math.abs(total / 2 - next) > Math.abs(total / 2 - acc) && i > 0) break;
      acc = next;
      split = i + 1;
    }
    if (split === 0) {
      acc = (items[0] as Slice).weight;
      split = 1;
    }
    const share = acc / total;
    if (bw >= bh) {
      place(items.slice(0, split), x, y, bw * share, bh);
      place(items.slice(split), x + bw * share, y, bw * (1 - share), bh);
    } else {
      place(items.slice(0, split), x, y, bw, bh * share);
      place(items.slice(split), x, y + bh * share, bw, bh * (1 - share));
    }
  };
  place(sorted, 0, 0, w, h);
  return out;
}

export const percent = (weight: number): string => `${(weight * 100).toFixed(1)}%`;

// Both endpoints use identical SVG commands. Rotate the correspondence so the
// outer arc lands on the nearest outward tile edge instead of twisting through it.
export function holdingPath(arc: Arc, tile: Rect, tiles: boolean): string {
  const steps = 48;
  const mid = (arc.a0 + arc.a1) / 2;
  const side = Math.round(mid / (Math.PI / 2)) % 4;
  const points: string[] = [];
  for (const outer of [true, false]) {
    for (let i = 0; i <= steps; i++) {
      const t = outer ? i / steps : 1 - i / steps;
      let [x, y] = pt(160, 160, outer ? 132 : 98, arc.a0 + (arc.a1 - arc.a0) * t);
      if (tiles) {
        let u = t;
        let v = outer ? 0 : 1;
        for (let j = 0; j < side; j++) [u, v] = [1 - v, u];
        x = tile.x + tile.w * u;
        y = tile.y + tile.h * v;
      }
      points.push(f(x) + " " + f(y));
    }
  }
  return "M" + points.join("L") + "Z";
}
