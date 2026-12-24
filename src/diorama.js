import * as THREE from "three";
import { TILE_METERS } from "./osm.js";
import { BOARD, GROUND_Y, LOOKS, U, V, buildingGeometry, hash2, makeTreeGeometry, treePlacements } from "./citygeo.js";
import { PAPER_LIGHT, POPUP, SOFT_SHADOW } from "./paper.glsl.js";

const FOV = 20;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
const REACH = 42.5;
const ZOOM_MIN = 0.28;
const ZOOM_MAX = 1.5;
export const MAX_BILLS = 1500;

const SKIES = {
  day: { el: 48, az: 0.92, sun: "#fff3e2", sunI: 1.46, sky: "#d6e2ec", skyI: 0.74, bounce: "#e2cba9", bounceI: 0.42, night: 0 },
  golden: { el: 19, az: 1.15, sun: "#ffb06a", sunI: 2.0, sky: "#c3c4dc", skyI: 0.62, bounce: "#e89a6c", bounceI: 0.46, night: 0 },
  night: { el: 44, az: 2.35, sun: "#a8c0f0", sunI: 0.42, sky: "#4a6aae", skyI: 0.72, bounce: "#33446e", bounceI: 0.42, night: 1 },
  rain: { el: 52, az: 0.92, sun: "#e4ebf0", sunI: 0.95, sky: "#c3ced6", skyI: 0.9, bounce: "#b9b6ae", bounceI: 0.45, night: 0, wet: 0.7 },
  snow: { el: 40, az: 0.92, sun: "#fff6ec", sunI: 1.06, sky: "#d3e0ee", skyI: 0.78, bounce: "#e6e4e4", bounceI: 0.5, night: 0, snow: 1 },
};

const BRICK = new Set(["MA", "PA", "IL", "MD", "DC", "NY", "NJ", "CT", "RI", "MI", "OH", "MO", "WI", "MN"]);
const PASTEL = new Set(["CA", "FL", "HI", "LA", "SC", "PR", "GU", "VI"]);
const DESERT = new Set(["NV", "AZ", "NM"]);

export function lookFor(place, state) {
  if (place === "paris") return LOOKS.france;
  if (place === "tokyo") return LOOKS.east;
  if (DESERT.has(state)) return LOOKS.desert;
  if (PASTEL.has(state)) return LOOKS.pastel;
  if (BRICK.has(state)) return LOOKS.brick;
  return LOOKS.america;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Stand-in blocks, used only when map tiles are unreachable. */
function standInModel() {
  const buildings = [];
  const roads = [];
  const half = TILE_METERS / 2;
  for (let i = -10; i <= 10; i++) {
    const p = i * 112;
    roads.push({ line: [{ x: p, y: -half }, { x: p, y: half }], width: i % 4 ? 6 : 11 });
    roads.push({ line: [{ x: -half, y: p }, { x: half, y: p }], width: i % 5 ? 6 : 11 });
  }
  for (let x = -20; x < 20; x++) {
    for (let y = -20; y < 20; y++) {
      if (hash2(x, y, 1) > 0.82) continue;
      const cx = x * 56 + 28;
      const cy = y * 56 + 28;
      const w = 24 + hash2(x, y, 4) * 12;
      const d = 22 + hash2(x, y, 5) * 12;
      const core = Math.exp(-(cx * cx + cy * cy) / 260000);
      buildings.push({
        rings: [[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, b]) => ({ x: cx + (a * w) / 2, y: cy + (b * d) / 2 }))],
        height: 9 + hash2(x, y, 2) * (14 + core * 90),
      });
    }
  }
  return { buildings, roads, parks: [], woods: [], groves: [], water: [], waterways: [] };
}

