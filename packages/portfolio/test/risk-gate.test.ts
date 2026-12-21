import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyAudit } from "../src/audit.ts";
import { canonical } from "../src/canonical.ts";
import { ApprovalError, createRuntime, defaultGate } from "../src/runtime.ts";
import type { Args, Challenge, Gate, Gesture, Proposal, RuntimeOptions } from "../src/runtime.ts";

const CLICK: Gesture = { isTrusted: true, type: "click" };

const amountSchema = {
  type: "object",
  required: ["symbol", "amount"],
  additionalProperties: false,
  properties: { symbol: { type: "string", minLength: 1 }, amount: { type: "number", minimum: 0 } },
};

function harness(options: RuntimeOptions = {}) {
  let clock = Date.parse("2026-12-19T03:00:00Z");
  const calls = { read: 0, draft: 0, effect: 0 };
  const seen: Args[] = [];
  const runtime = createRuntime({ minDwellMs: 0, now: () => new Date(clock), ...options });
  runtime.register({
    id: "portfolio.read",
    description: "read holdings",
    risk: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    handler: () => {
      calls.read += 1;
      return { ok: true };
    },
  });
  runtime.register({
    id: "watch.suggest",
    description: "suggest a watchlist entry",
    risk: "propose",
    inputSchema: amountSchema,
    handler: (input) => {
      calls.draft += 1;
      return { draft: input.symbol as string };
    },
  });
  runtime.register({
    id: "bot.kill",
    description: "hard kill a bot",
    risk: "execute",
    inputSchema: amountSchema,
    summarize: (input) => `Kill ${String(input.symbol)} with ${String(input.amount)} exposure`,
    handler: (input) => {
      calls.effect += 1;
      seen.push(input);
      return { killed: input.symbol as string };
    },
  });
  return { runtime, calls, seen, advance: (ms: number) => (clock += ms) };
}

async function stageKill(h: ReturnType<typeof harness>, input: Args = { symbol: "BTC", amount: 10 }): Promise<Proposal> {
  const out = await h.runtime.agent.invoke("bot.kill", input);
  assert.equal(out.kind, "staged");
  if (out.kind !== "staged") throw new Error("unreachable");
  return out.proposal;
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (e: unknown) => e instanceof ApprovalError && e.code === code);
}

test("registration refuses weak contracts", () => {
  const r = createRuntime();
  const base = { description: "d", handler: () => null };
  const strict = { type: "object", additionalProperties: false, properties: {} };
  assert.throws(() => r.register({ ...base, id: "Bad Id", risk: "read", inputSchema: strict }), /invalid action id/);
  assert.throws(() => r.register({ ...base, id: "x.one", risk: "nope" as never, inputSchema: strict }), /valid risk/);
  assert.throws(() => r.register({ ...base, id: "x.exec", risk: "execute", inputSchema: strict }), /needs summarize/);
  assert.throws(() => r.register({ ...base, id: "x.open", risk: "read", inputSchema: { type: "object" } }), /additionalProperties:false/);
  assert.throws(() => r.register({ ...base, id: "x.kw", risk: "read", inputSchema: { ...strict, patternProperties: {} } }), /Unsupported schema keyword/);
  r.register({ ...base, id: "x.ok", risk: "read", inputSchema: strict });
  assert.throws(() => r.register({ ...base, id: "x.ok", risk: "read", inputSchema: strict }), /duplicate/);
});

test("read runs, unknown is denied, bad input is invalid", async () => {
  const h = harness();
  assert.deepEqual(await h.runtime.agent.invoke("portfolio.read", {}), { kind: "result", value: { ok: true } });
  assert.equal(h.calls.read, 1);
  assert.equal((await h.runtime.agent.invoke("nope", {})).kind, "denied");
  const bad = await h.runtime.agent.invoke("bot.kill", { symbol: "", amount: -1 });
  assert.equal(bad.kind, "invalid");
  assert.equal(h.calls.effect, 0);
});

test("an agent can never run an execute handler", async () => {
  const h = harness();
  const proposal = await stageKill(h);
  assert.equal(proposal.status, "pending");
  assert.equal(proposal.risk, "execute");
  assert.equal(h.calls.effect, 0);
  assert.match(proposal.summary, /Kill BTC/);
});

test("the agent surface exposes no way to approve", () => {
  const { runtime } = harness();
  const keys = Reflect.ownKeys(runtime.agent).map(String).sort();
  assert.deepEqual(keys, ["invoke", "list", "proposals"]);
  assert.ok(Object.isFrozen(runtime.agent));
  assert.ok(Object.isFrozen(runtime));
});

