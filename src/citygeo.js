import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TILE_METERS, isCardboardSliver } from "./osm.js";

export const BOARD = 60;
export const U = BOARD / TILE_METERS;
export const V = U * 1.55;
export const GROUND_Y = 0.22;

export const LOOKS = {
  america: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#6f9458",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#f3e6cf", "#e7c39c", "#d98a68", "#f7efe0", "#dccbb2", "#b9c6bf", "#efd9b8"],
    towers: ["#f4ead8", "#c3d3d6", "#9fb9c2", "#e2b390", "#fbf4e6", "#86a5b0"],
    roofs: ["#cdbfaa", "#a89a88", "#e3d7c3", "#8f8377"],
    tile: ["#b9603f", "#9c5340", "#8d7463"],
    pitch: 0.5,
  },
  desert: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#7d8d58",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#f7e8c8", "#eed4a8", "#e2bd8d", "#fbf2de", "#d9ac7e"],
    towers: ["#f7eedc", "#b3cbd2", "#e6d3b2", "#8cadb8"],
    roofs: ["#dcc39b", "#c6a67e", "#ecdcbc"],
    tile: ["#c08a5c", "#a87750", "#96694a"],
    pitch: 0.28,
  },
  france: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#6f9458",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#faf0da", "#f3e4c8", "#eedcbc", "#fdf6e6", "#e8d3b0"],
    towers: ["#faf0da", "#f3e4c8", "#eedcbc", "#e6d6bc"],
    roofs: ["#8397a5", "#72879a", "#96a8b2"],
    tile: ["#7a8fa0", "#6b8093", "#8ea0ad"],
    pitch: 1,
  },
  east: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#6f9458",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#f7f0e2", "#e4dfd4", "#dccdb8", "#f0dcc2", "#c9d0ca", "#e2b092"],
    towers: ["#fbf5e8", "#dcdad2", "#c0ced2", "#d9c9b2"],
    roofs: ["#bdb6ac", "#9aa09e", "#d6cfc4", "#a3968a"],
    tile: ["#7d8a8c", "#8f9896", "#a08d7e"],
    pitch: 0.35,
  },
  brick: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#6f9458",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#d98a68", "#f3e6cf", "#c8694c", "#f7efe0", "#e9c9a0", "#dfa27c", "#efe0c8"],
    towers: ["#f4ead8", "#c3d3d6", "#9fb9c2", "#e2a988", "#fbf4e6", "#86a5b0"],
    roofs: ["#cdbfaa", "#a89a88", "#e3d7c3", "#8f8377"],
    tile: ["#b9603f", "#9c5340", "#8d7463"],
    pitch: 0.3,
  },
  pastel: {
    ground: "#e9dfcd",
    green: "#93b46a",
    wood: "#6f9458",
    road: "#b8ae9d",
    roadArterial: "#9c9383",
    water: "#3fa7b5",
    waterDeep: "#2f7d8c",
    walls: ["#fbf0da", "#f4cbb4", "#d3e4d6", "#fdf8ec", "#f6dc9a", "#c4dde4", "#eeb096"],
    towers: ["#fbf3e2", "#c4dde4", "#f0e2c8", "#a6c6d0", "#f6d3be"],
    roofs: ["#d9ccb8", "#b9ab99", "#ece1ce"],
    tile: ["#cf7450", "#b9603f", "#a37c66"],
    pitch: 0.42,
  },
};

export function hash2(x, z, s = 0) {
  const n = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function toScene(pt) {
  return { x: pt.x * U, z: -pt.y * U };
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) area += ring[i].x * ring[i + 1].z - ring[i + 1].x * ring[i].z;
  return area / 2;
}

function orientPts(pts) {
  const out = pts.map((p) => ({ x: p.x, z: p.z }));
  if (out.length > 1 && out[0].x === out[out.length - 1].x && out[0].z === out[out.length - 1].z) out.pop();
  if (out.length >= 3 && ringArea([...out, out[0]]) < 0) out.reverse();
  return out;
}

function orient(ring) {
  return orientPts(ring.map(toScene));
}

function pushTri(buf, a, b, c, color, alongA, alongB, alongC, hA, hB, hC, kind, hint) {
  let bb = b;
  let cc = c;
  let alongB2 = alongB;
  let alongC2 = alongC;
  let hB2 = hB;
  let hC2 = hC;
  let n = new THREE.Vector3().subVectors(bb, a).cross(new THREE.Vector3().subVectors(cc, a));
  if (hint && n.dot(hint) < 0) {
    bb = c;
    cc = b;
    alongB2 = alongC;
    alongC2 = alongB;
    hB2 = hC;
    hC2 = hB;
    n = new THREE.Vector3().subVectors(bb, a).cross(new THREE.Vector3().subVectors(cc, a));
  }
  n.normalize();
  for (const [p, along, h] of [[a, alongA, hA], [bb, alongB2, hB2], [cc, alongC2, hC2]]) {
    buf.pos.push(p.x, p.y, p.z);
    buf.nor.push(n.x, n.y, n.z);
    buf.col.push(color.r, color.g, color.b);
    buf.along.push(along);
    buf.height.push(h);
    buf.kind.push(kind);
  }
}

