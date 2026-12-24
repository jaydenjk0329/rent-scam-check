import { VectorTile, classifyRings } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

export const TILE_METERS = 2400;
export const BOARD_HALF = TILE_METERS / 2;
const FETCH_METERS = 2400;
const PLINTH_LIMIT = 0.992;
const CLIP_HALF_SCALE = 0.996;
const MIN_AREA_M2 = 22;
const MIN_WIDTH_M = 2.5;
const SIMPLIFY_M = 0.5;
const BUILDING_BUDGET = 3200;
const SPARSE_BUILDINGS = 60;
const CACHE_PREFIX = "rent-osm-v16:";
const UNTAGGED_HEIGHT_M = 5;
const MIN_REAL_HEIGHT_M = 3;
const SKIP_BUILDING = new Set(["roof", "shed", "garage", "garages", "carport", "hut", "kiosk", "greenhouse", "ruins", "service", "cabin"]);
const SKIP_BRIDGE = new Set(["yes", "true", "bridge", "viaduct", "boardwalk"]);

export const ICONIC = {
  tokyo: { lat: 35.6895, lon: 139.6917 },
  austin: { lat: 30.2672, lon: -97.7431 },
  paris: { lat: 48.8606, lon: 2.3376 },
};

const CITY_CENTERS = {
  "las vegas|nv": { lat: 36.1135, lon: -115.1725 },
  "new york|ny": { lat: 40.7085, lon: -74.0085 },
  "san francisco|ca": { lat: 37.7946, lon: -122.3999 },
  "los angeles|ca": { lat: 34.0505, lon: -118.2525 },
  chicago: { lat: 41.8781, lon: -87.6298 },
  "chicago|il": { lat: 41.8781, lon: -87.6298 },
  miami: { lat: 25.7617, lon: -80.1918 },
  "miami|fl": { lat: 25.7617, lon: -80.1918 },
  seattle: { lat: 47.6062, lon: -122.3321 },
  "seattle|wa": { lat: 47.6062, lon: -122.3321 },
  boston: { lat: 42.3503, lon: -71.081 },
  "boston|ma": { lat: 42.3503, lon: -71.081 },
  austin: { lat: 30.2672, lon: -97.7431 },
  "austin|tx": { lat: 30.2672, lon: -97.7431 },
};

const TILEJSON_URL = "https://tiles.openfreemap.org/planet";
const memory = new Map();
const inflight = new Map();
const photonCache = new Map();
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

