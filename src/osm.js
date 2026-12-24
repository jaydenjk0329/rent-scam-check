import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

export const TILE_METERS = 700;
const FETCH_METERS = 1600;
const MIN_BUILDINGS = 18;
export const ICONIC = {
  tokyo: { lat: 35.658, lon: 139.7016 },
  austin: { lat: 30.2672, lon: -97.7431 },
  paris: { lat: 48.8566, lon: 2.3522 },
};

const TILEJSON_URL = "https://tiles.openfreemap.org/planet";
const CACHE_PREFIX = "rent-osm-v2:";
const memory = new Map();
const inflight = new Map();
let tileTemplate = null;
let tileTemplatePromise = null;

export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: clamp(x, 0, n - 1), y: clamp(y, 0, n - 1) };
}

export function tileToLonLat(z, x, y, px, py, extent) {
  const n = 2 ** z;
  const lon = ((x + px / extent) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n)));
  return { lon, lat: (latRad * 180) / Math.PI };
}

export function projectLocal(lat, lon, originLat, originLon) {
  const mx = (lon - originLon) * 111320 * Math.cos((originLat * Math.PI) / 180);
  const my = (lat - originLat) * 110540;
  return { x: mx, y: my };
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n));
}

function cacheKey(lat, lon) {
  return `${CACHE_PREFIX}${lat.toFixed(4)},${lon.toFixed(4)}`;
}

function readLocal(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private mode: memory cache still helps this session.
  }
}

async function tileUrlTemplate() {
  if (tileTemplate) return tileTemplate;
  if (!tileTemplatePromise) {
    tileTemplatePromise = fetch(TILEJSON_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`tilejson ${res.status}`);
        return res.json();
      })
      .then((json) => {
        const url = json?.tiles?.[0];
        if (!url) throw new Error("tilejson missing tiles");
        tileTemplate = url;
        return url;
      })
      .catch((err) => {
        tileTemplatePromise = null;
        throw err;
      });
  }
  return tileTemplatePromise;
}

