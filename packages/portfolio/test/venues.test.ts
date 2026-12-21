import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { etoroFromEnv, revolutXFromEnv } from "../src/venues.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const env = {
  ETORO_API_KEY: "test", ETORO_USER_KEY: "fixture", ETORO_CREDIT_CURRENCY: "USD",
  REVX_API_KEY: "test", REVX_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString().replaceAll("\n", "\\n"),
};

function check(init?: RequestInit) {
  assert.equal(init?.method, "GET");
  assert.equal(init?.redirect, "error");
  assert.equal(init?.cache, "no-store");
  assert.equal(init?.body, undefined);
  return new Headers(init?.headers);
}

test("eToro reads only account credit with a fresh request ID", async () => {
  const ids = new Set<string>();
  const adapter = etoroFromEnv(env, async (url, init) => {
    assert.equal(url, "https://public-api.etoro.com/api/v1/trading/info/real/pnl");
    const headers = check(init);
    assert.equal(headers.get("x-api-key"), "test");
    assert.equal(headers.get("x-user-key"), "fixture");
    const id = headers.get("x-request-id");
    assert.ok(id);
    ids.add(id);
    return Response.json({ clientPortfolio: { credit: 12.25, unrealizedPnL: 100 } });
  });
  for (let i = 0; i < 2; i++) assert.deepEqual(await adapter.getBalances(), [{ currency: "USD", amount: 12.25 }]);
  assert.equal(ids.size, 2);
});

test("Revolut X signs exactly the documented request and uses total once", async () => {
  const adapter = revolutXFromEnv(env, async (url, init) => {
    assert.equal(url, "https://revx.revolut.com/api/1.0/balances");
    const headers = check(init);
    assert.equal(headers.get("X-Revx-API-Key"), "test");
    assert.equal(headers.get("X-Revx-Timestamp"), "1234567890123");
    assert.ok(verify(null, Buffer.from("1234567890123GET/api/1.0/balances"), publicKey,
      Buffer.from(headers.get("X-Revx-Signature") ?? "", "base64")));
    return Response.json([{ currency: "BTC", available: "1", reserved: "0.5", staked: "1", total: "2.5" }]);
  }, () => 1234567890123);
  assert.deepEqual(await adapter.getBalances(), [{ currency: "BTC", amount: 2.5 }]);
});

for (const factory of [etoroFromEnv, revolutXFromEnv]) {
  test(factory.name + " requires config and declines unpriced positions", async () => {
    assert.throws(() => factory({}), { code: "missing_config" });
    await assert.rejects(factory(env, async () => assert.fail()).getPositions(), { code: "unsupported" });
  });
  test(factory.name + " rejects HTTP errors and malformed data", async () => {
    await assert.rejects(factory(env, async () => new Response(null, { status: 429 })).getBalances(), { code: "http_error" });
    for (const data of [null, {}, { clientPortfolio: { credit: "0" } }, [{ currency: "BTC", total: "" }],
      Array(2).fill({ currency: "USD", total: "2" })]) {
      await assert.rejects(factory(env, async () => Response.json(data)).getBalances(), { code: "bad_response" });
    }
  });
}
