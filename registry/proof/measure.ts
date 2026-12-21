// Runs inside the proof app after `next start`. Screenshots light and dark at both
// viewports, drives the scrubber, and reports frame times. CI runners share CPUs,
// so these numbers are labelled "CI runner" and are not laptop numbers.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.PROOF_URL ?? "http://127.0.0.1:3000/proof";
const out = process.env.PROOF_OUT ?? "proof-out";
mkdirSync(out, { recursive: true });

const percentile = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};

const browser = await chromium.launch();
const failures: string[] = [];
const metrics: Record<string, unknown> = { runner: "ci", points: 5000 };

for (const [vpName, viewport] of [["1280", { width: 1280, height: 800 }], ["390", { width: 390, height: 844 }]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ viewport, colorScheme: scheme });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate((s) => document.documentElement.classList.toggle("dark", s === "dark"), scheme);
    await page.waitForSelector('[role="slider"]');
    await page.screenshot({ path: `${out}/line-${vpName}-${scheme}.png`, fullPage: true });
    if (errors.length) failures.push(`${vpName}/${scheme} console errors: ${errors.join(" | ")}`);

    if (vpName === "1280" && scheme === "dark") {
      const slider = page.locator('[role="slider"]');
      const readout = page.locator(".sl-numeral").first();
      const box = await slider.boundingBox();
      if (!box) throw new Error("slider has no box");
      const resting = await readout.textContent();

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
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 12, y);
      // The sweep ends at the latest point, which is also the resting value, so the
      // gate samples mid-sweep. Comparing the end would pass a dead scrubber by luck.
      let mid: string | null = resting;
      for (let i = 0; i <= 300; i++) {
        await page.mouse.move(box.x + 12 + ((box.width - 24) * i) / 300, y);
        if (i === 150) mid = await readout.textContent();
      }
      const deltas = await page.evaluate(() => {
        const w = window as unknown as { __d: number[]; __raf: number };
        cancelAnimationFrame(w.__raf);
        return w.__d;
      });
      await page.mouse.move(box.x + box.width / 2, y);
      await page.waitForTimeout(80);
      await page.screenshot({ path: `${out}/line-1280-dark-scrub.png` });
      if (mid === resting) failures.push("mid-sweep readout equals the resting value: the scrubber is dead");
      metrics.readout = { resting, mid };
      metrics.scrub = {
        moves: 301,
        frames: deltas.length,
        p50_ms: Number(percentile(deltas, 50).toFixed(1)),
        p95_ms: Number(percentile(deltas, 95).toFixed(1)),
        over_20ms: deltas.filter((d) => d > 20).length,
      };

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
    }
    await ctx.close();
  }
}
await browser.close();
metrics.failures = failures;
writeFileSync(`${out}/metrics.json`, JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
process.exit(failures.length ? 1 : 0);