function addWalls(buf, pts, y0, y1, color, outwardSign = 1, kind = 0) {
  if (pts.length < 3 || !(y1 > y0)) return;
  let along = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-6) continue;
    const p0 = new THREE.Vector3(a.x, y0, a.z);
    const p1 = new THREE.Vector3(b.x, y0, b.z);
    const p2 = new THREE.Vector3(b.x, y1, b.z);
    const p3 = new THREE.Vector3(a.x, y1, a.z);
    const outward = new THREE.Vector3((b.z - a.z) * outwardSign, 0, -(b.x - a.x) * outwardSign);
    pushTri(buf, p0, p1, p2, color, along, along + len, along + len, 0, 0, y1 - y0, kind, outward);
    pushTri(buf, p0, p2, p3, color, along, along + len, along, 0, y1 - y0, y1 - y0, kind, outward);
    along += len;
  }
}

function addCap(buf, pts, y, color, kind = 1) {
  const ring = orientPts(pts);
  if (ring.length < 3) return;
  const contour = ring.map((p) => new THREE.Vector2(p.x, p.z));
  let faces = [];
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  for (const [ia, ib, ic] of faces) {
    const a = new THREE.Vector3(ring[ia].x, y, ring[ia].z);
    const b = new THREE.Vector3(ring[ib].x, y, ring[ib].z);
    const c = new THREE.Vector3(ring[ic].x, y, ring[ic].z);
    pushTri(buf, a, b, c, color, 0, 0, 0, y, y, y, kind, new THREE.Vector3(0, 1, 0));
  }
}

function footprintSpan(pts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return Math.max(0.04, Math.min(maxX - minX, maxZ - minZ));
}

function insetRing(pts, amount) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    const e1 = new THREE.Vector2(cur.x - prev.x, cur.z - prev.z).normalize();
    const e2 = new THREE.Vector2(next.x - cur.x, next.z - cur.z).normalize();
    const n1 = new THREE.Vector2(-e1.y, e1.x);
    const n2 = new THREE.Vector2(-e2.y, e2.x);
    const n = n1.add(n2).normalize();
    out.push({ x: cur.x - n.x * amount, z: cur.z - n.y * amount });
  }
  const oriented = orientPts(out);
  const before = Math.abs(ringArea([...pts, pts[0]]));
  const after = Math.abs(ringArea([...oriented, oriented[0]]));
  if (!(after > before * 0.18) || after >= before) return null;
  return oriented;
}

function addRoofPlate(buf, pts, y, thick, color) {
  const ring = orientPts(pts);
  if (ring.length < 3) return;
  addWalls(buf, ring, y, y + thick, color, 1, 1);
  addCap(buf, ring, y + thick, color.clone().multiplyScalar(1.08), 1);
}

function addBox(buf, cx, cz, y, w, d, h, color) {
  const pts = [
    { x: cx - w / 2, z: cz - d / 2 },
    { x: cx + w / 2, z: cz - d / 2 },
    { x: cx + w / 2, z: cz + d / 2 },
    { x: cx - w / 2, z: cz + d / 2 },
  ];
  const ring = orientPts(pts);
  addWalls(buf, ring, y, y + h, color, 1, 1);
  addCap(buf, ring, y + h, color.clone().multiplyScalar(1.1), 1);
}

