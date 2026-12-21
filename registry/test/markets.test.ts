import assert from "node:assert/strict";
import { test } from "node:test";
import { filterMarkets, mockMarkets, sortMarkets, toCsv, visibleWindow } from "../sl-markets-table/model.ts";

const rows = mockMarkets(500);

test("the mock list is deterministic and shaped", () => {
  assert.deepEqual(mockMarkets(10), mockMarkets(10));
  assert.equal(new Set(rows.map((r) => r.symbol)).size, 500);
});

test("filter matches symbol or name and respects the class", () => {
  const crypto = filterMarkets(rows, "", "crypto");
  assert.ok(crypto.length > 0 && crypto.every((r) => r.klass === "crypto"));
  assert.equal(filterMarkets(rows, "  MOCK ASSET 7 ", "all").every((r) => /mock asset 7/i.test(r.name)), true);
  assert.deepEqual(filterMarkets(rows, "zzzzzz-none", "all"), []);
});

test("sort is stable, ordered and breaks ties by symbol", () => {
  const asc = sortMarkets(rows, "price", "asc");
  assert.ok(asc.every((r, i) => i === 0 || (asc[i - 1] as typeof r).price <= r.price));
  const tied = sortMarkets([{ ...(rows[0] as (typeof rows)[0]), symbol: "B", volume: 1 }, { ...(rows[0] as (typeof rows)[0]), symbol: "A", volume: 1 }], "volume", "desc");
  assert.deepEqual(tied.map((r) => r.symbol), ["A", "B"]);
});

test("csv neutralises formulas and quotes commas and quotes", () => {
  const base = rows[0] as (typeof rows)[0];
  const csv = toCsv([{ ...base, symbol: "=HYPERLINK(1)", name: 'A, "B"' }]);
  assert.match(csv, /^symbol,name,class,price,change24h,volume\n'=HYPERLINK\(1\),"A, ""B""",/);
  assert.equal(toCsv([]), "symbol,name,class,price,change24h,volume");
});

test("the window mounts a few dozen rows, never the whole list, and the spacers add up", () => {
  const w = visibleWindow(100_000, 44 * 5000, 352, 44);
  assert.ok(w.end - w.start < 40);
  assert.equal(w.padTop + (w.end - w.start) * 44 + w.padBottom, 100_000 * 44);
  const top = visibleWindow(100, 0, 352, 44);
  assert.equal(top.start, 0);
  assert.deepEqual(visibleWindow(0, 0, 352, 44), { start: 0, end: 0, padTop: 0, padBottom: 0 });
  assert.equal(visibleWindow(10, 99999, 352, 44).end, 10);
});