function ringHitsBoard(ring, half) {
  for (const pt of ring) {
    if (Math.abs(pt.x) <= half && Math.abs(pt.y) <= half) return true;
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of ring) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return minX <= half && maxX >= -half && minY <= half && maxY >= -half;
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

function ringArea(ring) {
  let area = 0;
  const n = ring.length - (samePoint(ring[0], ring[ring.length - 1]) ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

export function ringExtents(ring) {
  const n = ring.length - (samePoint(ring[0], ring[ring.length - 1]) ? 1 : 0);
  let minW = Infinity;
  let maxW = 0;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = -dy / len;
    const ny = dx / len;
    let minP = Infinity;
    let maxP = -Infinity;
    for (let j = 0; j < n; j++) {
      const p = ring[j].x * nx + ring[j].y * ny;
      if (p < minP) minP = p;
      if (p > maxP) maxP = p;
    }
    const width = maxP - minP;
    if (width < minW) minW = width;
    if (width > maxW) maxW = width;
  }
  if (!Number.isFinite(minW)) return { min: 0, max: 0 };
  return { min: minW, max: maxW };
}

export function isUntaggedHeight(height) {
  return !(Number(height) > UNTAGGED_HEIGHT_M);
}

export function isSkippedBuilding(properties = {}, area = Infinity) {
  const klass = String(properties.class || properties.type || properties.building || "").toLowerCase();
  if (SKIP_BUILDING.has(klass)) return true;
  const height = Number(properties.render_height);
  if (Number.isFinite(height) && height > 0 && height < MIN_REAL_HEIGHT_M) return true;
  if (isUntaggedHeight(height) && area < 36) return true;
  if (isElevatedSpan(properties, null, area)) return true;
  return false;
}

export function isElevatedSpan(properties = {}, ring = null, area = Infinity) {
  const bridge = String(properties.bridge || properties.brunnel || "").toLowerCase();
  if (SKIP_BRIDGE.has(bridge)) return true;
  const layer = Number(properties.layer);
  if (Number.isFinite(layer) && layer > 0) return true;
  const minH = Number(properties.render_min_height ?? properties.min_height) || 0;
  if (!(minH > 0)) return false;
  const height = Number(properties.render_height ?? properties.height) || 0;
  if (height > 0 && height - minH < MIN_REAL_HEIGHT_M) return true;
  if (ring?.length) {
    const { min, max } = ringExtents(ring);
    if (min < 8) return true;
    if (min < 12 && max / Math.max(min, 1e-6) > 3.5) return true;
    if (isCardboardSliver(ring)) return true;
  } else if (area < 80) {
    return true;
  }
  return false;
}

export function estimateUntaggedHeight({ area = 80, cx = 0, cy = 0, urban = true, neighborhood = 0 } = {}) {
  const lo = urban ? 14 : 10;
  const hi = urban ? 28 : 18;
  const floor = urban ? 12 : 9;
  const jitter = hash01(cx, cy);
  let guess = lo + jitter * (hi - lo);
  if (neighborhood > 0) guess = 0.42 * guess + 0.58 * clamp(neighborhood, lo, hi + 4);
  guess += clamp(Math.sqrt(Math.max(area, 1)) * 0.07, 0, 3.5);
  return clamp(guess, floor, urban ? 32 : 20);
}

export function isCardboardSliver(ring) {
  const { min, max } = ringExtents(ring);
  if (min < MIN_WIDTH_M) return true;
  return min < 3.2 && max / Math.max(min, 1e-6) > 8;
}

function simplifyRing(ring, tolerance) {
  if (ring.length < 4) return ring;
  const closed = samePoint(ring[0], ring[ring.length - 1]);
  const pts = closed ? ring.slice(0, -1) : ring.slice();
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const dist = Math.abs((cur.x - prev.x) * dy - (cur.y - prev.y) * dx) / len;
    if (dist >= tolerance || out.length === 0) out.push(cur);
  }
  if (out.length < 3) return ring;
  out.push({ ...out[0] });
  return out;
}

function toBoard(pt, half) {
  return { x: pt.x / half, y: pt.y / half };
}

function vertexOutsidePlinth(ring, half) {
  for (const pt of ring) {
    const n = toBoard(pt, half);
    if (Math.abs(n.x) > PLINTH_LIMIT || Math.abs(n.y) > PLINTH_LIMIT) return true;
  }
  return false;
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
  motorway: 16,
  trunk: 13,
  primary: 11,
  secondary: 9,
  tertiary: 7.5,
  minor: 6,
  street: 6,
  residential: 6,
  service: 4,
};

const PARK_LANDUSE = new Set(["park", "grass", "wood", "forest", "garden", "recreation_ground", "village_green", "cemetery", "pitch"]);
const PARK_COVER = new Set(["grass", "wood", "forest", "scrub"]);
const PARK_LAYER = new Set(["park", "garden", "playground", "wood", "forest", "zoo"]);
const GROVE_LANDUSE = new Set(["park", "garden", "wood", "forest"]);
const GROVE_COVER = new Set(["wood", "forest"]);
const GROVE_PARK = new Set(["park", "garden", "wood", "forest"]);

function hash01(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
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
      const extent = feature.extent || 4096;
      const rawHeight = Number(feature.properties.render_height);
      const minHeight = Number(feature.properties.render_min_height) || 0;
      if (isSkippedBuilding(feature.properties)) continue;
      for (const polygon of classifyRings(geom)) {
        if (!polygon.length) continue;
        const rawCentroid = centroid(polygon[0]);
        if (rawCentroid.x < 0 || rawCentroid.x > extent || rawCentroid.y < 0 || rawCentroid.y > extent) continue;
        const rings = polygon.map((ring) => simplifyRing(ringToLocal(ring, z, x, y, extent, originLat, originLon), SIMPLIFY_M));
        if (!rings.length) continue;
        if (!ringHitsBoard(rings[0], half + 40)) continue;
        const area = ringArea(rings[0]);
        if (area < MIN_AREA_M2 || isCardboardSliver(rings[0]) || isSkippedBuilding(feature.properties, area) || isElevatedSpan(feature.properties, rings[0], area)) continue;
        const c = centroid(rings[0]);
        bag.buildings.push({
          rings,
          rawHeight: Number.isFinite(rawHeight) ? rawHeight : 0,
          height: Number.isFinite(rawHeight) ? rawHeight : 0,
          minHeight: Math.max(0, minHeight),
          area,
          cx: c.x,
          cy: c.y,
        });
      }
    }
  }

  const water = tile.layers.water;
  if (water) {
    for (let i = 0; i < water.length; i++) {
      const feature = water.feature(i);
      if (feature.type !== 3) continue;
      const geom = feature.loadGeometry();
      const extent = feature.extent || 4096;
      for (const polygon of classifyRings(geom)) {
        if (!polygon.length) continue;
        bag.water.push(ringToLocal(polygon[0], z, x, y, extent, originLat, originLon));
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
          width: feature.properties.class === "river" ? 22 : 10,
        });
      }
    }
  }

  const addPark = (feature, woods = false, grove = false) => {
    if (feature.type !== 3) return;
    const geom = feature.loadGeometry();
    const extent = feature.extent || 4096;
    for (const polygon of classifyRings(geom)) {
      if (!polygon.length) continue;
      const local = ringToLocal(polygon[0], z, x, y, extent, originLat, originLon);
      bag.parks.push(local);
      if (woods) bag.woods.push(local);
      if (grove || woods) bag.groves.push(local);
    }
  };

  const park = tile.layers.park;
  if (park) {
    for (let i = 0; i < park.length; i++) {
      const feature = park.feature(i);
      const klass = feature.properties.class;
      if (klass && !PARK_LAYER.has(klass)) continue;
      addPark(feature, klass === "wood" || klass === "forest", !klass || GROVE_PARK.has(klass));
    }
  }
  const landuse = tile.layers.landuse;
  if (landuse) {
    for (let i = 0; i < landuse.length; i++) {
      const feature = landuse.feature(i);
      if (PARK_LANDUSE.has(feature.properties.class)) {
        addPark(feature, feature.properties.class === "wood" || feature.properties.class === "forest", GROVE_LANDUSE.has(feature.properties.class));
      }
    }
  }
  const landcover = tile.layers.landcover;
  if (landcover) {
    for (let i = 0; i < landcover.length; i++) {
      const feature = landcover.feature(i);
      if (PARK_COVER.has(feature.properties.class)) {
        addPark(feature, feature.properties.class === "wood" || feature.properties.class === "forest", GROVE_COVER.has(feature.properties.class));
      }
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

function estimateHeights(buildings, half) {
  const cells = Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => []));
  const cellIndex = (v) => clamp(Math.floor(((v / half) + 1) * 6), 0, 11);
  const tagged = [];
  for (const b of buildings) {
    if (!isUntaggedHeight(b.rawHeight) && b.rawHeight < 45 && (b.minHeight || 0) === 0 && b.area > 60) {
      cells[cellIndex(b.cx)][cellIndex(b.cy)].push(b.rawHeight);
      tagged.push(b.rawHeight);
    }
  }
  const tallShare = tagged.length ? tagged.filter((h) => h >= 18).length / tagged.length : 0;
  const urban = tagged.length >= 40 && (tallShare >= 0.22 || tagged.filter((h) => h >= 28).length >= 12);
  const floor = urban ? 12 : 9;
  for (const b of buildings) {
    b.minHeight = 0;
    if (!isUntaggedHeight(b.rawHeight)) {
      b.height = Math.max(b.rawHeight, floor);
      continue;
    }
    const measured = cells[cellIndex(b.cx)][cellIndex(b.cy)];
    const neighborhood = measured.length > 4 ? measured.reduce((s, n) => s + n, 0) / measured.length : 0;
    b.height = estimateUntaggedHeight({ area: b.area, cx: b.cx, cy: b.cy, urban, neighborhood });
  }
}