function addBuilding(buf, building, look) {
  if (isCardboardSliver(building.rings[0])) return;
  const pts = orient(building.rings[0]);
  if (pts.length < 3) return;
  const area = Math.abs(ringArea([...pts, pts[0]])) / (U * U);
  if (!(area > 0)) return;
  const hM = Math.max(9, building.height || 14);
  const tall = hM > 42;
  const wallHex = (tall ? look.towers : look.walls)[Math.floor(hash2(pts[0].x, pts[0].z, 2) * (tall ? look.towers.length : look.walls.length))];
  const wall = new THREE.Color(wallHex).multiplyScalar(0.94 + hash2(pts[0].x, pts[0].z, 4) * 0.12);
  const roofHex = look.roofs[Math.floor(hash2(pts[0].x, pts[0].z, 5) * look.roofs.length)];
  const roof = new THREE.Color(roofHex).multiplyScalar(1.08);
  const y0 = GROUND_Y;
  const y1 = Math.max(y0 + 9 * V, GROUND_Y + hM * V);
  addWalls(buf, pts, y0, y1, wall);
  for (let h = 1; h < building.rings.length; h++) {
    const hole = orient(building.rings[h]).reverse();
    addWalls(buf, hole, y0, y1, wall, -1);
  }
  const roofPts = pts;
  const roofY = y1;
  const small = area < 420 && hM < 16;
  const mid = area < 1500 && hM < 30;
  const r = hash2(pts[0].x, pts[0].z, 8);
  const pitched = look.pitch > 0 && (small ? r < 0.35 + look.pitch * 0.62 : mid && r < look.pitch - 0.25);
  if (pitched) {
    const span = footprintSpan(roofPts);
    const rise = Math.min(span * 0.38, 2.8 * V * 3.2);
    const tile = new THREE.Color(look.tile[Math.floor(r * look.tile.length)]);
    addRoofPlate(buf, roofPts, roofY, 0.04, tile.clone().multiplyScalar(0.92));
    let ring = roofPts;
    for (let s = 0; s < 4; s++) {
      const t = (s + 1) / 4;
      const next = insetRing(ring, span * 0.07);
      if (!next) break;
      ring = next;
      addRoofPlate(buf, ring, roofY + rise * t, 0.035, tile);
    }
  } else {
    const slab = Math.max(0.07, Math.min(5 * V * 0.38, hM * V * 0.28));
    addRoofPlate(buf, roofPts, roofY, slab, roof);
    if (area > 180) {
      const inset = insetRing(roofPts, Math.min(0.05, footprintSpan(roofPts) * 0.1));
      if (inset) addCap(buf, inset, roofY + slab + 0.012, roof.clone().multiplyScalar(0.9), 1);
    }
    if (hM > 36 && area > 220) {
      const boxes = 1 + Math.floor(hash2(pts[0].x, pts[0].z, 11) * 2.4);
      let cx = 0;
      let cz = 0;
      for (const p of roofPts) {
        cx += p.x;
        cz += p.z;
      }
      cx /= roofPts.length;
      cz /= roofPts.length;
      for (let i = 0; i < boxes; i++) {
        const ox = (hash2(pts[0].x, pts[0].z, 12 + i) - 0.5) * Math.sqrt(area) * U * 0.28;
        const oz = (hash2(pts[0].x, pts[0].z, 16 + i) - 0.5) * Math.sqrt(area) * U * 0.28;
        const bw = 0.18 + hash2(pts[0].x, pts[0].z, 20 + i) * 0.22;
        const bd = 0.16 + hash2(pts[0].x, pts[0].z, 24 + i) * 0.2;
        const bh = 0.08 + hash2(pts[0].x, pts[0].z, 28 + i) * 0.12;
        addBox(buf, cx + ox, cz + oz, roofY + slab, bw, bd, bh, roof.clone().multiplyScalar(0.78));
      }
    }
  }
}

function geometryFromBuf(buf) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(buf.nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setAttribute("aAlong", new THREE.Float32BufferAttribute(buf.along, 1));
  geo.setAttribute("aHeight", new THREE.Float32BufferAttribute(buf.height, 1));
  geo.setAttribute("aOrigin", new THREE.Float32BufferAttribute(buf.origin, 3));
  geo.setAttribute("aLayer", new THREE.Float32BufferAttribute(buf.layer, 1));
  geo.setAttribute("aKind", new THREE.Float32BufferAttribute(buf.kind, 1));
  return geo;
}

/**
 * Map data often records a tower and its annex with exactly the same wall. Coplanar walls
 * flicker as the camera moves, so buildings that touch get different layers, taller first,
 * and the shader settles every tie the same way each frame.
 */
export function touchLayers(buildings) {
  const boxes = buildings.map((b, i) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of b.rings[0]) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    return { i, x0: x0 - 0.5, y0: y0 - 0.5, x1: x1 + 0.5, y1: y1 + 0.5 };
  });
  const touching = buildings.map(() => []);
  const sweep = [...boxes].sort((a, b) => a.x0 - b.x0);
  let open = [];
  for (const box of sweep) {
    open = open.filter((o) => o.x1 >= box.x0);
    for (const o of open) {
      if (o.y1 < box.y0 || o.y0 > box.y1) continue;
      touching[o.i].push(box.i);
      touching[box.i].push(o.i);
    }
    open.push(box);
  }
  const layers = new Array(buildings.length).fill(-1);
  const order = boxes.map((b) => b.i).sort((a, b) => buildings[b].height - buildings[a].height || a - b);
  for (const i of order) {
    const used = new Set(touching[i].map((j) => layers[j]));
    let layer = 0;
    while (used.has(layer)) layer += 1;
    layers[i] = layer;
  }
  return layers;
}

