# registry

The `@starlight` shadcn registry source: design tokens and components for the portfolio cockpit.

Invariants:
1. Tokens are the only place a colour, shadow, blur or duration value is written. Components reference variables.
2. Every token change passes `node --disable-warning=ExperimentalWarning registry/scripts/tokens.ts check` (AA on every text role, light and dark, plus glass legibility over the realistic backdrops).
3. Number-bearing text sits on `sl-glass-strong`. Never put it over photography.
4. No `backdrop-filter` on a surface that holds or sits over live-updating content. Measured on a GPU-less runner: 50 of 301 scrub frames over 20 ms with it, 0 without. `sl-glass-strong` has none; `sl-glass` (chrome) keeps it.
5. Light and dark define the same keys; mode-invariant keys are listed in `test/tokens.test.ts`.
6. `registry/preview/` is generated. Do not edit it; run `tokens.ts preview`.

Run tests: `node --disable-warning=ExperimentalWarning --import ./registry/test/register.mjs --test "registry/test/*.test.ts"`