function clipBuilding(building, half) {
  const clipHalf = half * CLIP_HALF_SCALE;
  const rings = [];
  for (let i = 0; i < building.rings.length; i++) {
    const clipped = clipRingToSquare(building.rings[i], clipHalf);
    if (clipped.length < 4) {
      if (i === 0) return null;
      continue;
    }
    if (i > 0 && ringArea(clipped) < 30) continue;
    rings.push(clipped);
  }
  if (!rings.length || ringArea(rings[0]) < MIN_AREA_M2 || isCardboardSliver(rings[0])) return null;
  const c = centroid(rings[0]);
  return {
    rings,
    rawHeight: building.rawHeight,
    height: building.height,
    minHeight: building.minHeight,
    area: ringArea(rings[0]),
    cx: c.x,
    cy: c.y,
  };
}

function takeBuildings(buildings, half, budget) {
  if (buildings.length <= budget) return buildings;
  const cells = 12;
  const buckets = Array.from({ length: cells * cells }, () => []);
  for (const building of buildings) {
    const ix = clamp(Math.floor(((building.cx / half) + 1) * 0.5 * cells), 0, cells - 1);
    const iy = clamp(Math.floor(((building.cy / half) + 1) * 0.5 * cells), 0, cells - 1);
    buckets[iy * cells + ix].push(building);
  }
  for (const bucket of buckets) bucket.sort((a, b) => b.area - a.area || b.height - a.height);
  const kept = [];
  let rank = 0;
  let added = true;
  while (kept.length < budget && added) {
    added = false;
    for (const bucket of buckets) {
      if (rank >= bucket.length) continue;
      kept.push(bucket[rank]);
      added = true;
      if (kept.length >= budget) break;
    }
    rank += 1;
  }
  return kept;
}