test("a synthetic or wrong-typed gesture is refused and nothing runs", async () => {
  const h = harness();
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  await rejectsWith(h.runtime.human.approve(challenge, { isTrusted: false, type: "click" }), "untrusted_gesture");
  await rejectsWith(h.runtime.human.approve(challenge, { isTrusted: true, type: "submit" }), "untrusted_gesture");
  assert.equal(h.calls.effect, 0);
  // The challenge survives a refused gesture, so a real click still works.
  const done = await h.runtime.human.approve(challenge, CLICK);
  assert.equal(done.status, "approved");
  assert.equal(h.calls.effect, 1);
});

test("a challenge is single use", async () => {
  const h = harness();
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  await h.runtime.human.approve(challenge, CLICK);
  await rejectsWith(h.runtime.human.approve(challenge, CLICK), "unknown_challenge");
  assert.equal(h.calls.effect, 1);
});

test("a forged nonce is refused", async () => {
  const h = harness();
  const p = await stageKill(h);
  const real = await h.runtime.human.beginApproval(p.id);
  const forged: Challenge = { ...real, nonce: globalThis.crypto.randomUUID() };
  await rejectsWith(h.runtime.human.approve(forged, CLICK), "unknown_challenge");
  assert.equal(h.calls.effect, 0);
});

test("a challenge that claims different arguments is refused", async () => {
  const h = harness();
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  await rejectsWith(h.runtime.human.approve({ ...challenge, inputHash: "0".repeat(64) }, CLICK), "hash_mismatch");
  assert.equal(h.calls.effect, 0);
});

