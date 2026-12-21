import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "../src/reconcile.ts";
import { buildSnapshot } from "../src/context.ts";
import { createMockPortfolioAdapter, createMockBotDesk } from "../src/adapters.ts";

const record = (amount: string, currency = "EUR") => ({ account: "demo", asOfMs: 100, balances: [{ currency, amount }] });
const book = record("1.00");
test("compare exact decimals even below floating point precision", () => {
  assert.equal(reconcile(book, record("1"), 100, 1).status, "Matched");
  const result = reconcile(book, record("1.000000000000000001"), 100, 1);
  assert.equal(result.status, "Difference found");
  assert.equal(result.rows[0]?.delta, "-0.000000000000000001");
  assert.equal(reconcile(book, record("-0.125"), 100, 1).rows[0]?.delta, "1.125");
});
test("missing and empty statements never imply a zero balance", () => {
  const empty = { ...book, balances: [] };
  assert.equal(reconcile(empty, empty, 100, 1).status, "Incomplete");
  const result = reconcile(book, record("1", "USD"), 100, 1);
  assert.equal(result.status, "Incomplete");
  assert.deepEqual(result.rows.map((r) => r.delta), [null, null]);
});
test("reject duplicate currencies, ambiguous values and different accounts", () => {
  for (const bad of ["", " ", "1e2", "0x1", "NaN", "1.1234567890123456789"])
    assert.throws(() => reconcile(book, record(bad), 100, 1));
  assert.throws(() => reconcile(book, { ...book, account: "other" }, 100, 1));
  assert.throws(() => reconcile(book, { ...book, balances: book.balances.concat(book.balances) }, 100, 1));
});
test("future, stale or invalid timestamps cannot pass", () => {
  for (const asOfMs of [98, 101])
    assert.equal(reconcile(book, { ...book, asOfMs }, 100, 1).status, "Check timestamps");
  assert.throws(() => reconcile(book, book, NaN, 1));
});
test("non-demo cash needs EUR conversion before snapshot valuation", async () => {
  const portfolio = { ...createMockPortfolioAdapter(), id: "external" };
  await assert.rejects(buildSnapshot({ portfolio, bots: createMockBotDesk(), now: () => new Date(), pendingProposals: () => 0 }), /EUR/);
});

test("the pre-rendered demo agrees with the asynchronous book", async () => {
  const { mockOpeningValue } = await import("../src/adapters.ts");
  const snapshot = await buildSnapshot({ portfolio: createMockPortfolioAdapter(), bots: createMockBotDesk(),
    now: () => new Date(), pendingProposals: () => 0 });
  assert.equal(mockOpeningValue(), snapshot.totalValue);
});