/**
 * Many suburbs have every street mapped but few houses. Where residential streets are
 * dense and nothing is recorded beside them, sketch plain homes along the kerb.
 * The result carries a count so the page can say so.
 */
export function sketchHomes({ roads, buildings, water = [], parks = [], half, limit = 1200 }) {
  const CELL = 24;
  const key = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
  const taken = new Set();
  const occupy = (ring) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of ring) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    for (let x = x0; x <= x1 + CELL; x += CELL) for (let y = y0; y <= y1 + CELL; y += CELL) taken.add(key(Math.min(x, x1), Math.min(y, y1)));
  };
  buildings.forEach((b) => occupy(b.rings[0]));

  const BLOCK = 300;
  const lengths = new Map();
  const walk = (visit) => {
    for (const road of roads) {
      if (road.width !== ROAD_WIDTH.minor) continue;
      let carry = 11;
      for (let i = 1; i < road.line.length; i++) {
        const a = road.line[i - 1];
        const b = road.line[i];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (!len) continue;
        const dx = (b.x - a.x) / len;
        const dy = (b.y - a.y) / len;
        for (; carry < len; carry += 23) visit(a.x + dx * carry, a.y + dy * carry, dx, dy);
        carry -= len;
      }
    }
  };
  const block = (x, y) => `${Math.floor(x / BLOCK)},${Math.floor(y / BLOCK)}`;
  walk((x, y) => lengths.set(block(x, y), (lengths.get(block(x, y)) || 0) + 23));

  const nearRoad = new Set();
  for (const road of roads) {
    for (let i = 1; i < road.line.length; i++) {
      const a = road.line[i - 1];
      const b = road.line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5));
      for (let k = 0; k <= n; k++) nearRoad.add(`${Math.round((a.x + ((b.x - a.x) * k) / n) / 8)},${Math.round((a.y + ((b.y - a.y) * k) / n) / 8)}`);
    }
  }

  const inside = (x, y, ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const p = ring[i];
      const q = ring[j];
      if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) hit = !hit;
    }
    return hit;
  };
  const homes = [];
  walk((x, y, dx, dy) => {
    if ((lengths.get(block(x, y)) || 0) < 420) return;
    for (const side of [-1, 1]) {
      const cx = x - dy * 19 * side;
      const cy = y + dx * 19 * side;
      if (Math.abs(cx) > half * 0.985 || Math.abs(cy) > half * 0.985) continue;
      if (taken.has(key(cx, cy)) || nearRoad.has(`${Math.round(cx / 8)},${Math.round(cy / 8)}`)) continue;
      if ([...water, ...parks].some((ring) => inside(cx, cy, ring))) continue;
      taken.add(key(cx, cy));
      const w = 6.5 + hash01(cx, cy) * 2;
      const d = 5 + hash01(cy, cx) * 1.8;
      const corner = (u, v) => ({ x: cx + dx * u * w - dy * v * d, y: cy + dy * u * w + dx * v * d });
      homes.push({
        rings: [[corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)]],
        height: 9 + hash01(cx + 3, cy) * 2,
        minHeight: 0,
        area: 4 * w * d,
      });
    }
  });
  if (homes.length <= limit) return homes;
  // Too many to draw: thin them evenly, so no part of the neighborhood is left bare.
  return homes
    .map((home) => ({ home, rank: hash01(home.rings[0][0].x, home.rings[0][0].y) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ home }) => home);
}

