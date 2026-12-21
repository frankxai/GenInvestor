import assert from "node:assert/strict";
import { test } from "node:test";
import { arcPath, arcs, holdingPath, treemap } from "../sl-allocation-orbit/model.ts";

const S = [
  { key: "a", label: "a", weight: 0.5 },
  { key: "b", label: "b", weight: 0.3 },
  { key: "c", label: "c", weight: 0.2 },
];

test("arcs cover the circle once, in order, whatever the weights sum to", () => {
  const out = arcs(S.map((s) => ({ ...s, weight: s.weight * 7 })), 0);
  assert.ok(Math.abs((out[0]?.a0 ?? 1) - 0) < 1e-9);
  assert.ok(Math.abs((out[2]?.a1 ?? 0) - Math.PI * 2) < 1e-9);
  assert.ok(out.every((a, i) => i === 0 || a.a0 >= (out[i - 1]?.a1 ?? 0)));
  assert.deepEqual(arcs([]), []);
  assert.deepEqual(arcs([{ key: "z", label: "z", weight: 0 }]), []);
});

test("a full-circle arc uses the large-arc flag and a path closes", () => {
  assert.match(arcPath(100, 100, 40, 80, 0, 4), /A80 80 0 1 1/);
  assert.match(arcPath(100, 100, 40, 80, 0, 1), /Z$/);
});

test("the treemap tiles the box exactly and sizes tiles by weight", () => {
  const rects = treemap(S, 300, 200);
  assert.equal(rects.length, 3);
  const area = rects.reduce((s, r) => s + r.w * r.h, 0);
  assert.ok(Math.abs(area - 300 * 200) < 1e-6);
  for (const r of rects) {
    const want = (S.find((s) => s.key === r.key)?.weight ?? 0) * 300 * 200;
    assert.ok(Math.abs(r.w * r.h - want) < 1e-6, `${r.key} area`);
    assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 300 + 1e-9 && r.y + r.h <= 200 + 1e-9);
  }
});

test("zero-weight slices get no tile", () => {
  assert.equal(treemap([{ key: "z", label: "z", weight: 0 }, ...S], 100, 100).length, 3);
});

test("every holding has compatible ring and tile paths, including a full circle", () => {
  for (const input of [S, S.slice(0, 1)]) {
    const rects = treemap(input, 320, 320);
    for (const arc of arcs(input)) {
      const tile = rects.find((r) => r.key === arc.key)!;
      const ring = holdingPath(arc, tile, false);
      const box = holdingPath(arc, tile, true);
      assert.notEqual(ring, box);
      assert.equal(ring.replace(/[^MLZ]/g, ""), box.replace(/[^MLZ]/g, ""));
      assert.doesNotMatch(ring + box, /NaN|Infinity/);
    }
  }
});
