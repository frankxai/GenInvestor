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

## Known limit of the approval gate (independent review, 2026-12-21)

`human.approve` receives `isTrusted` from the page. That filters scripted DOM events, and the CI proof shows it does, but a value the browser reports about itself is not an authenticated human at the service that owns a capability. In v1 the only execute action is `bots.halt`, which stops a bot's own schedule through a mock port and moves no money. Before any execute action that touches a real account, the service that owns it must demand its own action-specific confirmation (a server-issued, single-use token bound to the action and arguments, from an authenticated session). Until then, do not wire a live trading port to `runtime`.

The audit chain is in memory. It detects tampering within a session and proves nothing about completeness. A durable, access-controlled server log with the operator identity is future work.
