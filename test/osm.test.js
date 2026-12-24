import test from "node:test";
import assert from "node:assert/strict";
import { lonLatToTile, tileToLonLat, projectLocal, TILE_METERS, isCardboardSliver, ringExtents, isSkippedBuilding, isUntaggedHeight, estimateUntaggedHeight } from "../src/osm.js";
import { classifyRings } from "@mapbox/vector-tile";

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

test("splits multipolygon building rings into separate footprints", () => {
  const a = [
    { x: 0, y: 0 },
    { x: 0, y: 10 },
    { x: 10, y: 10 },
    { x: 10, y: 0 },
    { x: 0, y: 0 },
  ];
  const b = [
    { x: 20, y: 0 },
    { x: 20, y: 8 },
    { x: 28, y: 8 },
    { x: 28, y: 0 },
    { x: 20, y: 0 },
  ];
  const polygons = classifyRings([a, b]);
  assert.equal(polygons.length, 2);
  assert.equal(polygons[0][0], a);
  assert.equal(polygons[1][0], b);
});

test("treats OpenMapTiles default heights as untagged and skips pancake slabs", () => {
  assert.equal(isUntaggedHeight(0), true);
  assert.equal(isUntaggedHeight(4), true);
  assert.equal(isUntaggedHeight(5), true);
  assert.equal(isUntaggedHeight(12), false);
  assert.equal(isSkippedBuilding({ class: "shed", render_height: 3 }), true);
  assert.equal(isSkippedBuilding({ class: "garage", render_height: 4 }), true);
  assert.equal(isSkippedBuilding({ render_height: 2 }), true);
  assert.equal(isSkippedBuilding({ render_height: 5 }, 20), true);
  assert.equal(isSkippedBuilding({ render_height: 18 }, 80), false);
});

test("raises untagged urban footprints to readable 3D story heights", () => {
  const urban = estimateUntaggedHeight({ area: 120, cx: 12, cy: -8, urban: true });
  const suburb = estimateUntaggedHeight({ area: 90, cx: 4, cy: 6, urban: false });
  assert.ok(urban >= 12 && urban <= 32);
  assert.ok(suburb >= 9 && suburb <= 20);
  assert.ok(urban > suburb - 2);
});
