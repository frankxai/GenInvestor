# @geninvestor/portfolio

The portfolio spine: the typed action registry, its risk gate, the serializable context snapshot, read-only data adapters with deterministic mocks, and the MCP bridge. Repo-wide rules are in `docs/AGENTS.md`; the ceiling there (`L2_SIMULATION`) applies here. Nothing in this package places, drafts or routes a real order.

## Invariants (a change that breaks one needs a new test that says why)

1. **`execute` never runs for an agent.** It is staged. Its handler runs only inside `human.approve`, after `human.beginApproval` issued a challenge.
2. **A challenge is single use, expires, and is bound to the staged arguments by hash.** Consuming the nonce and claiming the proposal happen before any `await`, so concurrent approvals run the handler once.
3. **The agent surface has exactly `list`, `invoke`, `proposals`.** Never add a method that can approve, reject or mint a challenge. The MCP bridge and the agent dock receive `runtime.agent` and nothing else.
4. **A gate can tighten a risk class, never loosen it below its floor.** A gate that throws or returns an unknown verdict blocks.
5. **Staged inputs are copied and frozen.** Mutating the caller's object after staging must not change what the human approves.
6. **Schemas are strict.** `inputSchema` is an object with `additionalProperties: false`, checked by `packages/contracts/src/validate.ts`. Add keywords to that validator and its tests before using them in a schema.
7. **Adapters are read-only by type.** No adapter method writes to a venue. Credentials live server-side in environment variables and never reach the client or git.
8. **Zero runtime dependencies in this package.** Node's built-in test runner, native TypeScript, WebCrypto.

## Known limit

`isTrusted` stops scripted `dispatchEvent`. It does not stop a browser-driving agent (CDP, Playwright) that produces real input events. The boundary that holds is the surface split in invariant 3 plus the challenge dwell time; do not hand an agent the human surface or a browser session that can click it.

## Run

```
node --disable-warning=ExperimentalWarning --test "test/*.test.ts"
```