function cropBag(bag, half) {
  const clipped = [];
  for (const b of bag.buildings) {
    const next = clipBuilding(b, half);
    if (next) clipped.push(next);
  }
  estimateHeights(clipped, half);
  const kept = takeBuildings(clipped, half, BUILDING_BUDGET);
  const homes = sketchHomes({ roads: bag.roads, buildings: clipped, water: bag.water, parks: bag.parks, half, limit: Math.max(0, BUILDING_BUDGET - kept.length) });
  const buildings = [...kept, ...homes].map((b) => ({
    rings: b.rings.map(roundRing),
    height: b.height,
    minHeight: b.minHeight,
    area: b.area,
  }));
  const water = bag.water.map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const parks = bag.parks.map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const woods = (bag.woods || []).map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const groves = (bag.groves || []).map((ring) => clipRingToSquare(ring, half)).filter((ring) => ring.length >= 4).map(roundRing);
  const waterways = bag.waterways
    .map((w) => ({ line: clipLineToSquare(w.line, half), width: w.width }))
    .filter((w) => w.line.length >= 2)
    .map((w) => ({ line: roundRing(w.line), width: w.width }));
  const roads = bag.roads
    .map((r) => ({ line: clipLineToSquare(r.line, half), width: r.width }))
    .filter((r) => r.line.length >= 2)
    .map((r) => ({ line: roundRing(r.line), width: r.width }));
  return { buildings, sketched: homes.length, water, parks, woods, groves, waterways, roads };
}

function serializeBag(model) {
  return {
    lat: model.lat,
    lon: model.lon,
    half: model.half,
    sparse: model.sparse,
    sketched: model.sketched || 0,
    buildings: model.buildings,
    water: model.water,
    waterways: model.waterways,
    parks: model.parks,
    woods: model.woods || [],
    groves: model.groves || [],
    roads: model.roads,
  };
}

function hydrate(model) {
  return {
    lat: model.lat,
    lon: model.lon,
    half: model.half,
    sparse: Boolean(model.sparse),
    sketched: model.sketched || 0,
    buildings: model.buildings.map((b) => ({
      rings: b.rings.map(restoreRing),
      height: b.height,
      minHeight: b.minHeight,
    })),
    water: model.water.map(restoreRing),
    waterways: model.waterways.map((w) => ({ line: restoreRing(w.line), width: w.width })),
    parks: model.parks.map(restoreRing),
    woods: (model.woods || []).map(restoreRing),
    groves: (model.groves || []).map(restoreRing),
    roads: model.roads.map((r) => ({ line: restoreRing(r.line), width: r.width })),
  };
}

export async function loadNeighborhood(lat, lon, { signal, half = BOARD_HALF } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { lat, lon, half, buildings: [], water: [], waterways: [], parks: [], woods: [], groves: [], roads: [], sparse: true };
  }
  const key = cacheKey(lat, lon);
  if (memory.has(key)) return hydrate(memory.get(key));
  const stored = typeof localStorage !== "undefined" ? readLocal(key) : null;
  if (stored?.buildings) {
    memory.set(key, stored);
    return hydrate(stored);
  }

  const tiles = coveringTiles(lat, lon, FETCH_METERS / 2, 14);
  const raw = { lat, lon, half, buildings: [], water: [], waterways: [], parks: [], woods: [], groves: [], roads: [] };
  const loaded = await Promise.all(tiles.map((spec) => fetchTile(spec.z, spec.x, spec.y, signal)));
  loaded.forEach((tile, i) => collectFromTile(tile, tiles[i], lat, lon, half, raw));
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