test("two concurrent approvals run the handler once", async () => {
  const h = harness();
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  const results = await Promise.allSettled([h.runtime.human.approve(challenge, CLICK), h.runtime.human.approve(challenge, CLICK)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(h.calls.effect, 1);
});

test("re-beginning an approval invalidates the older challenge", async () => {
  const h = harness();
  const p = await stageKill(h);
  const first = await h.runtime.human.beginApproval(p.id);
  const second = await h.runtime.human.beginApproval(p.id);
  await rejectsWith(h.runtime.human.approve(first, CLICK), "unknown_challenge");
  assert.equal((await h.runtime.human.approve(second, CLICK)).status, "approved");
});

test("answering before the dwell time is refused", async () => {
  const h = harness({ minDwellMs: 500 });
  const p = await stageKill(h);
  const early = await h.runtime.human.beginApproval(p.id);
  h.advance(100);
  await rejectsWith(h.runtime.human.approve(early, CLICK), "too_fast");
  const later = await h.runtime.human.beginApproval(p.id);
  h.advance(600);
  assert.equal((await h.runtime.human.approve(later, CLICK)).status, "approved");
});

test("an expired challenge and an expired proposal are refused", async () => {
  const h = harness({ challengeTtlMs: 1_000, proposalTtlMs: 5_000 });
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  h.advance(2_000);
  await rejectsWith(h.runtime.human.approve(challenge, CLICK), "challenge_expired");
  h.advance(10_000);
  await rejectsWith(h.runtime.human.beginApproval(p.id), "not_pending");
  assert.equal(h.runtime.human.proposals()[0]?.status, "expired");
  assert.equal(h.calls.effect, 0);
});

test("the input is copied and frozen at staging", async () => {
  const h = harness();
  const mutable = { symbol: "BTC", amount: 10 };
  const p = await stageKill(h, mutable);
  mutable.symbol = "ETH";
  mutable.amount = 9_999;
  assert.throws(() => {
    (p.input as { symbol: string }).symbol = "ETH";
  }, TypeError);
  const challenge = await h.runtime.human.beginApproval(p.id);
  await h.runtime.human.approve(challenge, CLICK);
  assert.deepEqual(h.seen, [{ symbol: "BTC", amount: 10 }]);
});

test("a proposal card is staged with a pure draft and never runs the effect path", async () => {
  const h = harness();
  const out = await h.runtime.agent.invoke("watch.suggest", { symbol: "NVDA", amount: 1 });
  assert.equal(out.kind, "staged");
  assert.equal(h.calls.draft, 1);
  if (out.kind !== "staged") return;
  const done = await h.runtime.human.approve(await h.runtime.human.beginApproval(out.proposal.id), CLICK);
  assert.equal(done.status, "approved");
  assert.equal(h.calls.draft, 1);
});

test("a gate can tighten but never loosen below the risk floor", async () => {
  const loosen: Gate = () => "allow";
  const h1 = harness({ gate: loosen });
  assert.equal((await h1.runtime.agent.invoke("bot.kill", { symbol: "A", amount: 1 })).kind, "staged");
  assert.equal(h1.calls.effect, 0);

  const tighten: Gate = (req) => (req.risk === "read" ? "human_gate" : "allow");
  const h2 = harness({ gate: tighten });
  assert.equal((await h2.runtime.agent.invoke("portfolio.read", {})).kind, "denied");
  assert.equal(h2.calls.read, 0);

  const blockAll: Gate = () => "block";
  const h3 = harness({ gate: blockAll });
  assert.equal((await h3.runtime.agent.invoke("bot.kill", { symbol: "A", amount: 1 })).kind, "denied");
});

test("a throwing or nonsense gate fails closed", async () => {
  const h1 = harness({ gate: () => { throw new Error("boom"); } });
  assert.equal((await h1.runtime.agent.invoke("portfolio.read", {})).kind, "denied");
  const h2 = harness({ gate: () => "yes" as never });
  assert.equal((await h2.runtime.agent.invoke("portfolio.read", {})).kind, "denied");
});

test("a gate that starts blocking after staging stops the approval", async () => {
  let block = false;
  const h = harness({ gate: (req) => (block ? "block" : defaultGate(req)) });
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  block = true;
  const done = await h.runtime.human.approve(challenge, CLICK);
  assert.equal(done.status, "failed");
  assert.equal(h.calls.effect, 0);
});

test("pending proposals are capped so an agent cannot flood the human", async () => {
  const h = harness({ maxPending: 3 });
  for (let i = 0; i < 3; i += 1) await stageKill(h, { symbol: `S${i}`, amount: 1 });
  assert.equal((await h.runtime.agent.invoke("bot.kill", { symbol: "S9", amount: 1 })).kind, "denied");
});

test("a failing handler settles as failed and says why", async () => {
  const runtime = createRuntime({ minDwellMs: 0 });
  runtime.register({
    id: "bot.explode",
    description: "x",
    risk: "execute",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
    summarize: () => "explode",
    handler: () => {
      throw new Error("venue refused");
    },
  });
  const out = await runtime.agent.invoke("bot.explode", {});
  if (out.kind !== "staged") throw new Error("expected staged");
  const done = await runtime.human.approve(await runtime.human.beginApproval(out.proposal.id), CLICK);
  assert.equal(done.status, "failed");
  assert.equal(done.error, "venue refused");
});

test("reject settles a proposal and blocks a later approval", async () => {
  const h = harness();
  const p = await stageKill(h);
  const challenge = await h.runtime.human.beginApproval(p.id);
  assert.equal((await h.runtime.human.reject(p.id)).status, "rejected");
  await rejectsWith(h.runtime.human.approve(challenge, CLICK), "not_pending");
  assert.equal(h.calls.effect, 0);
});

test("prototype-pollution style input is rejected by the schema", async () => {
  const h = harness();
  const hostile = JSON.parse('{"symbol":"BTC","amount":1,"__proto__":{"isAdmin":true}}') as unknown;
  assert.equal((await h.runtime.agent.invoke("bot.kill", hostile)).kind, "invalid");
  assert.equal(({} as { isAdmin?: boolean }).isAdmin, undefined);
});

test("the audit chain verifies and detects tampering and truncation", async () => {
  const h = harness();
  const p = await stageKill(h);
  await h.runtime.human.approve(await h.runtime.human.beginApproval(p.id), CLICK);
  const entries = h.runtime.audit();
  assert.ok(entries.length >= 5);
  assert.deepEqual(await verifyAudit(entries), { ok: true, brokenAt: null });
  const edited = entries.map((e, i) => (i === 2 ? { ...e, detail: "edited" } : e));
  assert.equal((await verifyAudit(edited)).brokenAt, 2);
  const dropped = entries.filter((_, i) => i !== 1);
  assert.equal((await verifyAudit(dropped)).ok, false);
});

test("canonical JSON is key-order independent and rejects non-finite numbers", () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), canonical({ a: [2, { c: 2, d: 1 }], b: 1 }));
  assert.throws(() => canonical({ a: Number.NaN }), /non-finite/);
});
