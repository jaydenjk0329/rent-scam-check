import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

export const TILE_METERS = 2400;
export const BOARD_HALF = TILE_METERS / 2;
const FETCH_METERS = 2400;
const MIN_SKYLINE_BUILDINGS = 60;
const PLINTH_LIMIT = 0.985;
const MIN_AREA_M2 = 14;
const SIMPLIFY_M = 0.5;

export const ICONIC = {
  tokyo: { lat: 35.6895, lon: 139.6917 },
  austin: { lat: 30.2672, lon: -97.7431 },
  paris: { lat: 48.8606, lon: 2.3376 },
};

const CITY_CENTERS = {
  "las vegas|nv": { lat: 36.1147, lon: -115.1728 },
  "new york|ny": { lat: 40.758, lon: -73.9855 },
  "san francisco|ca": { lat: 37.7946, lon: -122.3999 },
  "los angeles|ca": { lat: 34.0522, lon: -118.2437 },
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
const CACHE_PREFIX = "rent-osm-v3:";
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
      const rawCentroid = centroid(geom[0]);
      if (rawCentroid.x < 0 || rawCentroid.x > extent || rawCentroid.y < 0 || rawCentroid.y > extent) continue;
      const rings = geom
        .map((ring) => simplifyRing(ringToLocal(ring, z, x, y, extent, originLat, originLon), SIMPLIFY_M))
        .filter((ring, idx) => idx === 0 || !vertexOutsidePlinth(ring, half));
      if (!rings.length || vertexOutsidePlinth(rings[0], half)) continue;
      const area = ringArea(rings[0]);
      if (area < MIN_AREA_M2) continue;
      const c = centroid(rings[0]);
      const rawHeight = Number(feature.properties.render_height);
      const minHeight = Number(feature.properties.render_min_height) || 0;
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
          width: feature.properties.class === "river" ? 22 : 10,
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

function estimateHeights(buildings, half) {
  const cells = Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => []));
  const cellIndex = (v) => clamp(Math.floor(((v / half) + 1) * 6), 0, 11);
  for (const b of buildings) {
    if (b.rawHeight > 0 && b.rawHeight !== 5) {
      cells[cellIndex(b.cx)][cellIndex(b.cy)].push(b.rawHeight);
    }
  }
  for (const b of buildings) {
    if (b.rawHeight > 0 && b.rawHeight !== 5) {
      b.height = b.rawHeight;
      continue;
    }
    const areaH = clamp(4.5 + Math.sqrt(b.area) * 0.2, 5, 15);
    const gx = cellIndex(b.cx);
    const gy = cellIndex(b.cy);
    const neighbors = [];
    for (let ix = Math.max(0, gx - 1); ix <= Math.min(11, gx + 1); ix++) {
      for (let iy = Math.max(0, gy - 1); iy <= Math.min(11, gy + 1); iy++) {
        neighbors.push(...cells[ix][iy]);
      }
    }
    const neighborMean = neighbors.length ? neighbors.reduce((s, n) => s + n, 0) / neighbors.length : areaH;
    const jitter = 0.8 + hash01(b.cx, b.cy) * 0.4;
    b.height = (0.35 * areaH + 0.65 * neighborMean) * jitter;
  }
}

function cropBag(bag, half) {
  const buildings = [];
  for (const b of bag.buildings) {
    if (vertexOutsidePlinth(b.rings[0], half)) continue;
    const kept = b.rings.filter((ring, idx) => idx === 0 || !vertexOutsidePlinth(ring, half));
    buildings.push({
      rings: kept.map(roundRing),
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

export async function loadNeighborhood(lat, lon, { signal, half = BOARD_HALF } = {}) {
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
  loaded.forEach((tile, i) => collectFromTile(tile, tiles[i], lat, lon, half, raw));
  estimateHeights(raw.buildings, half);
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

export async function loadDioramaModel(tab, record, { signal } = {}) {
  if (tab === "tokyo" || tab === "austin" || tab === "paris") {
    const iconic = ICONIC[tab];
    return loadNeighborhood(iconic.lat, iconic.lon, { signal });
  }
  if (!record || !Number.isFinite(record.lat) || !Number.isFinite(record.lon)) {
    return { lat: 0, lon: 0, half: BOARD_HALF, buildings: [], water: [], waterways: [], parks: [], roads: [], sparse: true };
  }
  const local = await loadNeighborhood(record.lat, record.lon, { signal });
  if (local.buildings.length >= MIN_SKYLINE_BUILDINGS) return local;
  const skyline = await citySkylineCoords(record);
  if (skyline && (Math.abs(skyline.lat - record.lat) > 0.002 || Math.abs(skyline.lon - record.lon) > 0.002)) {
    const cityModel = await loadNeighborhood(skyline.lat, skyline.lon, { signal });
    if (cityModel.buildings.length >= 10) return cityModel;
  }
  return local;
}

export function coordsForTab(tab, record) {
  if (tab === "tokyo" || tab === "austin" || tab === "paris") return ICONIC[tab];
  if (record && Number.isFinite(record.lat) && Number.isFinite(record.lon)) {
    return { lat: record.lat, lon: record.lon };
  }
  return null;
}