function cityKey(record) {
  const city = String(record?.city || "").trim().toLowerCase();
  const state = String(record?.state || "").trim().toLowerCase();
  return { city, state, full: state ? `${city}|${state}` : city };
}

async function photonCityCenter(record) {
  const { city, state } = cityKey(record);
  if (!city) return null;
  const q = state ? `${record.city}, ${record.state}` : record.city;
  if (photonCache.has(q)) return photonCache.get(q);
  try {
    const url = `https://photon.komoot.io/api/?limit=1&layer=city&q=${encodeURIComponent(q)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`photon ${res.status}`);
    const json = await res.json();
    const coords = json?.features?.[0]?.geometry?.coordinates;
    const center = coords ? { lat: coords[1], lon: coords[0] } : null;
    photonCache.set(q, center);
    return center;
  } catch {
    photonCache.set(q, null);
    return null;
  }
}

export async function citySkylineCoords(record) {
  const { city, full } = cityKey(record);
  if (CITY_CENTERS[full]) return CITY_CENTERS[full];
  if (CITY_CENTERS[city]) return CITY_CENTERS[city];
  return photonCityCenter(record);
}

/** ZIP centers often land on desert, water or a rail yard. Slide the board toward the homes, at most about a mile. */
async function loadLivedInPart(record, signal) {
  let { lat, lon } = record;
  let model = await loadNeighborhood(lat, lon, { signal });
  for (let i = 0; i < 2; i++) {
    const heart = heartOf(model.buildings);
    if (!heart || Math.hypot(heart.x, heart.y) < 280) break;
    const nextLat = lat + heart.y / 110540;
    const nextLon = lon + heart.x / (111320 * Math.cos((lat * Math.PI) / 180));
    const moved = projectLocal(nextLat, nextLon, record.lat, record.lon);
    if (Math.hypot(moved.x, moved.y) > 1600) break;
    const next = await loadNeighborhood(nextLat, nextLon, { signal });
    if (next.buildings.length < model.buildings.length * 1.1) break;
    model = next;
    lat = nextLat;
    lon = nextLon;
  }
  return model;
}

function heartOf(buildings) {
  if (buildings.length < 10) return null;
  let x = 0;
  let y = 0;
  for (const b of buildings) {
    x += b.rings[0][0].x;
    y += b.rings[0][0].y;
  }
  return { x: (x / buildings.length) * 1.6, y: (y / buildings.length) * 1.6 };
}

export async function loadDioramaModel(tab, record, { signal } = {}) {
  if (tab === "tokyo" || tab === "austin" || tab === "paris") {
    const iconic = ICONIC[tab];
    const model = await loadNeighborhood(iconic.lat, iconic.lon, { signal });
    return { ...model, drawn: tab };
  }
  if (!record || !Number.isFinite(record.lat) || !Number.isFinite(record.lon)) {
    return { lat: 0, lon: 0, half: BOARD_HALF, buildings: [], water: [], waterways: [], parks: [], woods: [], groves: [], roads: [], sparse: true };
  }
  const local = await loadLivedInPart(record, signal);
  // Always draw the ZIP someone typed. Only an almost empty one borrows its town centre, and says so.
  if (local.buildings.length >= SPARSE_BUILDINGS) return { ...local, drawn: "zip" };
  const skyline = await citySkylineCoords(record);
  if (skyline && (Math.abs(skyline.lat - record.lat) > 0.002 || Math.abs(skyline.lon - record.lon) > 0.002)) {
    const cityModel = await loadNeighborhood(skyline.lat, skyline.lon, { signal });
    if (cityModel.buildings.length > local.buildings.length) return { ...cityModel, drawn: "town" };
  }
  return { ...local, drawn: "zip" };
}
