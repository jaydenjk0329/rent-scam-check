import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TILE_METERS, isCardboardSliver } from "./osm.js";

const BOARD = 60;
const HALF = BOARD / 2;
const U = BOARD / TILE_METERS;
const V = U * 1.55;
const GROUND_Y = 0.22;

const LOOKS = {
  america: {
    ground: "#e5dac6",
    green: "#8fab67",
    wood: "#6f9458",
    road: "#b0a695",
    roadArterial: "#948b7c",
    water: "#4da0a8",
    waterDeep: "#2f7d8c",
    walls: ["#ecdcc4", "#d9b596", "#bf7a5d", "#a85f49", "#f2e8d8", "#c9b7a2", "#8f9c9a"],
    towers: ["#dccbb4", "#b9c3c4", "#8ea2a8", "#c69a7c", "#efe4d2", "#6f858c"],
    roofs: ["#6a5f54", "#574e46", "#7a6a5c", "#4c463f"],
    tile: ["#7a4336", "#64382e", "#5a4a42"],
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
    walls: ["#f2e0bd", "#e6cb9f", "#d9b485", "#f7ecd6", "#cfa377"],
    towers: ["#f0e6d3", "#a9bfc6", "#d9c6a5", "#7f9ea9"],
    roofs: ["#c4a57a", "#b08962", "#9a7554"],
    tile: ["#a67a52", "#8f6846", "#7a5a3e"],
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
    walls: ["#f3e7d0", "#ecdcc0", "#e6d2b2", "#f7eedd", "#dfc9a8"],
    towers: ["#f3e7d0", "#ecdcc0", "#e6d2b2", "#dccbb4"],
    roofs: ["#5f6e7a", "#51606c", "#6d7c88"],
    tile: ["#5f6e7a", "#51606c", "#6d7c88"],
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
    walls: ["#eee5d6", "#d8d2c6", "#c9b9a6", "#e3cfb6", "#b8bdb8", "#cf9d80"],
    towers: ["#eee5d6", "#d8d2c6", "#c9b9a6", "#b8bdb8"],
    roofs: ["#8d8680", "#6f7574", "#5f6768", "#7a6e64"],
    tile: ["#5f6768", "#6f7574", "#7a6e64"],
    pitch: 0.35,
  },
};

const TIMES = {
  day: {
    sunEl: 50,
    sun: "#fff3e2",
    sunI: 1.55,
    sky: "#d6e2ec",
    skyI: 0.82,
    bounce: "#e2cba9",
    bounceI: 0.42,
    page: "#e9e6dd",
    shade: "#a8a89e",
    night: 0,
  },
  golden: {
    sunEl: 15,
    sun: "#ffae66",
    sunI: 1.95,
    sky: "#bdc8dc",
    skyI: 0.66,
    bounce: "#e89a6c",
    bounceI: 0.46,
    page: "#edc59b",
    shade: "#a8764f",
    night: 0.08,
  },
  night: {
    sunEl: 44,
    sun: "#a8c0f0",
    sunI: 0.42,
    sky: "#4a6aae",
    skyI: 0.72,
    bounce: "#33446e",
    bounceI: 0.42,
    page: "#18243e",
    shade: "#0a1122",
    night: 1,
  },
};

const HOME_AZ = { nyc: 0.5, paris: 0.75, tokyo: 0.6, sf: 0.62, generic: 0.6, austin: 0.8, desert: 0.6 };