export function buildingGeometry(buildings, look) {
  const buf = { pos: [], nor: [], col: [], along: [], height: [], kind: [], origin: [], layer: [] };
  const layers = touchLayers(buildings);
  let peak = 0;
  for (const [index, building] of buildings.entries()) {
    const before = buf.along.length;
    addBuilding(buf, building, look);
    const added = buf.along.length - before;
    if (!added) continue;
    const ring = building.rings[0];
    let cx = 0;
    let cz = 0;
    for (const p of ring) {
      cx += p.x;
      cz -= p.y;
    }
    cx = (cx / ring.length) * U;
    cz = (cz / ring.length) * U;
    const seed = hash2(cx, cz, 31);
    for (let i = 0; i < added; i++) {
      buf.origin.push(cx, cz, seed);
      buf.layer.push(layers[index]);
    }
    peak = Math.max(peak, building.height * V);
  }
  return { geometry: geometryFromBuf(buf), peak, empty: !buf.along.length };
}

export function makeTreeGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.32, 6);
  trunk.translate(0, 0.16, 0);
  parts.push(paintGeo(trunk, "#8a6240"));
  const canopy = [
    [0.5, 0.4, 0.24, "#6c9150"],
    [0.4, 0.3, 0.22, "#88aa5e"],
    [0.28, 0.18, 0.18, "#6c9150"],
    [0.16, 0.05, 0.16, "#88aa5e"],
  ];
  let y = 0.28;
  for (const [rb, rt, h, hex] of canopy) {
    const cone = new THREE.CylinderGeometry(rt, rb, h, 8);
    cone.translate(0, y + h * 0.5, 0);
    parts.push(paintGeo(cone, hex));
    y += h * 0.72;
  }
  return mergeGeometries(parts, false);
}

function paintGeo(geo, hex) {
  const color = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x;
    const yi = ring[i].y;
    const xj = ring[j].x;
    const yj = ring[j].y;
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function ringAreaM(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += ring[j].x * ring[i].y - ring[i].x * ring[j].y;
  }
  return Math.abs(area) * 0.5;
}

function ringBounds(ring) {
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
  return { minX, maxX, minY, maxY };
}

export function treePlacements(model, mobile) {
  const trees = [];
  const limit = mobile ? 260 : 700;
  const groves = [...(model.groves || []), ...(model.parks || []).filter((r) => ringAreaM(r) > 2500)];
  const open = (x, y) => {
    if ((model.water || []).some((ring) => pointInRing(x, y, ring))) return false;
    if (model.buildings.some((b) => pointInRing(x, y, b.rings[0]))) return false;
    return groves.some((ring) => pointInRing(x, y, ring));
  };
  groves.forEach((ring, gi) => {
    if (!ring?.length) return;
    const area = ringAreaM(ring);
    if (area < 80 || trees.length >= limit) return;
    const clusters = Math.max(1, Math.min(mobile ? 10 : 26, Math.round(area / 3200) || 1));
    const box = ringBounds(ring);
    for (let c = 0; c < clusters; c++) {
      let jx = 0;
      let jy = 0;
      let found = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        const sx = box.minX + hash2(gi, c * 17 + attempt, 1) * (box.maxX - box.minX);
        const sy = box.minY + hash2(gi, c * 17 + attempt, 2) * (box.maxY - box.minY);
        if (!open(sx, sy) || !pointInRing(sx, sy, ring)) continue;
        jx = sx;
        jy = sy;
        found = true;
        break;
      }
      if (!found) continue;
      const count = 2 + Math.floor(hash2(jx, jy, 6) * 2);
      for (let k = 0; k < count; k++) {
        const tx = jx + (hash2(jx, jy, 10 + k) - 0.5) * 14;
        const ty = jy + (hash2(jx, jy, 20 + k) - 0.5) * 14;
        if (!open(tx, ty) || !pointInRing(tx, ty, ring)) continue;
        const base = (0.38 + hash2(tx, ty, 4) * 0.16) * 8.4 * 0.33;
        const vary = 0.8 + hash2(tx, ty, 7) * 0.45;
        trees.push({ x: tx, y: ty, s: base * vary, yaw: hash2(tx, ty, 5) * Math.PI * 2 });
      }
    }
  });
  return trees.map((t) => ({ x: t.x * U, z: -t.y * U, s: t.s, yaw: t.yaw }));
}
