import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TILE_METERS } from "./osm.js";

const STYLES = {
  nyc: {
    wall: ["#8d4a3a", "#6e3b32", "#a45b45", "#4e342c", "#c4b39a"],
    roof: "#2a2422",
    density: 0.92,
    maxH: 9.5,
    minH: 1.6,
    island: "manhattan",
    windowWarm: "#ffd7a1",
    accent: "#f0c27a",
    trees: 0.08,
    mansard: 0,
    balcony: 0.15,
    glass: 0.12,
  },
  tokyo: {
    wall: ["#d9dde3", "#c5ced8", "#eef2f5", "#9aa7b5", "#f4efe6"],
    roof: "#6d7784",
    density: 0.9,
    maxH: 11,
    minH: 2.2,
    island: "grid",
    windowWarm: "#ffe6b0",
    accent: "#7ad7ff",
    trees: 0.04,
    mansard: 0,
    balcony: 0.85,
    glass: 0.45,
  },
    paris: {
    wall: ["#e7d7c3", "#dccbb6", "#f0e4d4", "#cbb79f", "#e4d3bf"],
    roof: "#c5d0da",
    density: 0.9,
    maxH: 7.1,
    minH: 6.2,
    island: "grid",
    windowWarm: "#ffd9a0",
    accent: "#f2c14e",
    trees: 0.1,
    mansard: 1,
    balcony: 0.7,
    glass: 0.05,
  },
  austin: {
    wall: ["#d7c4a3", "#efe6d6", "#c9d5c0", "#b7c7d6", "#f3efe8"],
    roof: "#8d9aa6",
    density: 0.62,
    maxH: 5.2,
    minH: 1.1,
    island: "open",
    windowWarm: "#ffe1b5",
    accent: "#7dcea0",
    trees: 0.55,
    mansard: 0,
    balcony: 0.35,
    glass: 0.55,
  },
  generic: {
    wall: ["#b9a89a", "#8f8178", "#d5c7b8", "#6f675f", "#cbbba8"],
    roof: "#3c3834",
    density: 0.78,
    maxH: 6.5,
    minH: 1.3,
    island: "grid",
    windowWarm: "#ffd7a1",
    accent: "#f0c27a",
    trees: 0.18,
    mansard: 0,
    balcony: 0.2,
    glass: 0.2,
  },
};

