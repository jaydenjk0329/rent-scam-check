import test from "node:test";
import assert from "node:assert/strict";
import { lonLatToTile, tileToLonLat, projectLocal, TILE_METERS, isCardboardSliver, ringExtents } from "../src/osm.js";

test("tile math round-trips West Village", () => {
  const lat = 40.7339;
  const lon = -74.0054;
  const tile = lonLatToTile(lon, lat, 14);
  assert.ok(tile.x > 4000 && tile.y > 6000);
  const ll = tileToLonLat(14, tile.x, tile.y, 0, 0, 4096);
  assert.ok(Math.abs(ll.lon - lon) < 0.05);
  const local = projectLocal(lat, lon, lat, lon);
  assert.equal(local.x, 0);
  assert.equal(local.y, 0);
  assert.equal(TILE_METERS, 2400);
});

test("rejects razor-thin OSM footprints that read as cardboard", () => {
  const sliver = [
    { x: 0, y: 0 },
    { x: 18, y: 0 },
    { x: 18, y: 1.4 },
    { x: 0, y: 1.4 },
    { x: 0, y: 0 },
  ];
  const block = [
    { x: 0, y: 0 },
    { x: 16, y: 0 },
    { x: 16, y: 12 },
    { x: 0, y: 12 },
    { x: 0, y: 0 },
  ];
  assert.equal(isCardboardSliver(sliver), true);
  assert.ok(ringExtents(sliver).min < 2.5);
  assert.equal(isCardboardSliver(block), false);
  const ribbon = [
    { x: 0, y: 0 },
    { x: 28, y: 0 },
    { x: 28, y: 3.0 },
    { x: 0, y: 3.0 },
    { x: 0, y: 0 },
  ];
  assert.equal(isCardboardSliver(ribbon), true);
  const wing = [
    { x: 0, y: 0 },
    { x: 22, y: 0 },
    { x: 22, y: 6 },
    { x: 0, y: 6 },
    { x: 0, y: 0 },
  ];
  assert.equal(isCardboardSliver(wing), false);
});
