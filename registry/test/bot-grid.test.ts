import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { attributionBars, canHalt, formatSigned, reasonProblem, toneOf } from "../sl-bot-grid/model.ts";
import { CORE_FILES, rewrite } from "../scripts/core.ts";

test("signed money uses a true minus, a plus for gains and no sign at zero", () => {
  assert.equal(formatSigned(1284.5), "+\u20ac1,284.50");
  assert.equal(formatSigned(-92.1), "\u2212\u20ac92.10");
  assert.equal(formatSigned(0), "\u20ac0.00");
  assert.equal(toneOf(-0.01), "loss");
  assert.equal(toneOf(0), "flat");
});

test("a halted bot cannot be halted again", () => {
  assert.equal(canHalt({ status: "halted" }), false);
  for (const status of ["running", "paused", "error"] as const) assert.equal(canHalt({ status }), true);
});

test("a halt needs a real reason", () => {
  assert.ok(reasonProblem("   short  "));
  assert.equal(reasonProblem("It keeps trading while degraded"), null);
});

test("attribution bars sort by size and scale to the largest", () => {
  const bars = attributionBars({ attribution: [{ symbol: "VWCE", pnl: 48.5 }, { symbol: "NVDA", pnl: -140.6 }] });
  assert.deepEqual(bars.map((b) => b.symbol), ["NVDA", "VWCE"]);
  assert.equal(bars[0]?.share, 1);
  assert.ok((bars[1]?.share ?? 0) < 0.4);
  assert.deepEqual(attributionBars({ attribution: [] }), []);
});

test("generated core files carry no .ts suffix and no path out of their folder", () => {
  for (const name of CORE_FILES) {
    const out = rewrite(readFileSync(new URL(`../../packages/portfolio/src/${name}.ts`, import.meta.url), "utf8"));
    assert.doesNotMatch(out, /from "\.[^"]*\.ts"/, `${name} still imports a .ts path`);
    assert.doesNotMatch(out, /from "\.\.\//, `${name} still reaches outside its folder`);
  }
});