async function fetchTile(z, x, y, signal) {
  const key = `${z}/${x}/${y}`;
  if (memory.has(`tile:${key}`)) return memory.get(`tile:${key}`);
  if (inflight.has(key)) return inflight.get(key);
  const pending = (async () => {
    const template = await tileUrlTemplate();
    const url = template.replace("{z}", z).replace("{x}", x).replace("{y}", y);
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`tile ${key} ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const tile = new VectorTile(new PbfReader(buf));
    memory.set(`tile:${key}`, tile);
    return tile;
  })();
  inflight.set(key, pending);
  try {
    return await pending;
  } finally {
    inflight.delete(key);
  }
}

function coveringTiles(lat, lon, half, z = 14) {
  const dLat = half / 110540;
  const dLon = half / (111320 * Math.cos((lat * Math.PI) / 180));
  const corners = [
    lonLatToTile(lon - dLon, lat - dLat, z),
    lonLatToTile(lon + dLon, lat - dLat, z),
    lonLatToTile(lon - dLon, lat + dLat, z),
    lonLatToTile(lon + dLon, lat + dLat, z),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const tiles = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      tiles.push({ z, x, y });
    }
  }
  return tiles;
}

function ringToLocal(ring, z, x, y, extent, originLat, originLon) {
  return ring.map((pt) => {
    const ll = tileToLonLat(z, x, y, pt.x, pt.y, extent);
    return projectLocal(ll.lat, ll.lon, originLat, originLon);
  });
}

function centroid(ring) {
  let x = 0;
  let y = 0;
  const n = Math.max(1, ring.length - (samePoint(ring[0], ring[ring.length - 1]) ? 1 : 0));
  for (let i = 0; i < n; i++) {
    x += ring[i].x;
    y += ring[i].y;
  }
  return { x: x / n, y: y / n };
}

function samePoint(a, b) {
  return a && b && a.x === b.x && a.y === b.y;
}

function insideSquare(pt, half) {
  return Math.abs(pt.x) <= half && Math.abs(pt.y) <= half;
}

function clipRingToSquare(ring, half) {
  if (!ring.length) return [];
  const edges = [
    { inside: (p) => p.x >= -half, intersect: (a, b) => lerpAtX(a, b, -half) },
    { inside: (p) => p.x <= half, intersect: (a, b) => lerpAtX(a, b, half) },
    { inside: (p) => p.y >= -half, intersect: (a, b) => lerpAtY(a, b, -half) },
    { inside: (p) => p.y <= half, intersect: (a, b) => lerpAtY(a, b, half) },
  ];
  let output = ring.slice();
  if (samePoint(output[0], output[output.length - 1])) output = output.slice(0, -1);
  for (const edge of edges) {
    const input = output;
    output = [];
    if (!input.length) break;
    let prev = input[input.length - 1];
    for (const cur of input) {
      const curIn = edge.inside(cur);
      const prevIn = edge.inside(prev);
      if (curIn) {
        if (!prevIn) output.push(edge.intersect(prev, cur));
        output.push(cur);
      } else if (prevIn) {
        output.push(edge.intersect(prev, cur));
      }
      prev = cur;
    }
  }
  if (output.length >= 3) output.push({ ...output[0] });
  return output;
}

function lerpAtX(a, b, x) {
  const t = (x - a.x) / ((b.x - a.x) || 1e-9);
  return { x, y: a.y + (b.y - a.y) * t };
}

function lerpAtY(a, b, y) {
  const t = (y - a.y) / ((b.y - a.y) || 1e-9);
  return { x: a.x + (b.x - a.x) * t, y };
}

function clipLineToSquare(points, half) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const clipped = clipSegment(points[i], points[i + 1], half);
    if (!clipped) continue;
    if (!out.length || !samePoint(out[out.length - 1], clipped[0])) out.push(clipped[0]);
    out.push(clipped[1]);
  }
  return out;
}

function clipSegment(a, b, half) {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks = [
    [-dx, a.x + half],
    [dx, half - a.x],
    [-dy, a.y + half],
    [dy, half - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}

function roundRing(ring) {
  return ring.map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
}

function restoreRing(ring) {
  return ring.map(([x, y]) => ({ x, y }));
}

const ROAD_WIDTH = {
  motorway: 14,
  trunk: 12,
  primary: 10,
  secondary: 8.5,
  tertiary: 7,
  minor: 5.5,
  street: 5.5,
  residential: 5.5,
  service: 3.6,
};

const PARK_LANDUSE = new Set(["park", "grass", "wood", "forest", "garden", "recreation_ground", "village_green", "cemetery", "pitch"]);
const PARK_COVER = new Set(["grass", "wood", "forest", "scrub"]);

function shiftRing(ring, dx, dy) {
  return ring.map((p) => ({ x: p.x - dx, y: p.y - dy }));
}

function collectFromTile(tile, spec, originLat, originLon, half, bag) {
  const { z, x, y } = spec;
  const buildings = tile.layers.building;
  if (buildings) {
    for (let i = 0; i < buildings.length; i++) {
      const feature = buildings.feature(i);
      if (feature.properties.hide_3d) continue;
      const geom = feature.loadGeometry();
      if (!geom.length) continue;
      const rings = geom.map((ring) => ringToLocal(ring, z, x, y, feature.extent, originLat, originLon));
      const c = centroid(rings[0]);
      if (!insideSquare(c, half + 40)) continue;
      const height = Number(feature.properties.render_height) || 10;
      const minHeight = Number(feature.properties.render_min_height) || 0;
      bag.buildings.push({
        rings,
        height: Math.max(4, height),
        minHeight: Math.max(0, minHeight),
        cx: c.x,
        cy: c.y,
      });
    }
  }

  const water = tile.layers.water;
  if (water) {
    for (let i = 0; i < water.length; i++) {
      const feature = water.feature(i);
      if (feature.type !== 3) continue;
      const geom = feature.loadGeometry();
      for (const ring of geom) {
        bag.water.push(ringToLocal(ring, z, x, y, feature.extent, originLat, originLon));
      }
    }
  }

  const waterway = tile.layers.waterway;
  if (waterway) {
    for (let i = 0; i < waterway.length; i++) {
      const feature = waterway.feature(i);
      if (feature.type !== 2) continue;
      const geom = feature.loadGeometry();
      for (const line of geom) {
        bag.waterways.push({
          line: ringToLocal(line, z, x, y, feature.extent, originLat, originLon),
          width: feature.properties.class === "river" ? 18 : 8,
        });
      }
    }
  }

  const addPark = (feature) => {
    if (feature.type !== 3) return;
    const geom = feature.loadGeometry();
    for (const ring of geom) {
      bag.parks.push(ringToLocal(ring, z, x, y, feature.extent, originLat, originLon));
    }
  };

  const park = tile.layers.park;
  if (park) {
    for (let i = 0; i < park.length; i++) addPark(park.feature(i));
  }
  const landuse = tile.layers.landuse;
  if (landuse) {
    for (let i = 0; i < landuse.length; i++) {
      const feature = landuse.feature(i);
      if (PARK_LANDUSE.has(feature.properties.class)) addPark(feature);
    }
  }
  const landcover = tile.layers.landcover;
  if (landcover) {
    for (let i = 0; i < landcover.length; i++) {
      const feature = landcover.feature(i);
      if (PARK_COVER.has(feature.properties.class)) addPark(feature);
    }
  }

  const roads = tile.layers.transportation;
  if (roads) {
    for (let i = 0; i < roads.length; i++) {
      const feature = roads.feature(i);
      if (feature.type !== 2) continue;
      const klass = feature.properties.class;
      const width = ROAD_WIDTH[klass];
      if (!width) continue;
      const geom = feature.loadGeometry();
      for (const line of geom) {
        bag.roads.push({
          line: ringToLocal(line, z, x, y, feature.extent, originLat, originLon),
          width,
        });
      }
    }
  }
}

function cropBag(bag, half) {
  const buildings = [];
  for (const b of bag.buildings) {
    if (!insideSquare({ x: b.cx, y: b.cy }, half + 8)) continue;
    buildings.push({
      rings: b.rings.map(roundRing),
      height: b.height,
      minHeight: b.minHeight,
    });
  }
  const water = bag.water.map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const parks = bag.parks.map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const waterways = bag.waterways
    .map((w) => ({ line: clipLineToSquare(w.line, half), width: w.width }))
    .filter((w) => w.line.length >= 2)
    .map((w) => ({ line: roundRing(w.line), width: w.width }));
  const roads = bag.roads
    .map((r) => ({ line: clipLineToSquare(r.line, half), width: r.width }))
    .filter((r) => r.line.length >= 2)
    .map((r) => ({ line: roundRing(r.line), width: r.width }));
  return { buildings, water, parks, waterways, roads };
}

function recenterIfSparse(bag, half) {
  const inTile = bag.buildings.filter((b) => insideSquare({ x: b.cx, y: b.cy }, half));
  if (inTile.length >= MIN_BUILDINGS || bag.buildings.length < 8) return bag;
  let best = bag.buildings[0];
  let bestCount = -1;
  for (const candidate of bag.buildings) {
    let count = 0;
    for (const other of bag.buildings) {
      if (Math.abs(other.cx - candidate.cx) <= half && Math.abs(other.cy - candidate.cy) <= half) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = candidate;
    }
  }
  const dx = best.cx;
  const dy = best.cy;
  bag.buildings = bag.buildings.map((b) => ({
    ...b,
    rings: b.rings.map((ring) => shiftRing(ring, dx, dy)),
    cx: b.cx - dx,
    cy: b.cy - dy,
  }));
  bag.water = bag.water.map((ring) => shiftRing(ring, dx, dy));
  bag.parks = bag.parks.map((ring) => shiftRing(ring, dx, dy));
  bag.waterways = bag.waterways.map((w) => ({ ...w, line: shiftRing(w.line, dx, dy) }));
  bag.roads = bag.roads.map((r) => ({ ...r, line: shiftRing(r.line, dx, dy) }));
  return bag;
}

function serializeBag(model) {
  return {
    lat: model.lat,
    lon: model.lon,
    half: model.half,
    sparse: model.sparse,
    buildings: model.buildings,
    water: model.water,
    waterways: model.waterways,
    parks: model.parks,
    roads: model.roads,
  };
}

function hydrate(model) {
  return {
    lat: model.lat,
    lon: model.lon,
    half: model.half,
    sparse: Boolean(model.sparse),
    buildings: model.buildings.map((b) => ({
      rings: b.rings.map(restoreRing),
      height: b.height,
      minHeight: b.minHeight,
    })),
    water: model.water.map(restoreRing),
    waterways: model.waterways.map((w) => ({ line: restoreRing(w.line), width: w.width })),
    parks: model.parks.map(restoreRing),
    roads: model.roads.map((r) => ({ line: restoreRing(r.line), width: r.width })),
  };
}

export async function loadNeighborhood(lat, lon, { signal, half = TILE_METERS / 2 } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { lat, lon, half, buildings: [], water: [], waterways: [], parks: [], roads: [], sparse: true };
  }
  const key = cacheKey(lat, lon);
  if (memory.has(key)) return hydrate(memory.get(key));
  const stored = typeof localStorage !== "undefined" ? readLocal(key) : null;
  if (stored?.buildings) {
    memory.set(key, stored);
    return hydrate(stored);
  }

  const tiles = coveringTiles(lat, lon, FETCH_METERS / 2, 14);
  const raw = { lat, lon, half, buildings: [], water: [], waterways: [], parks: [], roads: [] };
  const loaded = await Promise.all(tiles.map((spec) => fetchTile(spec.z, spec.x, spec.y, signal)));
  loaded.forEach((tile, i) => collectFromTile(tile, tiles[i], lat, lon, FETCH_METERS / 2, raw));
  recenterIfSparse(raw, half);
  const cropped = cropBag(raw, half);
  const bag = serializeBag({
    lat,
    lon,
    half,
    sparse: cropped.buildings.length < 10,
    ...cropped,
  });
  memory.set(key, bag);
  writeLocal(key, bag);
  return hydrate(bag);
}

export function coordsForTab(tab, record) {
  if (tab === "tokyo" || tab === "austin" || tab === "paris") return ICONIC[tab];
  if (record && Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
    return { lat: record.lat, lon: record.lon };
  }
  return null;
}
