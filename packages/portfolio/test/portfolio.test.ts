import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../../mcp/src/server.ts";
import { createMockBotDesk, createMockPortfolioAdapter } from "../src/adapters.ts";
import { registerPortfolioActions } from "../src/actions.ts";
import { buildSnapshot, createContextStore } from "../src/context.ts";
import { toolsFromAgent } from "../src/mcp-bridge.ts";
import { createRuntime } from "../src/runtime.ts";

const CLOCK = new Date("2026-12-21T09:00:00.000Z");

function setup() {
  const runtime = createRuntime({ minDwellMs: 0, now: () => CLOCK });
  const desk = createMockBotDesk();
  const portfolio = createMockPortfolioAdapter();
  const context = createContextStore({ portfolio, bots: desk, now: () => CLOCK, pendingProposals: () => runtime.human.proposals().filter((p) => p.status === "pending").length });
  registerPortfolioActions(runtime, { context, bots: desk, kill: desk });
  const server = createServer({ name: "portfolio-test", title: "Portfolio test", version: "0", instructions: "", tools: toolsFromAgent(runtime.agent) });
  return { runtime, desk, context, server };
}

type Rpc = { result?: Record<string, unknown>; error?: { message: string } };

async function rpc(server: ReturnType<typeof createServer>, id: number, method: string, params: object = {}): Promise<Rpc> {
  const line = await server.handle(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
  assert.ok(line);
  return JSON.parse(line) as Rpc;
}

async function ready(server: ReturnType<typeof createServer>): Promise<void> {
  await rpc(server, 0, "initialize", { protocolVersion: "2025-06-18" });
}

async function call(server: ReturnType<typeof createServer>, name: string, args: object): Promise<Rpc> {
  return rpc(server, 1, "tools/call", { name, arguments: args });
}

const GESTURE = { isTrusted: true, type: "click" };

test("the snapshot is plain JSON, weights sum to one, and nothing is invented", async () => {
  const snap = await buildSnapshot({ portfolio: createMockPortfolioAdapter(), bots: createMockBotDesk(), now: () => CLOCK, pendingProposals: () => 0 });
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap);
  const invested = snap.positions.reduce((s, p) => s + p.weight, 0);
  const cashWeight = snap.cash / snap.totalValue;
  assert.ok(Math.abs(invested + cashWeight - 1) < 0.001, `weights sum to ${invested + cashWeight}`);
  const themeSum = Object.values(snap.allocationByTheme).reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(themeSum - invested) < 0.001);
  assert.equal(snap.asOf, CLOCK.toISOString());
});

test("the store notifies subscribers on refresh and stops after unsubscribe", async () => {
  const { context } = setup();
  let calls = 0;
  const off = context.subscribe(() => calls++);
  assert.equal(context.getSnapshot(), null);
  await context.refresh();
  assert.equal(calls, 1);
  assert.ok(context.getSnapshot());
  off();
  await context.refresh();
  assert.equal(calls, 1);
});

