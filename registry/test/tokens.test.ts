import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { contrast } from "../scripts/contrast.ts";

const item = JSON.parse(
  readFileSync(new URL("../items/starlight-tokens.json", import.meta.url), "utf8"),
) as { cssVars: { light: Record<string, string>; dark: Record<string, string> } };

test("gate rejects a known-bad pair and accepts a known-good pair", () => {
  const bad = contrast("oklch(0.75 0 0)", "oklch(0.98 0 0)");
  const good = contrast("oklch(0.2 0 0)", "oklch(0.98 0 0)");
  assert.ok(bad !== null && bad < 4.5, `light grey on white must fail, got ${bad}`);
  assert.ok(good !== null && good >= 4.5);
});

test("black on white is 21:1, the reference value", () => {
  const ratio = contrast("oklch(0 0 0)", "oklch(1 0 0)");
  assert.ok(ratio !== null && Math.abs(ratio - 21) < 0.05, `got ${ratio}`);
});

test("alpha values are not silently passed", () => {
  assert.equal(contrast("oklch(1 0 0 / 10%)", "oklch(0 0 0)"), null);
});

// Mode-invariant keys live in light only, as shadcn does. Anything else must match.
const MODE_INVARIANT = new Set(["radius"]);

test("light and dark define the same keys, bar the mode-invariant ones", () => {
  const keys = (mode: "light" | "dark"): string[] =>
    Object.keys(item.cssVars[mode])
      .filter((k) => !MODE_INVARIANT.has(k))
      .sort();
  assert.deepEqual(keys("light"), keys("dark"));
});

test("every semantic role has a value in both modes", () => {
  for (const mode of ["light", "dark"] as const) {
    for (const role of ["gain", "loss", "signal", "agent", "risk"]) {
      assert.ok(item.cssVars[mode][role], `${mode} is missing ${role}`);
    }
  }
});

test("number-bearing glass has no backdrop-filter (measured: it dropped 50 of 301 scrub frames on a GPU-less runner)", () => {
  const css = (item as unknown as { css: Record<string, Record<string, string>> }).css;
  assert.equal(css["@utility sl-glass-strong"]?.["backdrop-filter"], undefined);
  assert.ok(css["@utility sl-glass"]?.["backdrop-filter"], "the chrome tier keeps its blur");
});
