import assert from "node:assert/strict";
import { test } from "node:test";
import { cone, corrMatrix, logReturns, maxDrawdown, pearson, rollingVol, stdev } from "../sl-risk-optics/model.ts";

const line = (vs: number[]) => vs.map((v, t) => ({ t, v }));

test("correlation is 1 for the same series, -1 for its mirror, 0 for a flat one", () => {
  const a = [0.01, -0.02, 0.03, 0.01, -0.01];
  assert.ok(Math.abs(pearson(a, a) - 1) < 1e-12);
  assert.ok(Math.abs(pearson(a, a.map((x) => -x)) + 1) < 1e-12);
  assert.equal(pearson(a, [0, 0, 0, 0, 0]), 0);
  assert.equal(pearson([1], [1]), 0);
});

test("the matrix is symmetric with a unit diagonal", () => {
  const { matrix } = corrMatrix({ A: line([100, 101, 99, 103, 104]), B: line([50, 49, 51, 50, 52]) });
  assert.ok(Math.abs((matrix[0]?.[0] ?? 0) - 1) < 1e-12);
  assert.ok(Math.abs((matrix[0]?.[1] ?? 9) - (matrix[1]?.[0] ?? 8)) < 1e-12);
});

test("max drawdown finds the worst peak to trough fall", () => {
  assert.ok(Math.abs(maxDrawdown(line([100, 120, 90, 110])) - -0.25) < 1e-12);
  assert.equal(maxDrawdown(line([1, 2, 3])), 0);
});

test("the cone is ordered, starts at the last value, and widens", () => {
  const c = cone(100, 0.0005, 0.02, 30);
  assert.equal(c.low[0], 100);
  assert.equal(c.high[0], 100);
  for (let t = 1; t <= 30; t++) {
    assert.ok((c.low[t] as number) < (c.mid[t] as number) && (c.mid[t] as number) < (c.high[t] as number));
  }
  assert.ok((c.high[30] as number) - (c.low[30] as number) > (c.high[5] as number) - (c.low[5] as number));
});

test("rolling volatility has one value per full window and returns ignore bad prices", () => {
  assert.equal(rollingVol([0.01, 0.02, -0.01, 0.0, 0.01], 3).length, 3);
  assert.deepEqual(logReturns(line([100, 0, 100])), [0, 0]);
  assert.equal(stdev([1]), 0);
});