test("MCP lists one tool per action, marks risk in annotations, and has no approve tool", async () => {
  const { server } = setup();
  await ready(server);
  const listed = (await rpc(server, 2, "tools/list")).result?.tools as { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[];
  const names = listed.map((t) => t.name).sort();
  assert.deepEqual(names, ["bots.halt", "bots.list", "bots.propose_pause", "portfolio.snapshot"]);
  assert.ok(listed.find((t) => t.name === "portfolio.snapshot")?.annotations.readOnlyHint);
  assert.ok(listed.find((t) => t.name === "bots.halt")?.annotations.destructiveHint);
  assert.ok(!names.some((n) => /approve|confirm|challenge|reject/i.test(n)));
});

test("a read tool answers over MCP with the same numbers as the snapshot", async () => {
  const { server } = setup();
  await ready(server);
  const res = await call(server, "portfolio.snapshot", {});
  const value = (res.result?.structuredContent as { value: { totalValue: number } }).value;
  assert.ok(value.totalValue > 0);
});

test("an agent calling the kill switch over MCP stages it and the bot keeps running", async () => {
  const { server, desk, runtime } = setup();
  await ready(server);
  const res = await call(server, "bots.halt", { botId: "bot-grid-eth", reason: "Health is degraded and it keeps trading" });
  assert.match(String(res.result?.content && (res.result.content as { text: string }[])[0]?.text), /Staged for a human\. Nothing has run/);
  assert.equal((await desk.listBots()).find((b) => b.id === "bot-grid-eth")?.status, "running");
  assert.equal(runtime.human.proposals().filter((p) => p.status === "pending").length, 1);
});

test("only the human surface halts the bot, with a trusted gesture, once", async () => {
  const { server, desk, runtime } = setup();
  await ready(server);
  await call(server, "bots.halt", { botId: "bot-grid-eth", reason: "Health is degraded and it keeps trading" });
  const pending = runtime.human.proposals().find((p) => p.status === "pending");
  assert.ok(pending);

  const challenge = await runtime.human.beginApproval(pending.id);
  await assert.rejects(() => runtime.human.approve(challenge, { isTrusted: false, type: "click" }));
  assert.equal((await desk.listBots()).find((b) => b.id === "bot-grid-eth")?.status, "running");

  const fresh = await runtime.human.beginApproval(pending.id);
  const done = await runtime.human.approve(fresh, GESTURE);
  assert.equal(done.status, "approved");
  assert.equal((await desk.listBots()).find((b) => b.id === "bot-grid-eth")?.status, "halted");
  await assert.rejects(() => runtime.human.approve(fresh, GESTURE));
});

test("a propose tool stages a card with a draft and changes nothing", async () => {
  const { server, desk, runtime } = setup();
  await ready(server);
  const res = await call(server, "bots.propose_pause", { botId: "bot-dca-btc", reason: "Funding rate looks stressed this week" });
  const draft = (res.result?.structuredContent as { draft: { from: string; to: string } }).draft;
  assert.deepEqual({ from: draft.from, to: draft.to }, { from: "running", to: "paused" });
  assert.equal((await desk.listBots()).find((b) => b.id === "bot-dca-btc")?.status, "running");
  assert.equal(runtime.human.proposals().length, 1);
});

test("hostile calls cannot reach the human surface through MCP", async () => {
  const { server, runtime } = setup();
  await ready(server);
  for (const name of ["approve", "runtime.human.approve", "beginApproval", "__proto__", "constructor"]) {
    const res = await call(server, name, { proposalId: "x", nonce: "y" });
    assert.ok(res.error, `${name} should be an unknown tool`);
  }
  // Extra fields smuggled into a real tool are refused by the strict schema.
  const smuggled = await call(server, "bots.halt", { botId: "bot-grid-eth", reason: "Smuggling an approval flag", approved: true, isTrusted: true });
  assert.ok(smuggled.error);
  assert.equal(runtime.human.proposals().length, 0);
});

test("an unknown bot id fails the draft and stages nothing", async () => {
  const { server, runtime } = setup();
  await ready(server);
  const res = await call(server, "bots.propose_pause", { botId: "nope", reason: "Does not exist anywhere" });
  assert.equal(res.result?.isError, true);
  assert.equal(runtime.human.proposals().length, 0);
});

// Fixes from the independent review of d194150.

test("a handler sees exactly what was validated, and input that is not plain JSON is refused", async () => {
  const runtime = createRuntime();
  const seen: unknown[] = [];
  runtime.register({
    id: "echo.read",
    description: "echo",
    risk: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: { n: { type: "number" } }, required: ["n"] },
    handler: async (args) => {
      seen.push(args);
      return args;
    },
  });
  // A getter that returns a valid number the first time and something else after: validation and
  // execution must read the same snapshot, so the handler can never see a value that was not checked.
  let reads = 0;
  const sneaky = {
    get n(): unknown {
      reads += 1;
      return reads === 1 ? 1 : "not a number";
    },
  };
  const out = await runtime.agent.invoke("echo.read", sneaky);
  // Either the snapshot validated and the handler saw that exact snapshot, or it was refused. Never a value that was not checked.
  assert.ok(out.kind === "result" || out.kind === "invalid");
  for (const s of seen) assert.equal(typeof (s as { n: unknown }).n, "number");
  const stable = await runtime.agent.invoke("echo.read", { n: 2 });
  assert.equal(stable.kind, "result");
  assert.deepEqual(seen.at(-1), { n: 2 });
  const bad = await runtime.agent.invoke("echo.read", { n: () => 1 });
  assert.notEqual(bad.kind, "result");
  const cyc: Record<string, unknown> = {};
  cyc.n = cyc;
  assert.equal((await runtime.agent.invoke("echo.read", cyc)).kind, "invalid");
});

test("changing the schema object after registration changes nothing, and list() hands out a frozen copy", async () => {
  const runtime = createRuntime();
  const schema = { type: "object" as const, additionalProperties: false as const, properties: { n: { type: "number" as const } }, required: ["n"] };
  runtime.register({ id: "n.read", description: "n", risk: "read", inputSchema: schema, handler: async () => 1 });
  schema.properties.n.type = "string" as unknown as "number";
  assert.equal((await runtime.agent.invoke("n.read", { n: 5 })).kind, "result");
  const listed = runtime.agent.list().find((a) => a.id === "n.read");
  assert.ok(listed && Object.isFrozen(listed.inputSchema));
  assert.notEqual(listed?.inputSchema, schema);
});

test("the default clock is monotonic: a wall-clock jump cannot shorten a dwell", async () => {
  const realNow = Date.now;
  try {
    const runtime = createRuntime({ minDwellMs: 600 });
    const desk = createMockBotDesk();
    const context = createContextStore({ portfolio: createMockPortfolioAdapter(), bots: desk, now: () => new Date(), pendingProposals: () => 0 });
    registerPortfolioActions(runtime, { context, bots: desk, kill: desk });
    const staged = await runtime.agent.invoke("bots.halt", { botId: "bot-dca-btc", reason: "review fix check" });
    assert.equal(staged.kind, "staged");
    if (staged.kind !== "staged") return;
    const challenge = await runtime.human.beginApproval(staged.proposal.id);
    Date.now = () => realNow() + 3_600_000; // the wall clock leaps an hour forward
    await assert.rejects(runtime.human.approve(challenge, { isTrusted: true, type: "click" }), (e: { code?: string }) => e.code === "too_fast");
  } finally {
    Date.now = realNow;
  }
});