function hash2(x, z, s = 0) {
  const n = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function styleForReality(zip, state) {
  if (!zip) return "generic";
  if (zip.startsWith("100") || zip.startsWith("101") || zip.startsWith("102") || zip.startsWith("112") || zip.startsWith("111")) return "nyc";
  if (state === "NY" && zip.startsWith("10")) return "nyc";
  if (zip.startsWith("941")) return "generic";
  if (zip.startsWith("787")) return "austin";
  return "generic";
}

export function createDiorama(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#070b16");
  scene.fog = new THREE.Fog("#070b16", 38, 78);

  const camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 200);
  const cam = { az: 0.78, pol: 0.74, dist: 34, targetAz: 0.78, targetPol: 0.74 };

  const hemi = new THREE.HemisphereLight("#9eb6d4", "#1a140f", 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff1d6", 1.4);
  sun.position.set(12, 22, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 70;
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#7ea0ff", 0.25);
  rim.position.set(-16, 8, -10);
  scene.add(rim);

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(42, 80),
    new THREE.MeshStandardMaterial({
      color: "#14385c",
      roughness: 0.12,
      metalness: 0.82,
      transparent: true,
      opacity: 0.58,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.55;
  water.receiveShadow = true;
  scene.add(water);

  const slab = new THREE.Mesh(
    new THREE.CylinderGeometry(15.4, 15.9, 1.15, 80),
    new THREE.MeshStandardMaterial({ color: "#1c2838", roughness: 0.7, metalness: 0.12 }),
  );
  slab.position.y = -0.42;
  slab.receiveShadow = true;
  slab.castShadow = true;
  scene.add(slab);

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(15.15, 80),
    new THREE.MeshStandardMaterial({ color: "#243140", roughness: 0.9, metalness: 0.04 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.16;
  ground.receiveShadow = true;
  scene.add(ground);

  const city = new THREE.Group();
  scene.add(city);
  const osmRoot = new THREE.Group();
  scene.add(osmRoot);
  const reflection = new THREE.Group();
  reflection.scale.y = -1;
  reflection.position.y = -1.1;
  scene.add(reflection);

  const tileSize = 26;
  const metersToScene = tileSize / TILE_METERS;
  const plinthBase = new THREE.Mesh(
    new THREE.BoxGeometry(tileSize + 2.3, 0.55, tileSize + 2.3),
    new THREE.MeshStandardMaterial({ color: "#121a28", roughness: 0.78, metalness: 0.1 }),
  );
  plinthBase.position.y = -0.92;
  plinthBase.receiveShadow = true;
  plinthBase.castShadow = true;
  plinthBase.visible = false;
  scene.add(plinthBase);
  const squareSlab = new THREE.Mesh(
    new THREE.BoxGeometry(tileSize + 1.15, 1.35, tileSize + 1.15),
    new THREE.MeshStandardMaterial({ color: "#1c2838", roughness: 0.62, metalness: 0.16 }),
  );
  squareSlab.position.y = -0.48;
  squareSlab.receiveShadow = true;
  squareSlab.castShadow = true;
  squareSlab.visible = false;
  scene.add(squareSlab);
  const groundMat = new THREE.MeshStandardMaterial({ color: "#243140", roughness: 0.9, metalness: 0.04 });
  const squareGround = new THREE.Mesh(new THREE.PlaneGeometry(tileSize, tileSize), groundMat);
  squareGround.rotation.x = -Math.PI / 2;
  squareGround.position.y = 0.2;
  squareGround.receiveShadow = true;
  squareGround.visible = false;
  scene.add(squareGround);
  let groundTexture = null;

  const rain = makeRain();
  const snow = makeSnow();
  scene.add(rain.lines);
  scene.add(snow.points);

  const state = {
    weather: "rain",
    time: "night",
    styleKey: "nyc",
    power: 1,
    buildings: [],
    morph: 1,
    from: null,
    to: null,
    dragging: false,
    lastX: 0,
    lastY: 0,
    idle: 0,
    flash: 0,
    source: "procedural",
    osm: { buildings: 0, water: 0, parks: 0, roads: 0 },
    loadId: 0,
  };

  const buildingMat = new THREE.ShaderMaterial({
    uniforms: {
      uNight: { value: 1 },
      uWarm: { value: new THREE.Color("#ffd7a1") },
      uWet: { value: 0.35 },
    },
    vertexShader: `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vColor = instanceColor;
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec3 vLocal;
      uniform float uNight;
      uniform vec3 uWarm;
      uniform float uWet;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      void main() {
        vec3 n = normalize(vNormalW);
        float facade = step(0.45, 1.0 - abs(n.y));
        float along = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
        vec2 grid = vec2(along * 2.6, vWorld.y * 2.15);
        vec2 cell = floor(grid);
        vec2 f = fract(grid);
        float win = step(0.28, f.x) * step(f.x, 0.74) * step(0.32, f.y) * step(f.y, 0.70) * facade;
        float lit = step(mix(0.78, 0.34, uNight), hash(cell + floor(vColor.rg * 20.0)));
        float shade = 0.38 + 0.62 * max(dot(n, normalize(vec3(0.45, 0.85, 0.28))), 0.0);
        vec3 wall = vColor * shade;
        wall *= 1.0 - uWet * 0.16;
        vec3 glow = uWarm * (0.55 + 1.55 * uNight);
        vec3 col = mix(wall, glow, win * lit);
        col = mix(col, wall * 0.55, win * (1.0 - lit));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  let mesh = null;
  let roofMesh = null;
  let treeMesh = null;
  let balconyMesh = null;

  const osmBuildingMat = new THREE.ShaderMaterial({
    uniforms: {
      uNight: { value: 1 },
      uWarm: { value: new THREE.Color("#ffd7a1") },
      uWet: { value: 0.35 },
    },
    vertexShader: `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      uniform float uNight;
      uniform vec3 uWarm;
      uniform float uWet;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      void main() {
        vec3 n = normalize(vNormalW);
        float facade = step(0.45, 1.0 - abs(n.y));
        float along = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
        vec2 grid = vec2(along * 2.6, vWorld.y * 2.15);
        vec2 cell = floor(grid);
        vec2 f = fract(grid);
        float win = step(0.28, f.x) * step(f.x, 0.74) * step(0.32, f.y) * step(f.y, 0.70) * facade;
        float lit = step(mix(0.78, 0.34, uNight), hash(cell + floor(vColor.rg * 20.0)));
        float shade = 0.38 + 0.62 * max(dot(n, normalize(vec3(0.45, 0.85, 0.28))), 0.0);
        vec3 wall = vColor * shade;
        wall *= 1.0 - uWet * 0.16;
        vec3 glow = uWarm * (0.55 + 1.55 * uNight);
        vec3 col = mix(wall, glow, win * lit);
        col = mix(col, wall * 0.55, win * (1.0 - lit));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    vertexColors: true,
  });

  const parkMat = new THREE.MeshStandardMaterial({ color: "#2f7a4a", roughness: 0.86, metalness: 0.02 });
  const roadMat = new THREE.MeshStandardMaterial({ color: "#5b6574", roughness: 0.72, metalness: 0.08 });
  const osmWaterMat = new THREE.MeshStandardMaterial({
    color: "#1a4f78",
    roughness: 0.08,
    metalness: 0.86,
    transparent: true,
    opacity: 0.88,
  });

  function rebuild(styleKey, power) {
    state.styleKey = styleKey;
    state.power = power;
    const style = STYLES[styleKey] || STYLES.generic;
    const lots = [];
    const N = 11;
    for (let x = -N; x <= N; x++) {
      for (let z = -N; z <= N; z++) {
        const nx = x / N;
        const nz = z / N;
        if (!insideIsland(nx, nz, style.island)) continue;
        const r = hash2(x, z, 1);
        if (r > style.density) continue;
        const cx = Math.hypot(nx, nz);
        const centerBoost = Math.max(0, 1 - cx * 1.15);
        const hRand = hash2(x, z, 2);
        let h = style.minH + hRand * (style.maxH - style.minH);
        h += centerBoost * style.maxH * 0.45 * power;
        if (hash2(x, z, 3) > 0.93) h *= 1.35;
        const wide = styleKey === "paris" ? 0.86 : 0.64;
        const w = wide + hash2(x, z, 4) * 0.28;
        const d = wide + hash2(x, z, 5) * 0.28;
        const wall = style.wall[Math.floor(hash2(x, z, 6) * style.wall.length)];
        lots.push({
          x: x * (styleKey === "paris" ? 1.02 : 1.12),
          z: z * (styleKey === "paris" ? 1.02 : 1.12),
          h,
          w,
          d,
          wall,
          mansard: style.mansard > 0.5,
          tree: hash2(x, z, 7) < style.trees,
          balcony: hash2(x, z, 8) < style.balcony,
        });
      }
    }
    state.buildings = lots;
    mountLots(lots, style);
  }

  function mountLots(lots, style) {
    disposeMesh(mesh);
    disposeMesh(roofMesh);
    disposeMesh(treeMesh);
    disposeMesh(balconyMesh);
    city.clear();
    reflection.clear();

    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    mesh = new THREE.InstancedMesh(geo, buildingMat, lots.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(lots.length * 3), 3);

    const roofGeo = new THREE.CylinderGeometry(0.18, 0.78, 0.62, 4);
    roofMesh = new THREE.InstancedMesh(
      roofGeo,
      new THREE.MeshStandardMaterial({ color: style.roof, roughness: 0.62, metalness: 0.18 }),
      lots.length,
    );
    roofMesh.castShadow = true;

    const treeGeo = new THREE.ConeGeometry(0.28, 0.9, 6);
    const treeCount = lots.filter((b) => b.tree).length || 1;
    treeMesh = new THREE.InstancedMesh(
      treeGeo,
      new THREE.MeshStandardMaterial({ color: "#1f6b45", roughness: 0.8 }),
      treeCount,
    );
    treeMesh.castShadow = true;

    const balGeo = new THREE.BoxGeometry(1.05, 0.06, 0.18);
    balconyMesh = new THREE.InstancedMesh(
      balGeo,
      new THREE.MeshStandardMaterial({ color: "#2a2a2a", roughness: 0.5, metalness: 0.4 }),
      lots.length,
    );

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let ti = 0;
    lots.forEach((b, i) => {
      dummy.position.set(b.x, 0.08, b.z);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(b.wall);
      mesh.setColorAt(i, color);

      dummy.position.set(b.x, b.h + 0.28, b.z);
      dummy.scale.set(b.mansard ? b.w * 1.05 : 0.0001, b.mansard ? 1 : 0.0001, b.mansard ? b.d * 1.05 : 0.0001);
      dummy.rotation.y = Math.PI / 4;
      dummy.updateMatrix();
      roofMesh.setMatrixAt(i, dummy.matrix);

      dummy.rotation.y = 0;
      dummy.position.set(b.x, Math.min(b.h * 0.55, 2.2), b.z + b.d * 0.52);
      dummy.scale.set(b.balcony ? b.w : 0.001, 1, 1);
      dummy.updateMatrix();
      balconyMesh.setMatrixAt(i, dummy.matrix);

      if (b.tree) {
        dummy.position.set(b.x + 0.55, 0.08, b.z + 0.5);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        treeMesh.setMatrixAt(ti++, dummy.matrix);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    roofMesh.instanceMatrix.needsUpdate = true;
    balconyMesh.instanceMatrix.needsUpdate = true;
    treeMesh.instanceMatrix.needsUpdate = true;

    city.add(mesh, roofMesh, balconyMesh, treeMesh);
    buildingMat.uniforms.uWarm.value.set(style.windowWarm);
    osmBuildingMat.uniforms.uWarm.value.set(style.windowWarm);
    showProceduralBase();
    addReflection();
  }

  function showProceduralBase() {
    slab.visible = true;
    ground.visible = true;
    plinthBase.visible = false;
    squareSlab.visible = false;
    squareGround.visible = false;
    city.visible = true;
    osmRoot.visible = false;
    state.source = "procedural";
  }

  function showOsmBase() {
    slab.visible = false;
    ground.visible = false;
    plinthBase.visible = true;
    squareSlab.visible = true;
    squareGround.visible = true;
    city.visible = false;
    osmRoot.visible = true;
    state.source = "osm";
  }

  function countOverflow() {
    if (state.source !== "osm") return 0;
    let overflow = 0;
    const limit = tileSize / 2 + 0.05;
    osmRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.geometry?.attributes?.position) return;
      const pos = obj.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i)) > limit || Math.abs(pos.getZ(i)) > limit) overflow++;
      }
    });
    return overflow;
  }

  function clearOsm() {
    while (osmRoot.children.length) {
      const child = osmRoot.children[0];
      osmRoot.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
      if (child.geometry) child.geometry.dispose();
    }
    state.osm = { buildings: 0, water: 0, parks: 0, roads: 0 };
  }

  function ringArea(ring) {
    let area = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      area += ring[i].x * ring[i + 1].y - ring[i + 1].x * ring[i].y;
    }
    return area / 2;
  }

  function orientRing(ring, clockwise) {
    const pts = ring.map((p) => ({ x: p.x * metersToScene, y: -p.y * metersToScene }));
    const area = ringArea(pts);
    const isClockwise = area < 0;
    if (isClockwise !== clockwise) pts.reverse();
    return pts;
  }

  function shapeFromRings(rings) {
    const outer = rings[0];
    if (!outer || outer.length < 4) return null;
    const oriented = orientRing(outer, false);
    if (Math.abs(ringArea(oriented)) < 0.02) return null;
    const shape = new THREE.Shape();
    shape.moveTo(oriented[0].x, oriented[0].y);
    for (let i = 1; i < oriented.length; i++) shape.lineTo(oriented[i].x, oriented[i].y);
    for (let h = 1; h < rings.length; h++) {
      const hole = rings[h];
      if (!hole || hole.length < 4) continue;
      const holePts = orientRing(hole, true);
      const path = new THREE.Path();
      path.moveTo(holePts[0].x, holePts[0].y);
      for (let i = 1; i < holePts.length; i++) path.lineTo(holePts[i].x, holePts[i].y);
      shape.holes.push(path);
    }
    return shape;
  }

  function paintGeometry(geo, hex) {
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

  function extrudeBuilding(building, wall) {
    const shape = shapeFromRings(building.rings);
    if (!shape) return null;
    const heightM = Math.max(3, building.height - (building.minHeight || 0));
    const depth = Math.min(14, Math.max(0.38, heightM * metersToScene * 8.2));
    let geo;
    try {
      geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 });
    } catch {
      return null;
    }
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0.22 + (building.minHeight || 0) * metersToScene * 8.2, 0);
    geo.computeVertexNormals();
    return paintGeometry(geo, wall);
  }

  function flatShape(ring, y) {
    const shape = shapeFromRings([ring]);
    if (!shape) return null;
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    return geo;
  }

  function roadGeometry(roads) {
    const positions = [];
    const normals = [];
    const indices = [];
    let v = 0;
    for (const road of roads) {
      const half = (road.width * metersToScene) / 2;
      const line = road.line;
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i];
        const b = line[i + 1];
        const dx = (b.x - a.x) * metersToScene;
        const dz = -(b.y - a.y) * metersToScene;
        const len = Math.hypot(dx, dz) || 1;
        const px = (-dz / len) * half;
        const pz = (dx / len) * half;
        const ax = a.x * metersToScene;
        const az = -a.y * metersToScene;
        const bx = b.x * metersToScene;
        const bz = -b.y * metersToScene;
        const y = 0.205;
        positions.push(ax + px, y, az + pz, ax - px, y, az - pz, bx + px, y, bz + pz, bx - px, y, bz - pz);
        for (let k = 0; k < 4; k++) normals.push(0, 1, 0);
        indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
        v += 4;
      }
    }
    if (!positions.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    return geo;
  }

  function waterwayGeometry(waterways) {
    return roadGeometry(waterways.map((w) => ({ line: w.line, width: w.width })));
  }

  function boardToCanvas(pt, size) {
    const half = TILE_METERS / 2;
    return {
      x: ((pt.x / half) * 0.5 + 0.5) * size,
      y: (0.5 - (pt.y / half) * 0.5) * size,
    };
  }

  function paintGround(model) {
    const size = 1024;
    const canvas2d = document.createElement("canvas");
    canvas2d.width = size;
    canvas2d.height = size;
    const ctx = canvas2d.getContext("2d");
    ctx.fillStyle = "#243140";
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();

    const fillRings = (rings, color) => {
      ctx.fillStyle = color;
      for (const ring of rings) {
        if (!ring.length) continue;
        ctx.beginPath();
        const start = boardToCanvas(ring[0], size);
        ctx.moveTo(start.x, start.y);
        for (let i = 1; i < ring.length; i++) {
          const p = boardToCanvas(ring[i], size);
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.fill();
      }
    };
    fillRings(model.parks, "#2f7a4a");
    fillRings(model.water, "#1a4f78");

    const strokeLines = (items, color) => {
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const item of items) {
        ctx.lineWidth = Math.max(1.4, (item.width / TILE_METERS) * size);
        ctx.beginPath();
        item.line.forEach((pt, i) => {
          const p = boardToCanvas(pt, size);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      }
    };
    strokeLines(model.waterways, "#1a4f78");
    strokeLines(model.roads, "#6a7382");
    ctx.restore();

    if (groundTexture) groundTexture.dispose();
    groundTexture = new THREE.CanvasTexture(canvas2d);
    groundTexture.colorSpace = THREE.SRGBColorSpace;
    groundTexture.anisotropy = 4;
    groundMat.map = groundTexture;
    groundMat.color.set("#ffffff");
    groundMat.needsUpdate = true;
  }

  function mountOsm(model, style) {
    clearOsm();
    paintGround(model);
    const wallColors = style.wall;
    const buildingGeos = [];
    model.buildings.forEach((building, i) => {
      const wall = wallColors[i % wallColors.length];
      const geo = extrudeBuilding(building, wall);
      if (geo) {
        const color = new THREE.Color(wall);
        color.offsetHSL(0, 0.04, 0.12);
        const count = geo.attributes.position.count;
        const colors = geo.attributes.color.array;
        for (let v = 0; v < count; v++) {
          colors[v * 3] = color.r;
          colors[v * 3 + 1] = color.g;
          colors[v * 3 + 2] = color.b;
        }
      }
      if (geo) buildingGeos.push(geo);
    });
    if (buildingGeos.length) {
      const merged = buildingGeos.length === 1 ? buildingGeos[0] : mergeGeometries(buildingGeos, false);
      if (merged) {
        const buildings = new THREE.Mesh(merged, osmBuildingMat);
        buildings.castShadow = true;
        buildings.receiveShadow = true;
        osmRoot.add(buildings);
        if (merged !== buildingGeos[0]) buildingGeos.forEach((g) => g.dispose());
      } else {
        buildingGeos.forEach((geo) => {
          const buildings = new THREE.Mesh(geo, osmBuildingMat);
          buildings.castShadow = true;
          osmRoot.add(buildings);
        });
      }
    }

    osmBuildingMat.uniforms.uWarm.value.set(style.windowWarm);
    state.osm = {
      buildings: model.buildings.length,
      water: model.water.length + model.waterways.length,
      parks: model.parks.length,
      roads: model.roads.length,
    };
    showOsmBase();
    addReflection();
  }

  function addReflection() {
    reflection.clear();
    const sourceGroup = state.source === "osm" ? osmRoot : city;
    const clone = sourceGroup.clone(true);
    clone.traverse((obj) => {
      if (obj.isMesh || obj.isInstancedMesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        if (obj.material && obj.material.clone) {
          obj.material = obj.material.clone();
          obj.material.transparent = true;
          obj.material.opacity = 0.55;
          obj.material.depthWrite = false;
        }
      }
    });
    reflection.add(clone);
  }

  function applyAtmosphere() {
    const night = state.time === "night";
    const golden = state.time === "golden";
    const rainOn = state.weather === "rain";
    const snowOn = state.weather === "snow";
    buildingMat.uniforms.uNight.value = night ? 1 : golden ? 0.55 : 0.12;
    buildingMat.uniforms.uWet.value = rainOn ? 0.7 : snowOn ? 0.25 : 0.05;
    osmBuildingMat.uniforms.uNight.value = buildingMat.uniforms.uNight.value;
    osmBuildingMat.uniforms.uWet.value = buildingMat.uniforms.uWet.value;

    if (night) {
      scene.background.set("#070b16");
      scene.fog.color.set("#070b16");
      scene.fog.near = 42;
      scene.fog.far = 86;
      hemi.intensity = 0.34;
      sun.intensity = 0.55;
      sun.color.set("#9eb6ff");
      sun.position.set(12, 18, 8);
      rim.intensity = 0.55;
      water.material.color.set(rainOn ? "#0d2c4c" : "#14385c");
      water.material.roughness = rainOn ? 0.06 : 0.14;
      water.material.opacity = 0.62;
      osmWaterMat.color.set(rainOn ? "#0d2c4c" : "#1a4f78");
      osmWaterMat.roughness = rainOn ? 0.05 : 0.1;
      renderer.toneMappingExposure = 1.12;
    } else if (golden) {
      scene.background.set("#c9845a");
      scene.fog.color.set("#c9845a");
      scene.fog.near = 36;
      scene.fog.far = 80;
      hemi.intensity = 0.7;
      sun.intensity = 1.8;
      sun.color.set("#ffb15a");
      sun.position.set(18, 7, 4);
      rim.intensity = 0.35;
      water.material.color.set("#6a5348");
      water.material.roughness = rainOn ? 0.08 : 0.18;
      water.material.opacity = 0.64;
      osmWaterMat.color.set("#6a5348");
      osmWaterMat.roughness = rainOn ? 0.07 : 0.16;
      renderer.toneMappingExposure = 1.05;
    } else {
      scene.background.set("#9ebfe0");
      scene.fog.color.set("#9ebfe0");
      scene.fog.near = 40;
      scene.fog.far = 88;
      hemi.intensity = 0.95;
      sun.intensity = 1.85;
      sun.color.set("#fff6e8");
      sun.position.set(10, 24, 8);
      rim.intensity = 0.18;
      water.material.color.set("#4d86ad");
      water.material.roughness = rainOn ? 0.1 : 0.24;
      water.material.opacity = 0.7;
      osmWaterMat.color.set("#3d7ea3");
      osmWaterMat.roughness = rainOn ? 0.08 : 0.18;
      renderer.toneMappingExposure = 1.0;
    }
    rain.lines.visible = rainOn;
    snow.points.visible = snowOn;
    reflection.visible = true;
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    const frustum = w < 720 ? 20.8 : 19.4;
    camera.left = -frustum * aspect;
    camera.right = frustum * aspect;
    camera.top = frustum;
    camera.bottom = -frustum;
    camera.updateProjectionMatrix();
  }

  function placeCamera() {
    const { az, pol, dist } = cam;
    camera.position.set(
      Math.sin(az) * Math.cos(pol) * dist,
      Math.sin(pol) * dist,
      Math.cos(az) * Math.cos(pol) * dist,
    );
    camera.lookAt(0, 1.6, 0);
  }

  function onPointerDown(e) {
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e) {
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    cam.targetAz -= dx * 0.005;
    cam.targetPol = Math.max(0.55, Math.min(1.15, cam.targetPol + dy * 0.004));
  }
  function onPointerUp() {
    state.dragging = false;
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("resize", resize);

  let raf = 0;
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    state.idle += dt;
    if (!state.dragging) cam.targetAz += dt * 0.035;
    cam.az += (cam.targetAz - cam.az) * 0.08;
    cam.pol += (cam.targetPol - cam.pol) * 0.08;
    placeCamera();

    if (state.weather === "rain") {
      rain.tick(dt);
      if (Math.random() < 0.004) state.flash = 1;
      state.flash *= 0.86;
      sun.intensity += state.flash * 2.4;
    }
    if (state.weather === "snow") snow.tick(dt);

    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  resize();
  rebuild("nyc", 1);
  applyAtmosphere();
  placeCamera();
  raf = requestAnimationFrame(frame);

  return {
    setWeather(weather) {
      state.weather = weather;
      applyAtmosphere();
    },
    setTime(time) {
      state.time = time;
      applyAtmosphere();
    },
    async setCity({ tab, zip, state: st, power, model }) {
      let key = "generic";
      if (tab === "tokyo") key = "tokyo";
      else if (tab === "austin") key = "austin";
      else if (tab === "paris") key = "paris";
      else key = styleForReality(zip, st);
      const loadId = ++state.loadId;
      rebuild(key, power || 1);
      applyAtmosphere();
      if (!model || model.sparse || (model.buildings?.length || 0) < 10) {
        clearOsm();
        showProceduralBase();
        addReflection();
        return state.source;
      }
      if (loadId !== state.loadId) return state.source;
      mountOsm(model, STYLES[key] || STYLES.generic);
      applyAtmosphere();
      return state.source;
    },
    getStatus() {
      return {
        source: state.source,
        buildings: state.source === "osm" ? state.osm.buildings : state.buildings.length,
        water: state.osm.water,
        parks: state.osm.parks,
        roads: state.osm.roads,
        overflow: countOverflow(),
        webgl: Boolean(renderer.getContext()),
      };
    },
    snapshot() {
      renderer.render(scene, camera);
      return canvas.toDataURL("image/png");
    },
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      renderer.dispose();
    },
    getErrors() {
      return renderer.getContext() ? [] : ["WebGL unavailable"];
    },
  };
}

function insideIsland(nx, nz, kind) {
  if (kind === "manhattan") {
    const x = nx * 0.72;
    const z = nz * 1.05;
    return x * x * 1.3 + z * z < 0.92 && Math.abs(nx) < 0.78;
  }
  if (kind === "open") return Math.hypot(nx, nz) < 0.98;
  return Math.abs(nx) < 0.9 && Math.abs(nz) < 0.9 && Math.hypot(nx, nz) < 1.15;
}

function disposeMesh(mesh) {
  if (!mesh) return;
  mesh.geometry?.dispose?.();
  if (mesh.material && mesh.material !== undefined && mesh.material.dispose && mesh.material.type !== "ShaderMaterial") {
    mesh.material.dispose();
  }
}

function makeRain() {
  const count = 1400;
  const positions = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const x = (Math.random() - 0.5) * 36;
    const y = Math.random() * 22;
    const z = (Math.random() - 0.5) * 36;
    positions[i * 6] = x;
    positions[i * 6 + 1] = y;
    positions[i * 6 + 2] = z;
    positions[i * 6 + 3] = x + 0.08;
    positions[i * 6 + 4] = y - 0.7;
    positions[i * 6 + 5] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: "#d5e6f6", transparent: true, opacity: 0.55 }),
  );
  lines.visible = false;
  return {
    lines,
    tick(dt) {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        pos[i * 6 + 1] -= dt * 18;
        pos[i * 6 + 4] -= dt * 18;
        if (pos[i * 6 + 1] < 0) {
          const y = 18 + Math.random() * 6;
          pos[i * 6 + 1] = y;
          pos[i * 6 + 4] = y - 0.7;
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function makeSnow() {
  const count = 900;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 36;
    positions[i * 3 + 1] = Math.random() * 20;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 36;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(
    geo,
    new THREE.PointsMaterial({ color: "#f4f7fb", size: 0.08, transparent: true, opacity: 0.85 }),
  );
  points.visible = false;
  return {
    points,
    tick(dt) {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        pos[i * 3 + 1] -= dt * 1.6;
        pos[i * 3] += Math.sin(pos[i * 3 + 1] + i) * dt * 0.3;
        if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 18;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
