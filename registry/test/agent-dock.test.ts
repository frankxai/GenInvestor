import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_ACTIONS, actionForTool, contextBlock, outcomeForModel, toToolName } from "../sl-agent-dock/model.ts";

const actions = [{ id: "bots.halt", description: "", inputSchema: {}, risk: "execute" as const }];

test("tool names survive the round trip to an action id", () => {
  assert.equal(toToolName("bots.halt"), "bots_halt");
  assert.equal(actionForTool(actions, "bots_halt")?.id, "bots.halt");
  assert.equal(actionForTool(actions, "bots_halt_all"), undefined);
});

test("a staged outcome tells the model nothing ran", () => {
  const proposal = { id: "p1", summary: "Halt bot-grid-eth now" } as never;
  const out = outcomeForModel({ kind: "staged", proposal });
  assert.equal(out.kind, "staged");
  assert.match(String(out.note), /Nothing has run/);
});

test("every outcome kind maps to something the model can read", () => {
  assert.equal(outcomeForModel({ kind: "denied", reason: "no" }).kind, "denied");
  assert.equal(outcomeForModel({ kind: "invalid", errors: ["x"] }).kind, "invalid");
  assert.equal(outcomeForModel({ kind: "failed", error: "boom" }).kind, "failed");
  assert.deepEqual(outcomeForModel({ kind: "result", value: 1 }), { kind: "result", value: 1 });
});

test("context is embedded when present and the agent is told to fetch it when absent", () => {
  assert.match(contextBlock({ totalValue: 10 }), /"totalValue":10/);
  assert.match(contextBlock(null), /portfolio_snapshot/);
  assert.ok(MAX_ACTIONS > 0);
});

import { MAX_MESSAGES, parseAgentRequest } from "../sl-agent-dock/model.ts";

const okAction = { id: "bots.list", description: "list", risk: "read", inputSchema: { type: "object", additionalProperties: false, properties: {} } };

test("the request parser bounds the body and refuses colliding tool names", () => {
  const msgs = [{ role: "user", parts: [] }];
  assert.equal(parseAgentRequest({ messages: msgs, actions: [okAction] }).ok, true);
  assert.equal(parseAgentRequest(null).ok, false);
  assert.equal(parseAgentRequest({ messages: [], actions: [] }).ok, false);
  assert.equal(parseAgentRequest({ messages: new Array(MAX_MESSAGES + 1).fill(msgs[0]) }).ok, false);
  const collide = parseAgentRequest({ messages: msgs, actions: [{ ...okAction, id: "bots.halt" }, { ...okAction, id: "bots_halt" }] });
  assert.deepEqual(collide, { ok: false, error: "two actions map to the tool name bots_halt" });
  assert.equal(parseAgentRequest({ messages: msgs, actions: [{ ...okAction, inputSchema: { type: "object" } }] }).ok, false);
  assert.equal(parseAgentRequest({ messages: msgs, actions: [{ ...okAction, risk: "root" }] }).ok, false);
  assert.equal(parseAgentRequest({ messages: msgs, actions: [{ ...okAction, id: "Bad Id" }] }).ok, false);
  assert.equal(parseAgentRequest({ messages: msgs, actions: new Array(MAX_ACTIONS + 1).fill(okAction) }).ok, false);
});

import { readBounded } from "../sl-agent-dock/model.ts";

test("an oversized body is refused from the header, or cancelled mid-stream, without buffering it", async () => {
  const mk = (len: string | null, chunks: string[]) => {
    let cancelled = false;
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (i < chunks.length) c.enqueue(new TextEncoder().encode(chunks[i++]));
        else c.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    return { req: { headers: { get: (n: string) => (n === "content-length" ? len : null) }, body }, wasCancelled: () => cancelled };
  };
  assert.equal(await readBounded(mk("999", ["x"]).req, 10), null);
  assert.equal(await readBounded(mk(null, ["hello", " world"]).req, 20), "hello world");
  const big = mk(null, ["aaaaaa", "bbbbbb", "cccccc"]);
  assert.equal(await readBounded(big.req, 10), null);
  assert.equal(big.wasCancelled(), true);
  assert.equal(await readBounded({ headers: { get: () => null }, body: null }, 10), "");
});

import { HISTORY_KEEP, boundHistory } from "../sl-agent-dock/model.ts";

test("a message that is not a UI message is refused before it reaches the SDK", () => {
  const act = [okAction];
  assert.equal(parseAgentRequest({ messages: [{ role: "user" }], actions: act }).ok, false);
  assert.equal(parseAgentRequest({ messages: [{ role: "root", parts: [] }], actions: act }).ok, false);
  assert.equal(parseAgentRequest({ messages: ["hi"], actions: act }).ok, false);
});

test("a long chat is bounded to a user turn so it keeps working and no tool result is orphaned", () => {
  const long = Array.from({ length: 200 }, (_, i) => ({ id: i, role: i % 3 === 0 ? "user" : i % 3 === 1 ? "assistant" : "tool" }));
  const out = boundHistory(long);
  assert.ok(out.length <= HISTORY_KEEP && out.length > 0);
  assert.equal(out[0]?.role, "user");
  assert.equal(out.at(-1), long.at(-1));
  assert.ok(parseAgentRequest({ messages: out.map((m) => ({ role: m.role === "tool" ? "assistant" : m.role, parts: [] })), actions: [] }).ok);
  assert.deepEqual(boundHistory(long.slice(0, 5)), long.slice(0, 5));
  assert.deepEqual(boundHistory([{ role: "assistant" }, { role: "assistant" }], 1), []);
});
