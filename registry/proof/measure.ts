// Runs inside the proof app after `next start`. Screenshots light and dark at both
// viewports, checks scrub, keyboard and sentiment behaviour, and times the scrub with
// and without backdrop-filter. CI runners share CPUs and render without a GPU, so every
// number here is labelled "ci" and is not a laptop number.
import { chromium, type Browser, type Page } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = process.env.PROOF_URL ?? "http://127.0.0.1:3000/portfolio";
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
  const readout = page.locator('[data-testid="line-readout"]');
  await slider.scrollIntoViewIfNeeded();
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

async function loadPanels(page: Page) {
  // Exercise viewport-triggered imports before checking full-page layout.
  for (const [label, section] of [["markets", "Markets"], ["allocation and risk", "Allocation"], ["agent dock", "Agent dock"]]) {
    const trigger = page.getByRole("button", { name: "Load " + label, exact: true });
    const element = (await trigger.elementHandles())[0];
    if (element) await element.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.locator('section[aria-label="' + section + '"]').waitFor({ timeout: 8000 });
  }
  await page.locator('section[aria-label="Risk"]').waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const failures: string[] = [];
const metrics: Record<string, unknown> = { runner: process.env.PROOF_RUNNER ?? "ci", points: 5000 };

for (const [vp, w, h] of [["1280", 1280, 800], ["820", 820, 1180], ["390", 390, 844]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    const page = await open(browser, w, h, scheme);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.reload({ waitUntil: "networkidle" });
    await page.evaluate((s) => document.documentElement.classList.toggle("dark", s === "dark"), scheme);
    await loadPanels(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) failures.push(`${vp}/${scheme} scrolls sideways by ${overflow}px`);
    await page.screenshot({ path: `${out}/line-${vp}-${scheme}.png`, fullPage: true });
    if (errors.length) failures.push(`${vp}/${scheme} page errors: ${errors.join(" | ")}`);
    await page.context().close();
  }
}

const page = await open(browser, 1280, 800, "dark");
const slider = page.locator('[role="slider"]');
const balance = await page.getByTestId("total").textContent();
const latest = await page.getByTestId("line-readout").textContent();
if (!balance?.includes("€") || latest !== balance) failures.push("chart and balance disagree");
metrics.book = { balance, latest };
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
await page.getByRole("radio", { name: "1D", exact: true }).click();
const day = Number(await slider.getAttribute("aria-valuemax"));
await page.getByRole("radio", { name: "ALL", exact: true }).click();
const all = Number(await slider.getAttribute("aria-valuemax"));
if (day !== 24 || all !== 4999) failures.push("time range did not update the hourly series");
metrics.range = { day, all };
await page.getByRole("button", { name: "Reconcile cash" }).click();
const cash = page.getByRole("region", { name: "Cash reconciliation" });
const statement = cash.getByLabel("USDC statement");
await statement.waitFor();
const status = cash.getByRole("status");
if (await status.textContent() !== "Difference found") failures.push("missing demo difference");
await statement.fill("1800");
if (await status.textContent() !== "Matched") failures.push("matching balances not recognized");
await statement.fill("");
if (await status.textContent() !== "Incomplete") failures.push("missing value treated as zero");
await cash.getByRole("button", { name: "Reset sample" }).click();
if ((await statement.inputValue()) !== "1795" || (await page.getByTestId("total").textContent()) !== balance)
  failures.push("reset or read-only balance failed");
await cash.screenshot({ path: out + "/reconciliation.png" });
await page.context().close();

// Approval flow in a real browser: a trusted click halts a bot, a scripted click does not.
const gate = await open(browser, 1280, 800, "dark");
const eth = gate.locator('article[data-bot="bot-grid-eth"]');
const btc = gate.locator('article[data-bot="bot-dca-btc"]');
await eth.getByRole("button", { name: "Halt bot" }).click();
await eth.getByRole("textbox").fill("Health is degraded and it keeps trading");
await eth.getByRole("button", { name: "Review halt" }).click();
const summary = await eth.getByTestId("summary").textContent();
if (!summary || !/Halt bot-grid-eth/.test(summary)) failures.push("confirm panel did not show the exact effect");
const confirmEth = eth.getByRole("button", { name: "Confirm halt" });
if (!(await confirmEth.isDisabled())) failures.push("confirm was enabled before the dwell elapsed");
await confirmEth.waitFor({ state: "visible" });
await gate.waitForFunction(() => !document.querySelector('article[data-bot="bot-grid-eth"] button[disabled]')?.textContent?.includes("Confirm halt"));
await confirmEth.click();
await gate.waitForSelector('article[data-bot="bot-grid-eth"][data-status="halted"]', { timeout: 3000 }).catch(() => failures.push("a trusted click did not halt the bot"));

await btc.getByRole("button", { name: "Halt bot" }).click();
await btc.getByRole("textbox").fill("Funding looks stressed this week");
await btc.getByRole("button", { name: "Review halt" }).click();
const confirmBtc = btc.getByRole("button", { name: "Confirm halt" });
await confirmBtc.waitFor({ state: "visible" });
await gate.waitForFunction(() => !document.querySelector('article[data-bot="bot-dca-btc"] button[disabled]')?.textContent?.includes("Confirm halt"));
await confirmBtc.evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
await gate.waitForTimeout(300);
const btcStatus = await btc.getAttribute("data-status");
if (btcStatus !== "running") failures.push(`a scripted click changed bot state to ${btcStatus}`);
if (!(await btc.getByRole("alert").isVisible())) failures.push("a scripted click was refused silently");

// Agent dock: the model asks for a halt, the gate stages it, nothing runs until a human confirms.
await loadPanels(gate);
const dock = gate.locator('section[aria-label="Agent dock"]');
const rebalance = gate.locator('article[data-bot="bot-rebalance"]');
await dock.getByLabel("Message the agent").fill("halt the rebalance bot");
await dock.getByRole("button", { name: "Send" }).click();
await dock.getByTestId("approvals").waitFor({ timeout: 15000 }).catch(() => failures.push("agent halt request did not stage an approval card"));
await dock.getByTestId("trace").first().waitFor({ timeout: 5000 }).catch(() => failures.push("no tool-call trace was shown"));
const agentStatus = await rebalance.getAttribute("data-status");
if (agentStatus === "halted") failures.push("the agent halted a bot without a human");
const card = dock.getByTestId("approvals").locator("li", { hasText: "bot-rebalance" });
await card.getByRole("button", { name: "Review" }).click();
const dockConfirm = card.getByRole("button", { name: "Confirm" });
await dockConfirm.waitFor({ state: "visible" });
await gate.waitForFunction(() => ![...document.querySelectorAll('section[aria-label="Agent dock"] button')].some((b) => b.textContent === "Confirm" && (b as HTMLButtonElement).disabled));
await dockConfirm.click();
await gate.waitForSelector('article[data-bot="bot-rebalance"][data-status="halted"]', { timeout: 3000 }).catch(() => failures.push("confirming the card did not halt the bot"));
metrics.dock = { agentAloneChangedState: agentStatus === "halted", confirmedByHuman: (await rebalance.getAttribute("data-status")) === "halted" };
await gate.screenshot({ path: `${out}/bots-1280-dark.png`, fullPage: true });
metrics.approval = { trustedClickHalted: (await eth.getAttribute("data-status")) === "halted", scriptedClickRefused: btcStatus === "running" };
await gate.context().close();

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
