// Runs inside the proof app after `next start`. Screenshots light and dark at both
// viewports, checks scrub, keyboard and sentiment behaviour, and times the scrub with
// and without backdrop-filter. CI runners share CPUs and render without a GPU, so every
// number here is labelled "ci" and is not a laptop number.
import { chromium, type Browser, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.PROOF_URL ?? "http://127.0.0.1:3000/proof";
const out = process.env.PROOF_OUT ?? "proof-out";
mkdirSync(out, { recursive: true });

const percentile = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};

interface Sweep {
  frames: number;
  p50_ms: number;
  p95_ms: number;
  max_ms: number;
  over_20ms: number;
  mid: string | null;
  resting: string | null;
}

// Times only the sweep. No screenshots or waits inside it: they inflate frame times.
async function sweep(page: Page): Promise<Sweep> {
  const slider = page.locator('[role="slider"]');
  const readout = page.locator(".sl-numeral").first();
  const box = await slider.boundingBox();
  if (!box) throw new Error("slider has no box");
  const resting = await readout.textContent();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 12, y);
  await page.evaluate(() => {
    const w = window as unknown as { __d: number[]; __raf: number };
    w.__d = [];
    let last = performance.now();
    const tick = (t: number): void => {
      w.__d.push(t - last);
      last = t;
      w.__raf = requestAnimationFrame(tick);
    };
    w.__raf = requestAnimationFrame(tick);
  });
  // The sweep ends on the latest point, which equals the resting value, so the
  // dead-scrubber check samples mid-sweep.
  let mid: string | null = resting;
  for (let i = 0; i <= 300; i++) {
    await page.mouse.move(box.x + 12 + ((box.width - 24) * i) / 300, y);
    if (i === 150) mid = await readout.textContent();
  }
  const d = await page.evaluate(() => {
    const w = window as unknown as { __d: number[]; __raf: number };
    cancelAnimationFrame(w.__raf);
    return w.__d;
  });
  return {
    frames: d.length,
    p50_ms: Number(percentile(d, 50).toFixed(1)),
    p95_ms: Number(percentile(d, 95).toFixed(1)),
    max_ms: Number(Math.max(...d).toFixed(1)),
    over_20ms: d.filter((x) => x > 20).length,
    mid,
    resting,
  };
}

async function open(browser: Browser, w: number, h: number, scheme: "light" | "dark", css?: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate((s) => document.documentElement.classList.toggle("dark", s === "dark"), scheme);
  if (css) await page.addStyleTag({ content: css });
  await page.waitForSelector('[role="slider"]');
  return page;
}

const browser = await chromium.launch();
const failures: string[] = [];
const metrics: Record<string, unknown> = { runner: "ci", points: 5000 };

for (const [vp, w, h] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    const page = await open(browser, w, h, scheme);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.reload({ waitUntil: "networkidle" });
    await page.evaluate((s) => document.documentElement.classList.toggle("dark", s === "dark"), scheme);
    await page.screenshot({ path: `${out}/line-${vp}-${scheme}.png`, fullPage: true });
    if (errors.length) failures.push(`${vp}/${scheme} page errors: ${errors.join(" | ")}`);
    await page.context().close();
  }
}

const page = await open(browser, 1280, 800, "dark");
const slider = page.locator('[role="slider"]');
const field = page.locator('section[aria-label="BTC sentiment"]');

const flag = await field.locator('[role="status"]').count();
if (flag !== 1) failures.push(`BTC divergence flag: expected 1, got ${flag}`);
await field.locator("svg rect").first().hover();
const evidence = await field.locator('[aria-live="polite"]').textContent();
if (!evidence || !/attention/.test(evidence)) failures.push("sentiment hover showed no reading");
metrics.sentiment = { divergenceFlag: flag, hover: evidence };

await slider.focus();
const before = Number(await slider.getAttribute("aria-valuenow"));
for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
const after = Number(await slider.getAttribute("aria-valuenow"));
if (after !== before - 5) failures.push(`keyboard: expected ${before - 5}, got ${after}`);
metrics.keyboard = { before, after };
await page.context().close();

const withBlur = await sweep(await open(browser, 1280, 800, "dark"));
const noBlur = await sweep(await open(browser, 1280, 800, "dark", "* { backdrop-filter: none !important; }"));
if (withBlur.mid === withBlur.resting) failures.push("mid-sweep readout equals the resting value: the scrubber is dead");
if (withBlur.over_20ms > withBlur.frames * 0.05) failures.push(`scrub perf: ${withBlur.over_20ms} of ${withBlur.frames} frames over 20ms on the default page (budget 5%)`);
metrics.scrub = { moves: 301, defaultPage: withBlur, forcedNoBackdropFilter: noBlur };

const shot = await open(browser, 1280, 800, "dark");
const box = await shot.locator('[role="slider"]').boundingBox();
if (box) await shot.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await shot.waitForTimeout(80);
await shot.screenshot({ path: `${out}/line-1280-dark-scrub.png` });

await browser.close();
metrics.failures = failures;
writeFileSync(`${out}/metrics.json`, JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
process.exit(failures.length ? 1 : 0);