function hash2(x, z, s = 0) {
  const n = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function lookFor(styleKey, zip) {
  if (styleKey === "paris") return LOOKS.france;
  if (styleKey === "tokyo") return LOOKS.east;
  if (zip && String(zip).startsWith("891")) return LOOKS.desert;
  return LOOKS.america;
}

function styleForReality(zip, state) {
  if (!zip) return "generic";
  if (zip.startsWith("100") || zip.startsWith("101") || zip.startsWith("102") || zip.startsWith("112") || zip.startsWith("111")) return "nyc";
  if (state === "NY" && zip.startsWith("10")) return "nyc";
  if (zip.startsWith("941")) return "sf";
  if (zip.startsWith("891")) return "desert";
  if (zip.startsWith("787")) return "austin";
  return "generic";
}

const PAPER_LIGHT = `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uBounceColor;
  uniform float uNight;
  uniform float uWet;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    float a = hash(i); float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float detailFade(float coord) {
    float px = 1.0 / max(fwidth(coord), 1e-5);
    return smoothstep(1.8, 3.4, px);
  }
  vec3 paperGrain(vec3 col, vec2 uv) {
    float fade = detailFade(uv.x * 38.0) * detailFade(uv.y * 38.0);
    float g = noise(uv * 38.0) - 0.5;
    float fibre = noise(vec2(uv.x * 46.0, uv.y * 5.0)) - 0.5;
    float fibre2 = noise(vec2(uv.x * 4.0, uv.y * 41.0)) - 0.5;
    float mott = noise(uv * 1.7) - 0.5;
    return col * (1.0 + (g * 0.08 + (fibre + fibre2) * 0.07) * fade + mott * 0.065);
  }
  vec3 paperLight(vec3 albedo, vec3 n, float ao, float shadow) {
    float ndl = clamp(dot(n, uSunDir), 0.0, 1.0);
    float wrap = clamp((ndl + 0.02) / 1.02, 0.0, 1.0);
    vec3 warmShade = mix(uBounceColor, uSkyColor, 0.45);
    vec3 amb = mix(warmShade, uSkyColor, clamp(n.y * 0.7 + 0.25, 0.0, 1.0));
    float aoc = pow(ao, 1.0 + (1.0 - albedo.r) * 0.4);
    vec3 lit = albedo * (amb * aoc * 1.05 + uSunColor * wrap * shadow * 0.92 * mix(1.0, ao, 0.22));
    lit = mix(lit, lit * vec3(0.9, 0.88, 0.84), (1.0 - wrap) * 0.22);
    lit = mix(lit * vec3(0.86, 0.82, 0.76), lit, shadow);
    return lit;
  }
  vec3 finish(vec3 c) {
    c = c * (1.0 + 0.06 * c) / (1.0 + 0.14 * c) * 1.07;
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    return mix(vec3(luma), c, 0.9);
  }
`;

export function createDiorama(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: "high-performance",
  });
  const mobile = Math.min(window.innerWidth, window.innerHeight) < 820;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor("#e9e6dd", 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e9e6dd");

  const camera = new THREE.PerspectiveCamera(20, 1, 1, 400);
  const cam = {
    az: 0.6,
    el: 0.56,
    dist: 140,
    homeDist: 140,
    zoom: 1,
    targetAz: 0.6,
    targetEl: 0.56,
    targetDist: 140,
    targetZoom: 1,
  };
  const ZOOM_MIN = 0.32;
  const ZOOM_MAX = 1.4;
  const pointers = new Map();
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let lastTapAt = 0;
  let tapStart = null;
  let pinched = false;

  const hemi = new THREE.HemisphereLight("#f5f0e6", "#d8ccb8", 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff3e2", 1.05);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 8;
  sun.shadow.camera.far = 180;
  sun.shadow.camera.left = -46;
  sun.shadow.camera.right = 46;
  sun.shadow.camera.top = 46;
  sun.shadow.camera.bottom = -46;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.08;
  sun.shadow.radius = 3.6;
  sun.shadow.intensity = 0.55;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  const pageMat = new THREE.ShaderMaterial({
    uniforms: {
      uPage: { value: new THREE.Color("#e9e6dd") },
      uShade: { value: new THREE.Color("#a8a89e") },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    transparent: true,
    depthWrite: false,
    fragmentShader: `
      varying vec3 vWorld;
      uniform vec3 uPage;
      uniform vec3 uShade;
      uniform vec3 uSunDir;
      float boxSdf(vec2 p, vec2 b) {
        vec2 d = abs(p) - b;
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }
      void main() {
        vec2 p = vWorld.xz;
        float shadow = 0.0;
        vec2 slide = -uSunDir.xz / max(uSunDir.y, 0.18);
        for (int i = 0; i < 8; i++) {
          float t = float(i) / 7.0;
          vec2 q = p - slide * (1.2 + t * 10.0);
          float d = boxSdf(q, vec2(30.4 - t * 1.4));
          shadow += smoothstep(2.8 + t * 5.0, -0.4, d) * (0.16 - t * 0.012);
        }
        float contact = smoothstep(3.2, -0.2, boxSdf(p, vec2(30.6)));
        float k = clamp(shadow * 0.62 + contact * contact * 0.34, 0.0, 0.85);
        gl_FragColor = vec4(uShade, k);
        #include <colorspace_fragment>
      }
    `,
  });
  const page = new THREE.Mesh(new THREE.PlaneGeometry(92, 92), pageMat);
  page.rotation.x = -Math.PI / 2;
  page.position.y = -2.62;
  scene.add(page);

  const plinth = new THREE.Group();
  scene.add(plinth);
  const sheetColors = ["#c4b193", "#d2c0a2", "#e0cfb2", "#eadcc4", "#f3ead8"];
  for (let i = 0; i < 5; i++) {
    const inset = hash2(i, 2, 3) * 0.06;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD + 1.8 - inset, 0.5, BOARD + 1.8 - inset),
      new THREE.MeshLambertMaterial({ color: sheetColors[i] }),
    );
    mesh.position.y = -2.15 + i * 0.52;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    plinth.add(mesh);
  }

  const groundMat = new THREE.ShaderMaterial({
    lights: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uMap: { value: null },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
        uSunColor: { value: new THREE.Color("#fff3e2") },
        uSkyColor: { value: new THREE.Color("#d6e2ec") },
        uBounceColor: { value: new THREE.Color("#e2cba9") },
        uNight: { value: 0 },
        uWet: { value: 0 },
      },
    ]),
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec2 vUv;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec3 transformed = position;
        vec3 transformedNormal = normalize(normalMatrix * normal);
        vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <common>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      varying vec2 vUv;
      varying vec3 vNormalW;
      uniform sampler2D uMap;
      ${PAPER_LIGHT}
      void main() {
        vec3 albedo = texture2D(uMap, vUv).rgb;
        albedo *= 1.0 - uWet * 0.12;
        float shadow = mix(uNight > 0.5 ? 0.62 : 0.78, 1.0, getShadowMask());
        vec3 col = albedo * shadow;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(BOARD, BOARD), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  ground.receiveShadow = true;
  scene.add(ground);
  let groundTexture = null;

  const city = new THREE.Group();
  scene.add(city);

  const rain = makeRain();
  const snow = makeSnow();
  scene.add(rain.lines);
  scene.add(snow.points);

  const state = {
    weather: "clear",
    time: "day",
    styleKey: "nyc",
    zip: "10014",
    buildings: [],
    model: null,
    look: null,
    dragging: false,
    lastX: 0,
    lastY: 0,
    source: "procedural",
    osm: { buildings: 0, water: 0, parks: 0, roads: 0 },
    loadId: 0,
  };

  const buildingMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      uSunColor: { value: new THREE.Color("#fff3e2") },
      uSkyColor: { value: new THREE.Color("#d6e2ec") },
      uBounceColor: { value: new THREE.Color("#e2cba9") },
      uNight: { value: 0 },
      uWet: { value: 0 },
    },
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      attribute float aAlong;
      attribute float aHeight;
      attribute float aKind;
      varying vec3 vWorld;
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
        vec3 transformed = position;
        vec3 transformedNormal = normalize(normalMatrix * normal);
        vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        vWorld = worldPosition.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <common>
      uniform bool receiveShadow;
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vAlong;
      varying float vHeight;
      varying float vKind;
      ${PAPER_LIGHT}
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 albedo = vColor;
        float ao = mix(0.52, 1.0, smoothstep(0.0, 0.85, vHeight));
        float floorH = ${ (5 * V).toFixed(4) };
        float bay = ${ (5.2 * U).toFixed(4) };
        float floorCoord = vHeight / floorH;
        float bayCoord = vAlong / bay;
        float detail = detailFade(floorCoord) * detailFade(bayCoord);
        float win = 0.0;
        float lit = 0.0;
        if (vKind < 0.5) {
          float ft = fract(floorCoord);
          float u = fract(bayCoord);
          float lineW = max(fwidth(ft), 0.012);
          float floorLine = 1.0 - smoothstep(0.0, lineW * 1.4, abs(ft - 0.885) - 0.04);
          albedo = mix(albedo, albedo * 1.28 + 0.05, floorLine * detail * (1.0 - uNight));
          if (ft < 0.18) ao *= mix(1.0, 0.58, detail);
          float wu = max(fwidth(u), 0.01);
          float wf = max(fwidth(ft), 0.01);
          win = smoothstep(0.27 - wu, 0.27 + wu, u) * (1.0 - smoothstep(0.73 - wu, 0.73 + wu, u));
          win *= smoothstep(0.26 - wf, 0.26 + wf, ft) * (1.0 - smoothstep(0.80 - wf, 0.80 + wf, ft));
          lit = step(0.48, hash(vec2(floor(bayCoord) + 3.1, floor(floorCoord) + 7.7)));
          vec3 pane = mix(albedo * 0.42, vec3(0.50, 0.63, 0.67), 0.55);
          vec3 detailed = mix(albedo, pane, win * 0.42);
          vec3 averaged = mix(albedo, pane, 0.22);
          albedo = mix(averaged, detailed, detail);
          albedo *= 1.0 - uWet * 0.12;
        } else {
          albedo *= 1.12;
          albedo *= 1.0 - uWet * 0.3;
        }
        float rim = smoothstep(0.02, 0.18, abs(n.y)) * (1.0 - smoothstep(0.55, 0.92, abs(n.y)));
        albedo += vec3(0.08, 0.07, 0.05) * rim * step(0.5, vKind);
        albedo = paperGrain(albedo, vec2(vAlong, vHeight) * 0.35);
        vec3 col = paperLight(albedo, n, ao, 1.0);
        if (uNight > 0.5) {
          float moon = clamp(dot(n, normalize(uSunDir)), 0.0, 1.0);
          vec3 nightWall = mix(vec3(0.016, 0.025, 0.055), vec3(0.041, 0.065, 0.136), moon);
          nightWall *= mix(0.72, 1.0, ao);
          col = nightWall;
          if (vKind > 0.5) col *= 1.12;
          if (vKind < 0.5) {
            vec3 glow = mix(vec3(1.0, 0.66, 0.23), vec3(1.0, 0.82, 0.49), hash(vec2(floor(bayCoord), floor(floorCoord))));
            float pane = win * lit;
            col += glow * pane * mix(0.62, 1.28, detail);
            col += vec3(0.12, 0.065, 0.025) * exp(-max(vHeight, 0.0) * 2.4) * 0.34;
          }
        }
        gl_FragColor = vec4(uNight > 0.5 ? col : finish(col), 1.0);
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
    side: THREE.FrontSide,
  });

  const treeMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
      uSunColor: { value: new THREE.Color("#fff3e2") },
      uSkyColor: { value: new THREE.Color("#d6e2ec") },
      uBounceColor: { value: new THREE.Color("#e2cba9") },
      uNight: { value: 0 },
      uWet: { value: 0 },
    },
    vertexShader: `
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 vNormalW;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec3 transformed = position;
        vec3 transformedNormal = normal;
        #ifdef USE_INSTANCING
          transformed = (instanceMatrix * vec4(transformed, 1.0)).xyz;
          transformedNormal = mat3(instanceMatrix) * transformedNormal;
        #endif
        vNormalW = normalize(mat3(modelMatrix) * transformedNormal);
        transformedNormal = normalize(normalMatrix * transformedNormal);
        vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        #include <shadowmap_vertex>
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      #include <common>
      uniform bool receiveShadow;
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      varying vec3 vNormalW;
      varying vec3 vColor;
      ${PAPER_LIGHT}
      void main() {
        vec3 col = paperLight(paperGrain(vColor, vNormalW.xy * 8.0), normalize(vNormalW), 0.96, 1.0);
        col = mix(col, col * vec3(0.28, 0.36, 0.42), uNight);
        gl_FragColor = vec4(finish(col), 1.0);
        #include <colorspace_fragment>
      }
    `,
    vertexColors: true,
  });

  function paintLook(look) {
    if (!groundTexture) paintGround({ parks: [], woods: [], water: [], waterways: [], roads: [] }, look);
  }

  function boardToCanvas(pt, size) {
    const half = TILE_METERS / 2;
    return { x: ((pt.x / half) * 0.5 + 0.5) * size, y: (0.5 - (pt.y / half) * 0.5) * size };
  }

  function paintGround(model, look) {
    const size = 2048;
    const night = state.time === "night";
    const ground = night ? "#26334d" : look.ground;
    const green = night ? "#243848" : look.green;
    const wood = night ? "#1e3140" : look.wood;
    const water = night ? "#1d4f63" : look.water;
    const waterDeep = night ? "#163e50" : look.waterDeep;
    const road = night ? "#3a4660" : look.road;
    const arterial = night ? "#46536c" : look.roadArterial || look.road;
    const cnv = document.createElement("canvas");
    cnv.width = size;
    cnv.height = size;
    const ctx = cnv.getContext("2d");
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.clip();
    const fillRings = (rings, color) => {
      ctx.fillStyle = color;
      for (const ring of rings || []) {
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
    fillRings(model.parks, green);
    fillRings(model.woods, wood);
    fillRings(model.water, water);
    const stroke = (items, color) => {
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const item of items || []) {
        ctx.lineWidth = Math.max(3.2, (item.width / TILE_METERS) * size * 1.35);
        ctx.beginPath();
        item.line.forEach((pt, i) => {
          const p = boardToCanvas(pt, size);
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();
      }
    };
    stroke(model.waterways, waterDeep);
    stroke((model.roads || []).filter((item) => item.width < 9), road);
    stroke((model.roads || []).filter((item) => item.width >= 9), arterial);
    ctx.restore();
    if (groundTexture) groundTexture.dispose();
    groundTexture = new THREE.CanvasTexture(cnv);
    groundTexture.colorSpace = THREE.SRGBColorSpace;
    groundTexture.generateMipmaps = true;
    groundTexture.minFilter = THREE.LinearMipmapLinearFilter;
    groundTexture.magFilter = THREE.LinearFilter;
    groundTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    groundTexture.needsUpdate = true;
    groundMat.uniforms.uMap.value = groundTexture;
  }

  function clearCity() {
    while (city.children.length) {
      const child = city.children[0];
      city.remove(child);
      child.traverse?.((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
      if (child.geometry) child.geometry.dispose();
    }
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

  function addWalls(buf, pts, y0, y1, color, outwardSign = 1) {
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
      pushTri(buf, p0, p1, p2, color, along, along + len, along + len, 0, 0, y1 - y0, 0, outward);
      pushTri(buf, p0, p2, p3, color, along, along + len, along, 0, y1 - y0, y1 - y0, 0, outward);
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
    addWalls(buf, ring, y, y + thick, color);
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
    addWalls(buf, ring, y, y + h, color);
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
    geo.setAttribute("aKind", new THREE.Float32BufferAttribute(buf.kind, 1));
    return geo;
  }

  function makeTreeGeometry() {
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

  function pointInRing(x, y, ring) {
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

  function placeTrees(model) {
    const trees = [];
    const groves = model.groves || model.woods || [];
    const open = (x, y) => {
      if ((model.water || []).some((ring) => pointInRing(x, y, ring))) return false;
      if (model.buildings.some((b) => pointInRing(x, y, b.rings[0]))) return false;
      return groves.some((ring) => pointInRing(x, y, ring));
    };
    groves.forEach((ring, gi) => {
      if (!ring?.length) return;
      const area = ringAreaM(ring);
      if (area < 80) return;
      const clusters = Math.max(1, Math.min(mobile ? 3 : 5, Math.round(area / 22000) || 1));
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
    if (!trees.length) return;
    const mesh = new THREE.InstancedMesh(makeTreeGeometry(), treeMat, trees.length);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const dummy = new THREE.Object3D();
    trees.forEach((t, i) => {
      dummy.position.set(t.x * U, GROUND_Y, -t.y * U);
      dummy.scale.setScalar(t.s);
      dummy.rotation.y = t.yaw;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    city.add(mesh);
  }

  function mountBuildings(buildings, look) {
    const buf = { pos: [], nor: [], col: [], along: [], height: [], kind: [] };
    buildings.forEach((b) => addBuilding(buf, b, look));
    if (!buf.pos.length) return;
    const mesh = new THREE.Mesh(geometryFromBuf(buf), buildingMat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    city.add(mesh);
  }

  function rebuildProcedural(styleKey, power) {
    clearCity();
    const look = lookFor(styleKey, state.zip);
    state.model = null;
    state.look = look;
    paintLook(look);
    const lots = [];
    const n = 16;
    for (let x = -n; x <= n; x++) {
      for (let z = -n; z <= n; z++) {
        if (hash2(x, z, 1) > 0.78) continue;
        const w = 18 + hash2(x, z, 4) * 16;
        const d = 16 + hash2(x, z, 5) * 14;
        const cx = x * 52;
        const cy = z * 52;
        lots.push({
          rings: [[
            { x: cx - w / 2, y: cy - d / 2 },
            { x: cx + w / 2, y: cy - d / 2 },
            { x: cx + w / 2, y: cy + d / 2 },
            { x: cx - w / 2, y: cy + d / 2 },
            { x: cx - w / 2, y: cy - d / 2 },
          ]],
          height: 8 + hash2(x, z, 2) * 18 * power,
        });
      }
    }
    state.buildings = lots;
    mountBuildings(lots, look);
    state.source = "procedural";
    state.osm = { buildings: lots.length, water: 0, parks: 0, roads: 0 };
  }

  function mountOsm(model, styleKey) {
    clearCity();
    const look = lookFor(styleKey, state.zip);
    state.model = model;
    state.look = look;
    paintGround(model, look);
    mountBuildings(model.buildings, look);
    placeTrees(model);
    state.source = "osm";
    state.osm = {
      buildings: model.buildings.length,
      water: (model.water?.length || 0) + (model.waterways?.length || 0),
      parks: model.parks?.length || 0,
      roads: model.roads?.length || 0,
    };
  }

  function applyAtmosphere() {
    const look = TIMES[state.time] || TIMES.day;
    let page = new THREE.Color(look.page);
    let shade = new THREE.Color(look.shade);
    let sunI = look.sunI;
    if (state.weather === "snow") {
      page.lerp(new THREE.Color("#dfe5ea"), 0.55);
      shade.lerp(new THREE.Color("#9fadba"), 0.55);
    } else if (state.weather === "rain") {
      if (state.time === "night") {
        page.lerp(new THREE.Color("#10192d"), 0.35);
        shade.lerp(new THREE.Color("#0a1122"), 0.4);
        sunI *= 0.82;
      } else {
        page.lerp(new THREE.Color("#b9c0c4"), 0.72);
        shade.lerp(new THREE.Color("#7e878e"), 0.72);
        sunI *= 0.28;
      }
    }
    if (state.model && state.look) paintGround(state.model, state.look);
    scene.background.copy(page);
    pageMat.uniforms.uPage.value.copy(page);
    pageMat.uniforms.uShade.value.copy(shade);
    const el = THREE.MathUtils.degToRad(look.sunEl);
    const az = state.time === "night" ? 2.35 : 0.92;
    const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    sun.position.copy(sunDir.clone().multiplyScalar(90));
    sun.target.position.set(0, 0, 0);
    sun.shadow.camera.updateProjectionMatrix();
    renderer.setClearColor(page, 1);
    sun.color.set(look.sun);
    sun.intensity = sunI * 0.72;
    hemi.intensity = state.time === "night" ? 0.55 : 1.2;
    hemi.color.set(state.time === "night" ? "#9aafd8" : "#f5f0e6");
    hemi.groundColor.set(state.time === "night" ? "#2a3858" : "#d8ccb8");
    const sunColor = new THREE.Color(look.sun).multiplyScalar(sunI);
    const skyColor = new THREE.Color(look.sky).multiplyScalar(look.skyI);
    const bounce = new THREE.Color(look.bounce).multiplyScalar(look.bounceI);
    for (const mat of [buildingMat, groundMat, treeMat]) {
      mat.uniforms.uSunDir.value.copy(sunDir);
      mat.uniforms.uSunColor.value.copy(sunColor);
      mat.uniforms.uSkyColor.value.copy(skyColor);
      mat.uniforms.uBounceColor.value.copy(bounce);
      mat.uniforms.uNight.value = look.night;
      mat.uniforms.uWet.value = state.weather === "rain" ? 0.7 : state.weather === "snow" ? 0.25 : 0;
    }
    pageMat.uniforms.uSunDir.value.copy(sunDir);
    rain.lines.visible = state.weather === "rain";
    snow.points.visible = state.weather === "snow";
    document.body.dataset.time = state.time;
    document.body.dataset.weather = state.weather;
    document.documentElement.style.setProperty("--page", `#${page.getHexString()}`);
  }

  function fitCamera(aspectOverride, keepPose = false) {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const aspect = aspectOverride || w / Math.max(1, h);
    camera.aspect = aspect;
    const portrait = aspect < 1;
    if (!keepPose) cam.targetEl = portrait ? 0.88 : 0.56;
    const az = cam.az;
    const el = cam.el;
    const wide = HALF * Math.abs(Math.cos(az)) + HALF * Math.abs(Math.sin(az));
    const deep = HALF * Math.abs(Math.sin(az)) + HALF * Math.abs(Math.cos(az));
    const tan = Math.tan(THREE.MathUtils.degToRad(10));
    const byW = (wide * (aspect < 1 ? 0.96 : 0.98)) / (tan * aspect);
    const byH = (deep * Math.sin(el) * 1.08 + 8 * 0.52) / tan;
    const distScale = portrait ? 1.18 : 1.28;
    cam.homeDist = Math.max(byW, byH) * distScale + wide * 0.45;
    cam.targetDist = cam.homeDist * cam.targetZoom;
    camera.near = Math.max(0.18, cam.dist * 0.012);
    camera.far = cam.dist + 260;
    camera.updateProjectionMatrix();
  }

  function clampZoom(value) {
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value));
  }

  function setZoom(value) {
    cam.targetZoom = clampZoom(value);
    cam.targetDist = cam.homeDist * cam.targetZoom;
    syncZoomUi();
  }

  function nudgeZoom(factor) {
    setZoom(cam.targetZoom * factor);
  }

  function resetZoom() {
    setZoom(1);
  }

  function syncZoomUi() {
    const reset = document.getElementById("zoomReset");
    if (reset) reset.hidden = Math.abs(cam.targetZoom - 1) < 0.02;
  }

  function placeCamera() {
    camera.position.set(
      Math.sin(cam.az) * Math.cos(cam.el) * cam.dist,
      Math.sin(cam.el) * cam.dist,
      Math.cos(cam.az) * Math.cos(cam.el) * cam.dist,
    );
    camera.lookAt(0, 1.4, 0);
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    fitCamera();
  }

  function pointerDistance() {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  function onPointerDown(e) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic or already-released pointers can reject capture.
    }
    if (pointers.size === 2) {
      state.dragging = false;
      pinched = true;
      pinchStartDist = pointerDistance();
      pinchStartZoom = cam.targetZoom;
      tapStart = null;
      lastTapAt = 0;
      return;
    }
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
  }
  function onPointerMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2) {
      const dist = pointerDistance();
      if (pinchStartDist > 8 && dist > 8) setZoom(pinchStartZoom * (pinchStartDist / dist));
      return;
    }
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX;
    const dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 8) tapStart = null;
    cam.targetAz -= dx * 0.005;
    cam.targetEl = Math.max(0.24, Math.min(1.45, cam.targetEl + dy * 0.004));
  }
  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStartDist = 0;
    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      state.dragging = true;
      state.lastX = remaining.x;
      state.lastY = remaining.y;
    } else {
      state.dragging = false;
    }
    if (!pinched && pointers.size === 0 && tapStart && performance.now() - tapStart.t < 280) {
      const now = performance.now();
      if (now - lastTapAt < 320) {
        resetZoom();
        lastTapAt = 0;
      } else {
        lastTapAt = now;
      }
    }
    if (pointers.size === 0) pinched = false;
    tapStart = null;
  }
  function onWheel(e) {
    e.preventDefault();
    const factor = Math.exp(e.deltaY * 0.0016);
    nudgeZoom(factor);
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  function touchDistance(touches) {
    if (touches.length < 2) return 0;
    return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  }
  canvas.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      pinched = true;
      state.dragging = false;
      pinchStartDist = touchDistance(e.touches);
      pinchStartZoom = cam.targetZoom;
    }
  }, { passive: true });
  canvas.addEventListener("touchmove", (e) => {
    if (e.touches.length < 2) return;
    e.preventDefault();
    const dist = touchDistance(e.touches);
    if (pinchStartDist > 8 && dist > 8) setZoom(pinchStartZoom * (pinchStartDist / dist));
  }, { passive: false });
  canvas.addEventListener("touchend", (e) => {
    if (e.touches.length < 2) pinchStartDist = 0;
    if (e.touches.length === 0) pinched = false;
  });
  document.getElementById("zoomIn")?.addEventListener("click", () => nudgeZoom(0.78));
  document.getElementById("zoomOut")?.addEventListener("click", () => nudgeZoom(1.28));
  document.getElementById("zoomReset")?.addEventListener("click", resetZoom);
  window.addEventListener("resize", resize);

  let raf = 0;
  function frame() {
    cam.az += (cam.targetAz - cam.az) * 0.08;
    cam.el += (cam.targetEl - cam.el) * 0.08;
    cam.zoom += (cam.targetZoom - cam.zoom) * 0.12;
    cam.targetDist = cam.homeDist * cam.targetZoom;
    cam.dist += (cam.homeDist * cam.zoom - cam.dist) * 0.14;
    camera.near = Math.max(0.18, cam.dist * 0.012);
    camera.far = cam.dist + 260;
    camera.updateProjectionMatrix();
    placeCamera();
    if (state.weather === "rain") rain.tick(0.016);
    if (state.weather === "snow") snow.tick(0.016);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  resize();
  rebuildProcedural("nyc", 1);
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
      state.styleKey = key;
      state.zip = zip;
      cam.targetAz = HOME_AZ[key] ?? 0.6;
      const loadId = ++state.loadId;
      if (!model || model.sparse || (model.buildings?.length || 0) < 10) {
        rebuildProcedural(key, power || 1);
        applyAtmosphere();
        fitCamera();
        return state.source;
      }
      if (loadId !== state.loadId) return state.source;
      mountOsm(model, key);
      applyAtmosphere();
      fitCamera();
      return state.source;
    },
    getStatus() {
      return {
        source: state.source,
        buildings: state.osm.buildings,
        water: state.osm.water,
        parks: state.osm.parks,
        roads: state.osm.roads,
        overflow: 0,
        webgl: Boolean(renderer.getContext()),
        time: state.time,
        weather: state.weather,
        zoom: cam.zoom,
        targetZoom: cam.targetZoom,
        dist: cam.dist,
        near: camera.near,
      };
    },
    zoomIn() {
      nudgeZoom(0.78);
    },
    zoomOut() {
      nudgeZoom(1.28);
    },
    resetZoom,
    setZoom,
    snapshot(opts = {}) {
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const frame = opts.frame;
      if (frame) {
        const fw = frame.width || 1488;
        const fh = frame.height || 640;
        renderer.setPixelRatio(frame.scale || 2);
        renderer.setSize(fw, fh, false);
        fitCamera(fw / fh, true);
        cam.dist = cam.homeDist * cam.zoom * (frame.fill || 0.78);
        camera.near = Math.max(0.18, cam.dist * 0.012);
        camera.far = cam.dist + 260;
        camera.updateProjectionMatrix();
        placeCamera();
      } else if (opts.hiRes) {
        const target = Number(opts.hiRes) || 2400;
        const ratio = Math.min(3, Math.max(2, target / Math.max(w, 1)));
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        fitCamera();
      }
      renderer.render(scene, camera);
      const url = canvas.toDataURL("image/png");
      if (frame || opts.hiRes) {
        resize();
        fitCamera();
        placeCamera();
        renderer.render(scene, camera);
      }
      return url;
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

function makeRain() {
  const count = 1800;
  const positions = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const x = (Math.random() - 0.5) * 70;
    const y = Math.random() * 28;
    const z = (Math.random() - 0.5) * 70;
    positions[i * 6] = x;
    positions[i * 6 + 1] = y;
    positions[i * 6 + 2] = z;
    positions[i * 6 + 3] = x + 0.08;
    positions[i * 6 + 4] = y - 0.7;
    positions[i * 6 + 5] = z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#c5d8e6", transparent: true, opacity: 0.45 }));
  lines.visible = false;
  return {
    lines,
    tick() {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        pos[i * 6 + 1] -= 0.28;
        pos[i * 6 + 4] -= 0.28;
        if (pos[i * 6 + 1] < 0) {
          const y = 22 + Math.random() * 6;
          pos[i * 6 + 1] = y;
          pos[i * 6 + 4] = y - 0.7;
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function makeSnow() {
  const count = 1200;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 70;
    positions[i * 3 + 1] = Math.random() * 24;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 70;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#f4f7fb", size: 0.12, transparent: true, opacity: 0.85 }));
  points.visible = false;
  return {
    points,
    tick() {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        pos[i * 3 + 1] -= 0.04;
        pos[i * 3] += Math.sin(pos[i * 3 + 1] + i) * 0.01;
        if (pos[i * 3 + 1] < 0) pos[i * 3 + 1] = 22;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
