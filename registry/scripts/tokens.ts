// Contrast gate and static preview for starlight-tokens. Run with Node 24:
//   node registry/scripts/tokens.ts check     exits 1 if any pair misses AA
//   node registry/scripts/tokens.ts preview   writes registry/preview/starlight-tokens.html
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { contrast, overBackdrop, contrastOnComposite } from "./contrast.ts";

type Mode = "light" | "dark";
type Vars = Record<string, string>;
interface Item {
  cssVars: { theme: Vars; light: Vars; dark: Vars };
}

const item = JSON.parse(
  readFileSync(new URL("../items/starlight-tokens.json", import.meta.url), "utf8"),
) as Item;

// Text roles must hold 4.5:1 on both the page and the card. Pairs are explicit
// so a new token cannot silently skip the gate.
const TEXT_ROLES = [
  "foreground",
  "muted-foreground",
  "gain",
  "loss",
  "signal",
  "agent",
  "risk",
] as const;
const SURFACES = ["background", "card"] as const;
const PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["primary-foreground", "primary"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
];

// Glass must never cost a number its legibility. Two tiers: the strong tier carries
// numbers and must hold every text role; the light tier is chrome and holds the
// foreground only. Backdrops are what the app really puts behind glass (page, card,
// loud chart fills). Blur averages the rest, so a uniform backdrop is the worst case.
// Rule for consumers: never put number-bearing glass over photography.
const GLASS_TIERS: Record<string, readonly string[]> = {
  "sl-glass-bg": ["foreground"],
  "sl-glass-bg-strong": ["foreground", "muted-foreground", "gain", "loss"],
};
const BACKDROPS = ["background", "card", "lumen", "gain", "loss", "signal"] as const;

function checkGlass(mode: Mode, vars: Vars): number {
  let failures = 0;
  for (const [glass, roles] of Object.entries(GLASS_TIERS)) {
    for (const backdropName of BACKDROPS) {
      const composite = overBackdrop(vars[glass] ?? "", vars[backdropName] ?? "");
      for (const role of roles) {
        const ratio = composite ? contrastOnComposite(vars[role] ?? "", composite) : null;
        if (ratio === null || ratio < 4.5) {
          failures++;
          console.log(`FAIL ${mode} ${role} on ${glass} over ${backdropName}: ${ratio?.toFixed(2) ?? "n/a"}`);
        }
      }
    }
  }
  return failures;
}

function check(): number {
  let failures = 0;
  for (const mode of ["light", "dark"] as Mode[]) {
    const vars = item.cssVars[mode];
    failures += checkGlass(mode, vars);
    const rows: Array<[string, string]> = [];
    for (const role of TEXT_ROLES) {
      for (const surface of SURFACES) rows.push([role, surface]);
    }
    for (const [fg, bg] of PAIRS) rows.push([fg, bg]);
    for (const [fg, bg] of rows) {
      const ratio = contrast(vars[fg] ?? "", vars[bg] ?? "");
      if (ratio === null) {
        failures++;
        console.log(`FAIL ${mode} ${fg} on ${bg}: not an opaque oklch value`);
        continue;
      }
      const ok = ratio >= 4.5;
      if (!ok) failures++;
      console.log(`${ok ? "ok  " : "FAIL"} ${mode.padEnd(5)} ${fg} on ${bg}: ${ratio.toFixed(2)}`);
    }
  }
  console.log(failures === 0 ? "AA: all pairs pass" : `AA: ${failures} pair(s) fail`);
  return failures === 0 ? 0 : 1;
}

function block(selector: string, vars: Vars): string {
  const body = Object.entries(vars)
    .map(([k, v]) => `  --${k}: ${v};`)
    .join("\n");
  return `${selector} {\n${body}\n}`;
}

