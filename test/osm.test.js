import test from "node:test";
import assert from "node:assert/strict";
import { lonLatToTile, tileToLonLat, projectLocal, TILE_METERS } from "../src/osm.js";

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
