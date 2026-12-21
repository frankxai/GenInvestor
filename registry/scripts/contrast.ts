// WCAG contrast for opaque oklch values. Kept apart from the CLI so a test can
// prove the gate rejects a known-bad pair, not only that the real tokens pass.
const OKLCH = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/;

export type Linear = readonly [number, number, number];

export function toLinear(value: string): Linear | null {
  const m = OKLCH.exec(value);
  if (!m) return null;
  const L = Number(m[1]);
  const C = Number(m[2]);
  const h = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (x: number): number => Math.min(1, Math.max(0, x));
  return [
    clamp(4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s),
  ];
}

function luminance(rgb: Linear): number {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

/** Contrast ratio, or null when either value is not an opaque oklch colour. */
export function contrast(fg: string, bg: string): number | null {
  const f = toLinear(fg);
  const b = toLinear(bg);
  if (!f || !b) return null;
  const [hi, lo] = [luminance(f), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const OKLCH_ALPHA = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+) \/ ([\d.]+)%\)$/;

const encode = (x: number): number =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
const decode = (x: number): number =>
  x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;

/**
 * Colour of a translucent glass token over an opaque backdrop. Browsers blend in
 * gamma-encoded sRGB, so this does too. Blur averages what sits behind the glass,
 * which makes a uniform backdrop the right worst case.
 */
export function overBackdrop(glass: string, backdrop: string): string | null {
  const m = OKLCH_ALPHA.exec(glass);
  const back = toLinear(backdrop);
  if (!m || !back) return null;
  const front = toLinear(`oklch(${m[1]} ${m[2]} ${m[3]})`);
  if (!front) return null;
  const a = Number(m[4]) / 100;
  const mixed = front.map((c, i) => decode(a * encode(c) + (1 - a) * encode(back[i] ?? 0)));
  return `linear:${mixed.join(",")}`;
}

/** Contrast of an opaque oklch foreground on a composited `linear:` colour. */
export function contrastOnComposite(fg: string, composite: string): number | null {
  const f = toLinear(fg);
  const parts = composite.replace("linear:", "").split(",").map(Number);
  if (!f || parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const b: Linear = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  const [hi, lo] = [luminance(f), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