function preview(): void {
  const { theme, light, dark } = item.cssVars;
  const themeVars: Vars = {};
  for (const [k, v] of Object.entries(theme)) {
    if (k.startsWith("font-") || k.startsWith("shadow-") || k.startsWith("ease-")) {
      themeVars[k] = v;
    }
  }
  const roles = ["gain", "loss", "signal", "agent", "risk"];
  const swatches = roles
    .map(
      (r) =>
        `<li><span class="dot" style="background:var(--${r})"></span><b style="color:var(--${r})">${r}</b><code>var(--${r})</code></li>`,
    )
    .join("");
  const panel = (mode: Mode): string => `
<section class="scene" data-theme="${mode}">
  <header><span class="tag">${mode}</span><span class="muted">Starlight tokens</span></header>
  <div class="stage"><div class="glass-strong hero">
    <p class="muted">Total balance</p>
    <p class="numeral">$184,320.46</p>
    <p class="ticker"><span style="color:var(--gain)">+1.84%</span> <span class="muted">today</span>
       <span style="color:var(--loss)">-0.62%</span> <span class="muted">vs benchmark</span></p>
  </div></div>
  <ul class="roles">${swatches}</ul>
  <div class="glass row">
    <span class="ticker">BTC</span><span class="ticker">67,204.10</span>
    <span class="ticker" style="color:var(--gain)">+2.31%</span>
  </div>
</section>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Starlight tokens preview</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&family=Geist:wght@400;500&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
${block(':root, [data-theme="light"]', { ...light, ...themeVars })}
${block('[data-theme="dark"]', dark)}
:root { --font-display: ${theme["font-display"]}; --font-sans: ${theme["font-sans"]}; --font-mono: ${theme["font-mono"]}; }
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--font-sans); background: #888; }
.wrap { display: grid; grid-template-columns: 1fr 1fr; }
@media (max-width: 760px) { .wrap { grid-template-columns: 1fr; } }
.scene { background: var(--background); color: var(--foreground); padding: 28px; background-image: radial-gradient(60% 40% at 80% 0%, color-mix(in oklch, var(--lumen) 14%, transparent), transparent); }
header { display: flex; gap: 12px; align-items: center; margin-bottom: 20px; }
.tag { font: 500 12px var(--font-mono); text-transform: uppercase; padding: 2px 8px; border: 1px solid var(--border); border-radius: 999px; }
.muted { color: var(--muted-foreground); font-size: 13px; }
.glass-strong { background: var(--sl-glass-bg-strong); border: 1px solid var(--sl-glass-border); box-shadow: inset 0 1px 0 var(--sl-glass-edge), var(--sl-elev-3); backdrop-filter: blur(var(--sl-glass-blur)) saturate(1.2); border-radius: var(--radius); padding: 20px; }
.glass { background: var(--sl-glass-bg); border: 1px solid var(--sl-glass-border);
  box-shadow: inset 0 1px 0 var(--sl-glass-edge), var(--sl-elev-2);
  backdrop-filter: blur(var(--sl-glass-blur)) saturate(1.2); border-radius: var(--radius); padding: 20px; }
.stage { position: relative; margin-bottom: 16px; border-radius: var(--radius); overflow: hidden; padding: 14px; }
.stage::before { content: ""; position: absolute; inset: 0;
  background: repeating-linear-gradient(115deg, var(--gain) 0 14px, var(--loss) 14px 28px, var(--signal) 28px 42px, var(--lumen) 42px 56px); opacity: 0.9; }
.stage > .hero { position: relative; margin: 0; }
.numeral { font: 400 56px/1.05 var(--font-display); font-variant-numeric: lining-nums tabular-nums; margin: 6px 0 10px; letter-spacing: -0.01em; }
.ticker { font: 500 14px var(--font-mono); font-variant-numeric: tabular-nums slashed-zero; margin: 0; }
.roles { list-style: none; padding: 0; margin: 0 0 16px; display: grid; gap: 8px; }
.roles li { display: flex; align-items: center; gap: 10px; font-size: 14px; }
.roles code { margin-left: auto; font: 12px var(--font-mono); color: var(--muted-foreground); }
.dot { width: 10px; height: 10px; border-radius: 50%; }
.row { display: flex; justify-content: space-between; align-items: center; }
</style></head>
<body><div class="wrap">${panel("light")}${panel("dark")}</div></body></html>`;
  mkdirSync(new URL("../preview/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../preview/starlight-tokens.html", import.meta.url), html);
  console.log(`wrote registry/preview/starlight-tokens.html (${html.length} bytes)`);
}

const cmd = process.argv[2];
if (cmd === "check") process.exit(check());
else if (cmd === "preview") preview();
else {
  console.error("usage: tokens.ts check|preview");
  process.exit(2);
}
