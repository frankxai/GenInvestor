import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { VenueError, coinbaseFromEnv, createCoinbaseAdapter, signJwt } from "../src/coinbase.ts";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = privateKey.export({ type: "sec1", format: "pem" }).toString();
const KEY = ["organizations", "test-org", "keys", "test-key"].join("/");
const NOW = Date.UTC(2026, 11, 21);

const page = (accounts: unknown[], next?: string) => ({ accounts, has_next: next !== undefined, ...(next ? { cursor: next } : {}) });
const acct = (currency: string, value: string, hold = "0") => ({ currency, active: true, available_balance: { value, currency }, hold: { value: hold, currency } });

function fake(pages: unknown[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  let i = 0;
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(pages[i++]), { status: 200 });
  }) as typeof fetch;
  return { f, calls };
}

test("the JWT carries the documented claims and verifies against the public key", () => {
  const jwt = signJwt({ keyName: KEY, privateKeyPem: pem }, "GET api.coinbase.com/api/v3/brokerage/accounts", NOW);
  const [h, c, s] = jwt.split(".") as [string, string, string];
  const header = JSON.parse(Buffer.from(h, "base64url").toString());
  const claims = JSON.parse(Buffer.from(c, "base64url").toString());
  assert.deepEqual([header.alg, header.kid, header.nonce.length], ["ES256", KEY, 32]);
  assert.deepEqual([claims.iss, claims.sub, claims.uri, claims.exp - claims.nbf], ["cdp", KEY, "GET api.coinbase.com/api/v3/brokerage/accounts", 120]);
  const ok = verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
  assert.equal(ok, true);
});

test("balances page through the cursor, add holds and skip empty or inactive accounts", async () => {
  const { f, calls } = fake([page([acct("BTC", "0.5", "0.1"), acct("USD", "0")], "c2"), page([acct("ETH", "2"), { ...acct("DOGE", "9"), active: false }])]);
  const out = await createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: f, now: () => NOW }).getBalances();
  assert.deepEqual(out, [{ currency: "BTC", amount: 0.6 }, { currency: "ETH", amount: 2 }]);
  assert.equal(calls.length, 2);
  assert.match(calls[1]?.url ?? "", /cursor=c2/);
});

test("every request is a GET to the pinned host with a bearer token", async () => {
  const { f, calls } = fake([page([acct("BTC", "1")])]);
  await createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: f, now: () => NOW }).getBalances();
  const call = calls[0];
  assert.equal(call?.init?.method, "GET");
  assert.equal(call?.init?.body, undefined);
  assert.match(call?.url ?? "", /^https:\/\/api\.coinbase\.com\/api\/v3\/brokerage\/accounts\?/);
  assert.match(String((call?.init?.headers as Record<string, string>).Authorization), /^Bearer ey/);
});

test("failures are loud: http error, garbage balance, runaway paging, positions", async () => {
  const bad = (async () => new Response("no", { status: 401 })) as typeof fetch;
  await assert.rejects(createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: bad }).getBalances(), (e: VenueError) => e.code === "http_error");
  const nan = fake([page([acct("BTC", "abc")])]);
  await assert.rejects(createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: nan.f }).getBalances(), (e: VenueError) => e.code === "bad_response");
  const loop = (async () => new Response(JSON.stringify(page([], "same")), { status: 200 })) as typeof fetch;
  await assert.rejects(createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: loop }).getBalances(), (e: VenueError) => e.code === "bad_response");
  await assert.rejects(createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem }).getPositions(), (e: VenueError) => e.code === "unsupported");
});

test("missing environment is a clear error and nothing is read from source", () => {
  assert.throws(() => coinbaseFromEnv({}), (e: VenueError) => e.code === "missing_config");
  assert.equal(coinbaseFromEnv({ COINBASE_KEY_NAME: KEY, COINBASE_PRIVATE_KEY: pem }).id, "coinbase");
});

test("redirects are refused so a signed request cannot be bounced to another host", async () => {
  const { f, calls } = fake([page([acct("BTC", "1")])]);
  await createCoinbaseAdapter({ keyName: KEY, privateKeyPem: pem, fetch: f, now: () => NOW }).getBalances();
  assert.equal(calls[0]?.init?.redirect, "error");
});
