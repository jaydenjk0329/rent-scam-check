import test from "node:test";
import assert from "node:assert/strict";
import { touchLayers } from "../src/citygeo.js";

const box = (x0, y0, x1, y1, height) => ({ height, rings: [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }]] });

test("buildings sharing a wall never share a layer, and the taller one wins", () => {
  const [annex, tower, twin, far] = touchLayers([box(0, 0, 40, 20, 230), box(0, 0, 40, 60, 259), box(0, 0, 40, 60, 259), box(500, 500, 520, 520, 10)]);
  assert.equal(new Set([annex, tower, twin]).size, 3);
  assert.equal(tower, 0);
  assert.ok(annex > twin);
  assert.equal(far, 0);
});