export function createDiorama(canvas, { reducedMotion = false, onSettle } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  const mobile = Math.min(window.innerWidth, window.innerHeight) < 820;
  const maxRatio = 2;
  // Phones look down a little more, which fills a portrait screen better.
  const HOME = { az: 0.62, el: mobile ? 0.62 : 0.54 };
  const TILT = mobile ? [0.46, 1.05] : [0.2, 1.42];
  renderer.shadowMap.enabled = true;
  // iOS can report every hardware shadow comparison as "shaded", which turns the whole city grey.
  // There we store plain depth and do the comparing ourselves in softMask().
  const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
  renderer.shadowMap.type = iOS ? THREE.BasicShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#b0d1dc");
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 600);

  const cam = { az: HOME.az - 0.5, el: 0.8, zoom: 1.12, dist: 260, lookY: 1.4, tAz: HOME.az, tEl: HOME.el, tZoom: 1, sway: 0, ease: 3.2, touched: false };
  const inset = { left: 0, right: 0, top: 0, bottom: 0 };
  const tInset = { ...inset };

  const u = {
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
    uSunColor: { value: new THREE.Color("#fff3e2") },
    uSkyColor: { value: new THREE.Color("#d6e2ec") },
    uBounceColor: { value: new THREE.Color("#e2cba9") },
    uNight: { value: 0 },
    uWet: { value: 0 },
    uSnow: { value: 0 },
    uTime: { value: 0 },
    uGrow: { value: 0 },
    uFold: { value: 0 },
    uStretch: { value: 1 },
    uSlam: { value: 99 },
  };
  const lit = (extra = {}) => Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.lights), extra, u);

  /* ---------- light ---------- */
  const hemi = new THREE.HemisphereLight("#f5f0e6", "#d8ccb8", 1.15);
  const sun = new THREE.DirectionalLight("#fff3e2", 1.05);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(mobile ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { near: 8, far: 220, left: -48, right: 48, top: 52, bottom: -48 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = mobile ? 2 : 3;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(hemi, sun, sun.target);

  /* ---------- table and plinth ---------- */
  const tableMat = new THREE.ShaderMaterial({
    uniforms: { uShade: { value: new THREE.Color("#7c9299") }, uSunDir: u.uSunDir },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec3 vWorld;
      uniform vec3 uShade;
      uniform vec3 uSunDir;
      float boxSdf(vec2 p, vec2 b) {
        vec2 d = abs(p) - b;
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }
      void main() {
        vec2 p = vWorld.xz;
        vec2 slide = -uSunDir.xz / max(uSunDir.y, 0.5);
        float shadow = 0.0;
        for (int i = 0; i < 10; i++) {
          float t = float(i) / 9.0;
          shadow += smoothstep(1.6 + t * 9.0, -0.6 - t * 4.0, boxSdf(p - slide * (0.4 + t * 5.5), vec2(30.6 - t * 1.5)));
        }
        float contact = smoothstep(2.6, -0.4, boxSdf(p, vec2(30.7)));
        gl_FragColor = vec4(uShade, clamp(shadow * 0.062 + contact * contact * 0.34, 0.0, 0.82));
      }`,
  });
  const table = new THREE.Mesh(new THREE.PlaneGeometry(130, 130), tableMat);
  table.rotation.x = -Math.PI / 2;
  table.position.y = -2.62;
  scene.add(table);

  ["#b89f7c", "#cdb794", "#dccaa9", "#e8d9be", "#f5ecdc"].forEach((color, i) => {
    const size = BOARD + 1.8 - hash2(i, 2, 3) * 0.5;
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(size, 0.46, size), new THREE.MeshLambertMaterial({ color }));
    sheet.position.set((hash2(i, 4) - 0.5) * 0.16, -2.17 + i * 0.52, (hash2(i, 6) - 0.5) * 0.16);
    sheet.receiveShadow = true;
    scene.add(sheet);
  });

  /* ---------- ground ---------- */
  const groundMat = new THREE.ShaderMaterial({
    lights: true,
    uniforms: lit({ uMap: { value: null }, uMask: { value: null } }),
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec3 transformedNormal = normalize(normalMatrix * normal);
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorld = worldPosition.xyz;
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }`,
    fragmentShader: `
      #include <common>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${SOFT_SHADOW}
      varying vec2 vUv;
      varying vec3 vWorld;
      uniform sampler2D uMap;
      uniform sampler2D uMask;
      uniform float uTime;
      uniform float uSnow;
      ${PAPER_LIGHT}
      void main() {
        vec3 albedo = texture2D(uMap, vUv).rgb;
        float water = texture2D(uMask, vUv).r;
        vec2 w = vWorld.xz;
        // Hand-cut wave marks that drift slowly across the water.
        vec2 cell = vec2(w.x * 0.42 + sin(w.y * 0.5) * 0.35 + uTime * 0.07, w.y * 1.25);
        vec2 id = floor(cell);
        vec2 f = fract(cell);
        float len = 0.22 + hash(id) * 0.4;
        float on = step(0.62, hash(id + 9.3));
        float y = 0.5 + sin(f.x * 6.283) * 0.13;
        float dash = smoothstep(0.13, 0.05, abs(f.y - y)) * smoothstep(len, len - 0.08, abs(f.x - 0.5) * 2.0) * on;
        albedo = mix(albedo, albedo * 1.35 + 0.05, dash * water * 0.75);
        albedo = mix(albedo, mix(albedo, vec3(0.86, 0.9, 0.94), 0.82), uSnow * (1.0 - water));
        albedo = paperGrain(albedo, w * 0.16);
        albedo *= 1.0 - uWet * 0.16;
        vec3 tint = uSunColor / max(max(uSunColor.r, uSunColor.g), max(uSunColor.b, 0.001));
        albedo *= mix(vec3(1.0), tint, uNight > 0.5 ? 0.0 : 0.45);
        vec3 shade = uNight > 0.5 ? vec3(0.62) : mix(vec3(0.60, 0.58, 0.62), uSkyColor, 0.12);
        gl_FragColor = vec4(albedo * mix(shade, vec3(1.0), softMask()), 1.0);
      }`,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(BOARD, BOARD), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  ground.receiveShadow = true;
  scene.add(ground);

  function paintGround(model, look, night) {
    const size = mobile ? 3072 : 4096;
    const pick = (key, dark) => (night ? dark : look[key]);
    const make = (px) => Object.assign(document.createElement("canvas"), { width: px, height: px });
    const cnv = make(size);
    const mask = make(1024);
    const ctx = cnv.getContext("2d");
    const mtx = mask.getContext("2d");
    const at = (pt, px) => [(pt.x / TILE_METERS + 0.5) * px, (0.5 - pt.y / TILE_METERS) * px];
    const trace = (c, pts, px) => {
      c.beginPath();
      pts.forEach((pt, i) => c[i ? "lineTo" : "moveTo"](...at(pt, px)));
    };
    const fill = (c, px, rings, color) => {
      c.fillStyle = color;
      for (const ring of rings || []) {
        if (!ring.length) continue;
        trace(c, ring, px);
        c.closePath();
        c.fill();
      }
    };
    const stroke = (c, px, items, color, pad = 0) => {
      c.strokeStyle = color;
      c.lineCap = c.lineJoin = "round";
      for (const item of items || []) {
        c.lineWidth = Math.max(px * 0.0014, (item.width / TILE_METERS) * px * 1.35) + pad;
        trace(c, item.line, px);
        c.stroke();
      }
    };
    ctx.fillStyle = pick("ground", "#2a3752");
    ctx.fillRect(0, 0, size, size);
    fill(ctx, size, model.parks, pick("green", "#264149"));
    fill(ctx, size, model.woods, pick("wood", "#1f3640"));
    // Shorelines read as a cut paper edge: a pale lip, then water.
    ctx.lineWidth = size * 0.0026;
    ctx.strokeStyle = night ? "#3b5670" : "#f4ead6";
    ctx.lineJoin = "round";
    for (const ring of model.water || []) {
      trace(ctx, ring, size);
      ctx.stroke();
    }
    fill(ctx, size, model.water, pick("water", "#1d4f63"));
    stroke(ctx, size, model.waterways, pick("water", "#1d4f63"));
    const minor = (model.roads || []).filter((r) => r.width < 9);
    const major = (model.roads || []).filter((r) => r.width >= 9);
    stroke(ctx, size, minor, pick("road", "#3d4b68"));
    stroke(ctx, size, major, pick("roadArterial", "#55607a"));
    ctx.setLineDash([size * 0.0022, size * 0.0034]);
    ctx.lineCap = "butt";
    ctx.strokeStyle = night ? "#b08d4e" : "rgba(255,248,232,0.75)";
    ctx.lineWidth = size * 0.00042;
    for (const r of major) {
      trace(ctx, r.line, size);
      ctx.stroke();
    }
    mtx.fillStyle = "#000";
    mtx.fillRect(0, 0, 1024, 1024);
    fill(mtx, 1024, model.water, "#fff");
    stroke(mtx, 1024, major, "#000");
    const tex = (c, srgb) => {
      const t = new THREE.CanvasTexture(c);
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    groundMat.uniforms.uMap.value?.dispose();
    groundMat.uniforms.uMask.value?.dispose();
    groundMat.uniforms.uMap.value = tex(cnv, true);
    groundMat.uniforms.uMask.value = tex(mask, false);
  }

  /* ---------- buildings ---------- */
  const buildingMat = new THREE.ShaderMaterial({
    lights: true,
    vertexColors: true,
    uniforms: lit(),
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      ${POPUP}
      attribute float aAlong;
      attribute float aHeight;
      attribute float aKind;
      attribute vec3 aOrigin;
      attribute float aLayer;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vAlong;
      varying float vHeight;
      varying float vKind;
      void main() {
        vColor = color;
        vAlong = aAlong;
        vHeight = aHeight;
        vKind = aKind;
        vec3 p = position;
        float pop = popAt(aOrigin);
        p.y = ${GROUND_Y} + (p.y - ${GROUND_Y}) * pop * uStretch + hopAt(aOrigin) - (pop < 0.004 ? 0.5 : 0.0);
        vec3 transformedNormal = normalize(normalMatrix * normal);
        vec4 worldPosition = modelMatrix * vec4(p, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        #include <shadowmap_vertex>
        vec4 seen = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * seen;
        // Depth only: push each layer a hair further away so shared walls never tie.
        seen.z -= aLayer * 0.008;
        vec4 behind = projectionMatrix * seen;
        gl_Position.z = behind.z / behind.w * gl_Position.w;
      }`,
    fragmentShader: `
      #include <common>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${SOFT_SHADOW}
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vAlong;
      varying float vHeight;
      varying float vKind;
      uniform float uSnow;
      ${PAPER_LIGHT}
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 albedo = vColor;
        float ao = mix(0.5, 1.0, smoothstep(0.0, 0.9, vHeight));
        float floorCoord = vHeight / ${(5 * V).toFixed(4)};
        float bayCoord = vAlong / ${(5.2 * U).toFixed(4)};
        float detail = detailFade(floorCoord) * detailFade(bayCoord);
        vec2 cell = vec2(floor(bayCoord), floor(floorCoord));
        float win = 0.0;
        if (vKind < 0.5) {
          float ft = fract(floorCoord);
          float fu = fract(bayCoord);
          float lineW = max(fwidth(floorCoord), 0.012);
          float floorLine = 1.0 - smoothstep(0.0, lineW * 1.4, abs(ft - 0.885) - 0.04);
          albedo = mix(albedo, albedo * 1.28 + 0.05, floorLine * detail * (1.0 - uNight));
          float wu = max(fwidth(bayCoord), 0.01);
          float wf = max(fwidth(floorCoord), 0.01);
          win = smoothstep(0.27 - wu, 0.27 + wu, fu) * (1.0 - smoothstep(0.73 - wu, 0.73 + wu, fu));
          win *= smoothstep(0.26 - wf, 0.26 + wf, ft) * (1.0 - smoothstep(0.80 - wf, 0.80 + wf, ft));
          vec3 pane = mix(albedo * 0.4, vec3(0.42, 0.56, 0.62), 0.55);
          albedo = mix(mix(albedo, pane, 0.2), mix(albedo, pane, win * 0.62), detail);
          albedo *= 1.0 - uWet * 0.12;
        } else {
          albedo *= 1.12 * (1.0 - uWet * 0.3);
          albedo = mix(albedo, vec3(0.93, 0.95, 0.98), uSnow * smoothstep(0.4, 0.8, n.y) * 0.92);
        }
        albedo = paperGrain(albedo, vec2(vAlong, vHeight) * 0.35);
        float mask = softMask();
        vec3 col;
        if (uNight > 0.5) {
          float moon = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0) * mix(0.5, 1.0, mask);
          vec3 wall = mix(vec3(0.020, 0.030, 0.068), vec3(0.075, 0.105, 0.21), moon) * mix(0.7, 1.0, ao);
          col = wall * mix(vec3(1.0), vColor * 1.7, 0.5) * (vKind > 0.5 ? 1.5 : 1.0);
          if (vKind < 0.5) {
            float onNow = step(0.5, hash(cell + vec2(3.1, 7.7)));
            vec3 glow = mix(vec3(1.0, 0.60, 0.20), vec3(1.0, 0.84, 0.52), hash(cell));
            col += glow * mix(0.2, win * onNow * 1.5, detail);
            col += vec3(0.30, 0.16, 0.06) * exp(-max(vHeight, 0.0) * 2.6) * 0.5;
          }
        } else {
          col = finish(paperLight(albedo, n, ao, mix(0.12, 1.0, mask)));
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const buildingDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  buildingDepth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec3 aOrigin;\n${POPUP}`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float pop = popAt(aOrigin);
        transformed.y = ${GROUND_Y} + (transformed.y - ${GROUND_Y}) * pop * uStretch + hopAt(aOrigin) - (pop < 0.004 ? 0.5 : 0.0);`,
      );
  };

  /* ---------- trees ---------- */
  const treeGeo = makeTreeGeometry();
  const treeMat = new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: u,
    vertexShader: `
      ${POPUP}
      varying vec3 vNormalW;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec3 origin = vec3(instanceMatrix[3].x, instanceMatrix[3].z, fract(instanceMatrix[3].x * 7.13));
        vec3 p = mat3(instanceMatrix) * position * max(popAt(origin), 0.0) + instanceMatrix[3].xyz;
        p.y += hopAt(origin) * 0.8;
        vNormalW = normalize(mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vColor;
      uniform float uSnow;
      ${PAPER_LIGHT}
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 albedo = mix(vColor, vec3(0.93, 0.95, 0.98), uSnow * smoothstep(0.1, 0.7, n.y) * 0.85);
        vec3 col = finish(paperLight(albedo, n, 0.96, 1.0));
        gl_FragColor = vec4(mix(col, col * vec3(0.34, 0.44, 0.6), uNight), 1.0);
      }`,
  });

  /* ---------- cars ---------- */
  const CARS = 130;
  const carGeo = (() => {
    const body = new THREE.BoxGeometry(0.42, 0.11, 0.2).toNonIndexed();
    const cab = new THREE.BoxGeometry(0.22, 0.09, 0.17).toNonIndexed();
    body.translate(0, 0.075, 0);
    cab.translate(-0.02, 0.17, 0);
    const pos = [...body.attributes.position.array, ...cab.attributes.position.array];
    const nor = [...body.attributes.normal.array, ...cab.attributes.normal.array];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    return geo;
  })();
  const cars = new THREE.InstancedMesh(carGeo, new THREE.MeshLambertMaterial(), CARS);
  cars.frustumCulled = false;
  const carPaint = ["#f7f2e8", "#f4c63d", "#d8432f", "#2f6f8f", "#23221f", "#f7f2e8", "#8fa6ad"];
  for (let i = 0; i < CARS; i++) cars.setColorAt(i, new THREE.Color(carPaint[i % carPaint.length]));
  scene.add(cars);
  let routes = [];

  function planRoutes(model) {
    const lines = (model.roads || [])
      .filter((r) => r.width >= 6)
      .map((r) => {
        const pts = r.line.map((p) => ({ x: p.x * U, z: -p.y * U }));
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
        return { pts, cum, len: cum.at(-1), lane: r.width >= 9 ? 0.16 : 0.09 };
      })
      .filter((r) => r.len > 3.5)
      .sort((a, b) => b.len - a.len)
      .slice(0, CARS);
    routes = lines.length
      ? Array.from({ length: CARS }, (_, i) => ({
          ...lines[i % lines.length],
          speed: 0.9 + hash2(i, 3) * 1.1,
          offset: hash2(i, 5) * 60,
          way: i % 2 ? 1 : -1,
        }))
      : [];
  }

  const dummy = new THREE.Object3D();
  function driveCars(t) {
    cars.visible = routes.length > 0 && u.uGrow.value > 1.6 && u.uFold.value === 0;
    if (!cars.visible) return;
    const arrive = clamp((u.uGrow.value - 1.6) / 0.8, 0, 1);
    routes.forEach((r, i) => {
      const s = (r.offset + t * r.speed) % r.len;
      const at = r.way > 0 ? s : r.len - s;
      let k = 1;
      while (k < r.cum.length - 1 && r.cum[k] < at) k++;
      const a = r.pts[k - 1];
      const b = r.pts[k];
      const seg = r.cum[k] - r.cum[k - 1] || 1;
      const f = clamp((at - r.cum[k - 1]) / seg, 0, 1);
      const dx = ((b.x - a.x) / seg) * r.way;
      const dz = ((b.z - a.z) / seg) * r.way;
      dummy.position.set(a.x + (b.x - a.x) * f - dz * r.lane, GROUND_Y, a.z + (b.z - a.z) * f + dx * r.lane);
      dummy.rotation.y = Math.atan2(-dz, dx);
      dummy.scale.setScalar(Math.max(0.0001, arrive * clamp(Math.min(s, r.len - s) / 0.6, 0, 1)));
      dummy.updateMatrix();
      cars.setMatrixAt(i, dummy.matrix);
    });
    cars.instanceMatrix.needsUpdate = true;
  }

  /* ---------- money ---------- */
  const billGeo = new THREE.InstancedBufferGeometry();
  {
    const plane = new THREE.PlaneGeometry(mobile ? 3 : 2.1, mobile ? 1.28 : 0.9, 8, 1);
    billGeo.index = plane.index;
    billGeo.setAttribute("position", plane.attributes.position);
    billGeo.setAttribute("uv", plane.attributes.uv);
    const seeds = new Float32Array(MAX_BILLS * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = hash2(i, 77, 3);
    billGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    billGeo.instanceCount = 0;
  }
  const billMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...u, uBill: { value: billTexture() }, uBurst: { value: 0 }, uUp: { value: 1 }, uTop: { value: 26 }, uBase: { value: 1.2 } },
    vertexShader: `
      attribute vec4 aSeed;
      uniform float uBurst, uUp, uTop, uBase;
      varying vec2 vUv;
      varying float vShade;
      mat3 rot(vec3 a, float r) {
        float c = cos(r), s = sin(r), o = 1.0 - c;
        return mat3(o*a.x*a.x+c, o*a.x*a.y-a.z*s, o*a.z*a.x+a.y*s, o*a.x*a.y+a.z*s, o*a.y*a.y+c, o*a.y*a.z-a.x*s, o*a.z*a.x-a.y*s, o*a.y*a.z+a.x*s, o*a.z*a.z+c);
      }
      void main() {
        vUv = uv;
        float life = 6.5 + aSeed.w * 3.5;
        float age = uBurst - aSeed.z * 1.8 * aSeed.z;
        float p = age < 0.0 ? 0.0 : fract(age / life);
        float show = age < 0.0 ? 0.0 : smoothstep(0.0, 0.05, p) * smoothstep(1.0, 0.86, p);
        float climb = uUp > 0.0 ? pow(p, 0.72) : 1.0 - p;
        vec2 home = (aSeed.xy - 0.5) * 50.0;
        float ang = aSeed.w * 6.28 + p * (3.0 + aSeed.z * 3.0);
        float drift = uUp > 0.0 ? climb * (3.0 + aSeed.w * 9.0) : 2.0 + aSeed.w * 2.0;
        vec3 at = vec3(home.x * mix(1.0, 0.72, climb * step(0.0, uUp)) + cos(ang) * drift, mix(1.2, uBase, step(0.0, uUp)) + climb * uTop, home.y * mix(1.0, 0.72, climb * step(0.0, uUp)) + sin(ang) * drift);
        vec3 q = position;
        q.z += sin(q.x * 2.4 + uBurst * 7.0 + aSeed.x * 20.0) * 0.16;
        vec3 axis = normalize(vec3(aSeed.x - 0.5, 0.7, aSeed.y - 0.5) + 0.001);
        mat3 m = rot(axis, uBurst * (1.2 + aSeed.y * 1.6) + aSeed.z * 9.0) * rot(vec3(1.0, 0.0, 0.0), 0.7 + sin(uBurst * 2.0 + aSeed.w * 12.0) * 0.8);
        vec3 n = m * vec3(0.0, 0.0, 1.0);
        vShade = 0.74 + abs(n.y) * 0.34;
        gl_Position = projectionMatrix * viewMatrix * vec4(at + m * q * show, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uBill;
      uniform float uNight;
      varying vec2 vUv;
      varying float vShade;
      void main() {
        vec3 c = texture2D(uBill, vUv).rgb * vShade;
        gl_FragColor = vec4(c * mix(1.0, 0.62, uNight), 1.0);
      }`,
  });
  const bills = new THREE.Mesh(billGeo, billMat);
  bills.frustumCulled = false;
  scene.add(bills);

  /* ---------- weather ---------- */
  const drops = makeWeather(mobile);
  scene.add(drops.rain, drops.snow);

  /* ---------- tilt-shift lens ---------- */
  const target = new THREE.WebGLRenderTarget(4, 4, { samples: 4, type: THREE.HalfFloatType });
  const blurTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
  const lensUniforms = { tMap: { value: null }, uDir: { value: new THREE.Vector2() }, uFocus: { value: 0.5 }, uBand: { value: 0.2 }, uTimeSeed: { value: 0 } };
  const lensShader = (last) => `
    uniform sampler2D tMap;
    uniform vec2 uDir;
    uniform float uFocus, uBand;
    varying vec2 vUv;
    void main() {
      float amt = smoothstep(uBand, uBand + 0.34, abs(vUv.y - uFocus));
      vec3 sum = vec3(0.0);
      float total = 0.0;
      for (int i = -6; i <= 6; i++) {
        float f = float(i) / 6.0;
        float w = exp(-f * f * 3.2);
        sum += texture2D(tMap, vUv + uDir * f * amt).rgb * w;
        total += w;
      }
      vec3 c = sum / total;
      ${last ? "c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 400.0;" : ""}
      gl_FragColor = vec4(c, 1.0);
      ${last ? "#include <colorspace_fragment>" : ""}
    }`;
  const lensVertex = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  const lensMats = [false, true].map((last) => new THREE.ShaderMaterial({ uniforms: lensUniforms, vertexShader: lensVertex, fragmentShader: lensShader(last), depthTest: false, depthWrite: false }));
  const lensQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lensMats[0]);
  lensQuad.frustumCulled = false;
  const lensScene = new THREE.Scene().add(lensQuad);
  const lensCam = new THREE.Camera();

  /* ---------- state ---------- */
  const city = new THREE.Group();
  scene.add(city);
  const state = { sky: "day", page: [176, 209, 220], model: null, look: LOOKS.america, peak: 4, source: "none", counts: {}, load: 0, growing: false, stretch: 1, tStretch: 1, shake: 0 };
  let size = { w: 1, h: 1 };
  let capture = null;
  let shadowsDirty = true;
  let last = performance.now();

  function applyPage() {
    const sky = SKIES[state.sky];
    const page = new THREE.Color().setRGB(state.page[0] / 255, state.page[1] / 255, state.page[2] / 255, THREE.SRGBColorSpace);
    if (sky.night) page.multiplyScalar(0.13).lerp(new THREE.Color("#141d38"), 0.5);
    else if (state.sky === "golden") page.lerp(new THREE.Color("#f0a765"), 0.32);
    else if (state.sky === "rain") page.lerp(new THREE.Color("#7f8c94"), 0.42);
    else if (state.sky === "snow") page.lerp(new THREE.Color("#e9eff4"), 0.4);
    scene.background.copy(page);
    tableMat.uniforms.uShade.value.copy(page).multiplyScalar(sky.night ? 0.22 : 0.3);
    const css = `#${page.getHexString()}`;
    document.documentElement.style.setProperty("--page", css);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", css);
  }

  function applySky() {
    const sky = SKIES[state.sky];
    const el = THREE.MathUtils.degToRad(sky.el);
    u.uSunDir.value.set(Math.sin(sky.az) * Math.cos(el), Math.sin(el), Math.cos(sky.az) * Math.cos(el)).normalize();
    sun.position.copy(u.uSunDir.value).multiplyScalar(100);
    sun.color.set(sky.sun);
    sun.intensity = sky.sunI * 1.1;
    hemi.intensity = sky.night ? 0.7 : 2.0;
    hemi.color.set(sky.night ? "#9aafd8" : "#f5f0e6");
    hemi.groundColor.set(sky.night ? "#2a3858" : "#c9b9a0");
    u.uSunColor.value.set(sky.sun).multiplyScalar(sky.sunI);
    u.uSkyColor.value.set(sky.sky).multiplyScalar(sky.skyI);
    u.uBounceColor.value.set(sky.bounce).multiplyScalar(sky.bounceI);
    const wasNight = u.uNight.value;
    u.uNight.value = sky.night;
    u.uWet.value = sky.wet || 0;
    u.uSnow.value = sky.snow || 0;
    drops.rain.visible = state.sky === "rain";
    drops.snow.visible = state.sky === "snow";
    if (state.model && wasNight !== sky.night) paintGround(state.model, state.look, sky.night);
    document.documentElement.dataset.sky = state.sky;
    shadowsDirty = true;
    applyPage();
  }

  function mount(model, look) {
    for (const child of [...city.children]) {
      city.remove(child);
      if (child.isInstancedMesh) child.dispose();
      else child.geometry.dispose();
    }
    state.model = model;
    state.look = look;
    paintGround(model, look, u.uNight.value);
    const built = buildingGeometry(model.buildings, look);
    state.peak = built.peak;
    if (!built.empty) {
      const mesh = new THREE.Mesh(built.geometry, buildingMat);
      mesh.customDepthMaterial = buildingDepth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      city.add(mesh);
    }
    const spots = treePlacements(model);
    if (spots.length) {
      const trees = new THREE.InstancedMesh(treeGeo, treeMat, spots.length);
      trees.frustumCulled = false;
      spots.forEach((t, i) => {
        dummy.position.set(t.x, GROUND_Y, t.z);
        dummy.rotation.y = t.yaw;
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        trees.setMatrixAt(i, dummy.matrix);
      });
      city.add(trees);
    }
    planRoutes(model);
    state.counts = { buildings: model.buildings.length, trees: spots.length, roads: model.roads?.length || 0 };
  }

  /* ---------- camera ---------- */
  function frameCamera(w, h, ins) {
    const fw = Math.max(80, w - ins.left - ins.right);
    const fh = Math.max(80, h - ins.top - ins.bottom);
    const sin = Math.sin(cam.el);
    const cos = Math.cos(cam.el);
    const rise = u.uStretch.value;
    const top = Math.max(REACH * sin * 0.92 + 1.6 * rise, state.peak * rise * cos * 0.96 + 4);
    const bottom = REACH * sin * 1.06 + 3 * cos;
    const byH = (((top + bottom) / 2) * h) / (fh * TAN);
    // On a phone the width is everything, so fit the model as it is turned right now.
    const turn = cam.az + cam.sway;
    const wide = mobile ? 31.4 * (Math.abs(Math.cos(turn)) + Math.abs(Math.sin(turn))) : REACH;
    const byW = (wide * (mobile ? 0.99 : 1.05) * h) / (fw * TAN);
    const pull = Math.max(byW, byH) * 1.02;
    const lookY = (top - bottom) / 2 / Math.max(0.25, cos);
    return { dist: pull, lookY, dx: (ins.left - ins.right) / 2, dy: (ins.top - ins.bottom) / 2 };
  }

  function placeCamera(w, h, ins, snap, dt) {
    const f = frameCamera(w, h, ins);
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    cam.dist += (f.dist * cam.zoom - cam.dist) * k;
    cam.lookY += (f.lookY * Math.min(1, cam.zoom) - cam.lookY) * k;
    const az = cam.az + cam.sway;
    camera.aspect = w / h;
    camera.near = Math.max(1, cam.dist * 0.05);
    camera.far = cam.dist + 300;
    camera.setViewOffset(w, h, -f.dx, -f.dy, w, h);
    const j = state.shake;
    camera.position.set(
      Math.sin(az) * Math.cos(cam.el) * cam.dist,
      Math.sin(cam.el) * cam.dist + cam.lookY,
      Math.cos(az) * Math.cos(cam.el) * cam.dist,
    );
    camera.lookAt(Math.sin(j * 53) * j * 0.9, cam.lookY + Math.sin(j * 71) * j * 1.6, 0);
    lensUniforms.uFocus.value = 1 - (ins.top + (h - ins.top - ins.bottom) * 0.55) / h;
    lensUniforms.uBand.value = 0.17 * clamp(cam.zoom, 0.45, 1);
  }

  function setBuffers(w, h, ratio) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    target.setSize(Math.round(w * ratio), Math.round(h * ratio));
    blurTarget.setSize(Math.round(w * ratio), Math.round(h * ratio));
  }

  function resize() {
    size = { w: canvas.clientWidth || innerWidth, h: canvas.clientHeight || innerHeight };
    if (!capture) setBuffers(size.w, size.h, Math.min(devicePixelRatio || 1, maxRatio));
  }

  function draw(w, h) {
    renderer.shadowMap.needsUpdate = shadowsDirty;
    shadowsDirty = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const spread = 0.0085;
    lensQuad.material = lensMats[0];
    lensUniforms.tMap.value = target.texture;
    lensUniforms.uDir.value.set((spread * h) / w, 0);
    renderer.setRenderTarget(blurTarget);
    renderer.render(lensScene, lensCam);
    lensQuad.material = lensMats[1];
    lensUniforms.tMap.value = blurTarget.texture;
    lensUniforms.uDir.value.set(0, spread);
    renderer.setRenderTarget(null);
    renderer.render(lensScene, lensCam);
  }

  function step(dt) {
    u.uTime.value += dt;
    if (state.growing) u.uGrow.value += dt;
    const moving = u.uGrow.value < 3.2 || (u.uFold.value > 0 && u.uFold.value < 1) || u.uSlam.value < 1.8 || Math.abs(state.tStretch - state.stretch) > 0.001;
    if (moving) shadowsDirty = true;
    u.uSlam.value += dt;
    state.stretch += (state.tStretch - state.stretch) * (1 - Math.exp(-dt * 14));
    u.uStretch.value = state.stretch;
    state.shake = Math.max(0, state.shake - dt * 1.9);
    billMat.uniforms.uBurst.value += dt;
    billMat.uniforms.uTop.value = Math.max(20, state.peak * state.stretch + 12);
    billMat.uniforms.uBase.value = Math.max(1.2, state.peak * state.stretch * 0.3);
    const k = 1 - Math.exp(-dt * cam.ease);
    cam.az += (cam.tAz - cam.az) * k;
    cam.el += (cam.tEl - cam.el) * k;
    cam.zoom += (cam.tZoom - cam.zoom) * k;
    // On a phone the model always finds its way back into frame. Whichever way it was turned, it stays.
    if (mobile && !fingers.size && u.uTime.value - letGo > 2.6) {
      letGo = Infinity;
      cam.tZoom = 1;
      cam.tEl = HOME.el;
      cam.ease = 2.4;
      onSettle?.();
    }
    const sway = reducedMotion || cam.touched ? 0 : Math.sin(u.uTime.value * 0.16) * 0.3;
    cam.sway += (sway - cam.sway) * (1 - Math.exp(-dt * 1.2));
    for (const side of ["left", "right", "top", "bottom"]) inset[side] += (tInset[side] - inset[side]) * (1 - Math.exp(-dt * 6));
    driveCars(u.uTime.value);
    if (state.sky === "rain" || state.sky === "snow") drops.tick(dt, state.sky);
  }

  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt);
    if (capture) {
      placeCamera(capture.w, capture.h, capture.inset, false, dt);
      draw(capture.w, capture.h);
      capture.onFrame?.(canvas, dt);
    } else {
      placeCamera(size.w, size.h, inset, false, dt);
      draw(size.w, size.h);
    }
  }

  /* ---------- hands ---------- */
  const fingers = new Map();
  let pinch = null;
  let tap = 0;
  let letGo = Infinity;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const zoomTo = (z) => {
    cam.tZoom = clamp(z, ZOOM_MIN, ZOOM_MAX);
    cam.ease = 9;
  };
  canvas.addEventListener("pointerdown", (e) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    cam.ease = 9;
    if (!cam.touched) {
      cam.touched = true;
      cam.az += cam.sway;
      cam.tAz = cam.az;
      cam.sway = 0;
    }
    if (fingers.size === 2) pinch = { d: spread(), z: cam.tZoom };
    const now = performance.now();
    if (fingers.size === 1 && now - tap < 300) {
      zoomTo(1);
      cam.tEl = HOME.el;
    }
    tap = now;
  });
  canvas.addEventListener("pointermove", (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x;
    const dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 3) tap = 0;
    if (fingers.size >= 2) {
      if (pinch && pinch.d > 8) zoomTo((pinch.z * pinch.d) / Math.max(8, spread()));
      return;
    }
    cam.tAz -= dx * 0.0055;
    cam.tEl = clamp(cam.tEl + dy * 0.004, ...TILT);
  });
  const lift = (e) => {
    fingers.delete(e.pointerId);
    pinch = null;
    letGo = u.uTime.value;
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomTo(cam.tZoom * Math.exp(clamp(e.deltaY, -120, 120) * 0.0016));
  }, { passive: false });
  addEventListener("resize", resize);

  resize();
  paintGround({}, LOOKS.america, 0);
  applySky();
  requestAnimationFrame(frame);

  const pause = (s) => new Promise((r) => setTimeout(r, s * 1000));

  return {
    /** Fold the current city flat, swap in a new one, pop it up. Resolves once it starts rising. */
    async showCity(model, { place, state: st } = {}) {
      const id = ++state.load;
      if (state.growing && city.children.length) {
        const t0 = performance.now();
        await new Promise((done) => {
          const tick = () => {
            if (id !== state.load) return done();
            u.uFold.value = Math.min(1, (performance.now() - t0) / 420);
            if (u.uFold.value < 1) requestAnimationFrame(tick);
            else done();
          };
          tick();
        });
        if (id !== state.load) return false;
      }
      const real = model && !model.sparse && model.buildings.length >= 10;
      state.growing = false;
      u.uGrow.value = 0;
      mount(real ? model : standInModel(), lookFor(place, st));
      u.uFold.value = 0;
      state.source = real ? "map" : "stand-in";
      if (reducedMotion) u.uGrow.value = 10;
      await pause(0.04);
      if (id !== state.load) return false;
      state.growing = true;
      last = performance.now();
      return true;
    },
    replayRise() {
      u.uGrow.value = 0;
    },
    setRatio(r, snap = false) {
      state.tStretch = clamp(r, 0.35, 3.2);
      if (snap) state.stretch = state.tStretch;
    },
    setPage(rgb) {
      state.page = rgb;
      applyPage();
    },
    setSky(sky) {
      state.sky = SKIES[sky] ? sky : "day";
      applySky();
    },
    /** direction 1 lifts money off the block, -1 rains it down. */
    setBills(count, direction = 1, restart = false) {
      billGeo.instanceCount = Math.min(MAX_BILLS, count);
      billMat.uniforms.uUp.value = direction;
      if (restart) billMat.uniforms.uBurst.value = 0;
    },
    slam() {
      u.uSlam.value = 0;
      if (!reducedMotion) state.shake = 0.62;
    },
    setInset(next, snap = false) {
      Object.assign(tInset, next);
      if (snap) Object.assign(inset, tInset);
    },
    shot({ az, el, zoom, ease = 2.2, keepHands = false }) {
      if (keepHands && cam.touched) return;
      cam.touched = false;
      if (az !== undefined) cam.tAz = az;
      if (el !== undefined) cam.tEl = el;
      if (zoom !== undefined) cam.tZoom = zoom;
      cam.ease = ease;
    },
    home(ease = 2.2) {
      this.shot({ ...HOME, zoom: 1, ease });
    },
    /** Render one frame at an exact size and hand over the canvas before anything repaints. */
    still(w, h, ins, use) {
      const keep = { ...cam };
      const shake = state.shake;
      state.shake = 0;
      cam.zoom = 1;
      cam.el = HOME.el;
      cam.sway = 0;
      setBuffers(w, h, 2);
      placeCamera(w, h, ins, true, 0);
      draw(w, h);
      use(canvas);
      Object.assign(cam, keep);
      state.shake = shake;
      resize();
      placeCamera(size.w, size.h, inset, true, 0);
      draw(size.w, size.h);
    },
    beginCapture(w, h, ins, onFrame) {
      capture = { w, h, inset: ins, onFrame };
      setBuffers(w, h, mobile ? 1 : 1.5);
      cam.dist = frameCamera(w, h, ins).dist * cam.zoom;
    },
    endCapture() {
      capture = null;
      resize();
    },
    getStatus: () => ({ source: state.source, ...state.counts, stretch: state.stretch, bills: billGeo.instanceCount, grow: u.uGrow.value, calls: renderer.info.render.calls }),
  };
}

function billTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 384, height: 164 });
  const x = c.getContext("2d");
  x.fillStyle = "#e4efcf";
  x.fillRect(0, 0, 384, 164);
  x.strokeStyle = "#3f7a4c";
  x.lineWidth = 12;
  x.strokeRect(12, 12, 360, 140);
  x.fillStyle = "#8fbf86";
  x.beginPath();
  x.ellipse(192, 82, 74, 56, 0, 0, 7);
  x.fill();
  x.fillStyle = "#245c36";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "900 76px Arial, sans-serif";
  x.fillText("$", 192, 86);
  x.font = "900 40px Arial, sans-serif";
  for (const [px, py] of [[62, 48], [322, 48], [62, 118], [322, 118]]) x.fillText("100", px, py);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeWeather(mobile) {
  const n = mobile ? 900 : 2200;
  const rainPos = new Float32Array(n * 6);
  const snowPos = new Float32Array(n * 3);
  const seed = Array.from({ length: n }, (_, i) => [(hash2(i, 1) - 0.5) * 62, hash2(i, 2) * 34, (hash2(i, 3) - 0.5) * 62]);
  const rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: "#f2f8fc", transparent: true, opacity: 0.55 }));
  rain.geometry.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
  const dot = Object.assign(document.createElement("canvas"), { width: 32, height: 32 });
  const d = dot.getContext("2d");
  d.fillStyle = "#fff";
  d.arc(16, 16, 14, 0, 7);
  d.fill();
  const snow = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: "#ffffff", size: 0.34, map: new THREE.CanvasTexture(dot), alphaTest: 0.4 }));
  snow.geometry.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  rain.frustumCulled = snow.frustumCulled = false;
  let t = 0;
  return {
    rain,
    snow,
    tick(dt, sky) {
      t += dt;
      const wet = sky === "rain";
      seed.forEach(([x, y0, z], i) => {
        const y = (((y0 - t * (wet ? 26 : 3.2 + (i % 5) * 0.4)) % 34) + 34) % 34;
        if (wet) rainPos.set([x, y, z, x + 0.1, y + 1.0, z], i * 6);
        else snowPos.set([x + Math.sin(t * 0.8 + i) * 0.9, y, z + Math.cos(t * 0.6 + i) * 0.9], i * 3);
      });
      (wet ? rain : snow).geometry.attributes.position.needsUpdate = true;
    },
  };
}
