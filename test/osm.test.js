import test from "node:test";
import assert from "node:assert/strict";
import { lonLatToTile, tileToLonLat, projectLocal, TILE_METERS, isCardboardSliver, ringExtents, isSkippedBuilding, isUntaggedHeight, estimateUntaggedHeight, isElevatedSpan, sketchHomes } from "../src/osm.js";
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

test("skips floating skybridges and keeps grounded tower parts", () => {
  const span = [
    { x: 0, y: 0 },
    { x: 32, y: 0 },
    { x: 32, y: 5.4 },
    { x: 0, y: 5.4 },
    { x: 0, y: 0 },
  ];
  const tower = [
    { x: 0, y: 0 },
    { x: 22, y: 0 },
    { x: 22, y: 16 },
    { x: 0, y: 16 },
    { x: 0, y: 0 },
  ];
  assert.equal(isElevatedSpan({ render_height: 15, render_min_height: 10 }, span, 170), true);
  assert.equal(isElevatedSpan({ render_height: 5, render_min_height: 4 }, tower, 350), true);
  assert.equal(isElevatedSpan({ bridge: "yes", render_height: 12 }, tower, 350), true);
  assert.equal(isElevatedSpan({ layer: 1, render_height: 18 }, tower, 350), true);
  assert.equal(isElevatedSpan({ render_height: 80, render_min_height: 20 }, tower, 350), false);
  assert.equal(isSkippedBuilding({ brunnel: "bridge", render_height: 14 }, 200), true);
});

test("sketches homes only along dense, unmapped residential streets", () => {
  const street = (y) => ({ width: 6, line: [{ x: -290, y }, { x: 290, y }] });
  const grid = [20, 90, 160, 230].map(street);
  const homes = sketchHomes({ roads: grid, buildings: [], half: 1200 });
  assert.ok(homes.length > 60);
  for (const home of homes) for (const p of home.rings[0]) for (const r of grid) assert.ok(Math.abs(p.y - r.line[0].y) > 8);
  assert.equal(sketchHomes({ roads: [street(20)], buildings: [], half: 1200 }).length, 0);
  assert.equal(sketchHomes({ roads: grid.map((r) => ({ ...r, width: 16 })), buildings: [], half: 1200 }).length, 0);
  const lake = [{ x: -400, y: -400 }, { x: 400, y: -400 }, { x: 400, y: 400 }, { x: -400, y: 400 }];
  assert.equal(sketchHomes({ roads: grid, buildings: [], water: [lake], half: 1200 }).length, 0);
});

test("too many homes are thinned evenly instead of leaving one side bare", () => {
  const grid = Array.from({ length: 30 }, (_, i) => ({ width: 6, line: [{ x: -1000, y: -1000 + i * 68 }, { x: 1000, y: -1000 + i * 68 }] }));
  const homes = sketchHomes({ roads: grid, buildings: [], half: 1200, limit: 400 });
  assert.equal(homes.length, 400);
  const north = homes.filter((h) => h.rings[0][0].y > 0).length;
  assert.ok(north > 140 && north < 260, String(north));
});
