/** Shared cut-paper lighting for the ground, buildings and trees. */
export const PAPER_LIGHT = `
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

/**
 * Pop-up-book motion. Buildings rise outward from the centre, stretch with the rent,
 * and hop when the verdict lands. The shadow pass runs the same code so shadows match.
 */
export const POPUP = `
  uniform float uGrow;
  uniform float uFold;
  uniform float uStretch;
  uniform float uSlam;
  float popAt(vec3 origin) {
    float t = clamp((uGrow - length(origin.xy) * 0.036 - origin.z * 0.3) / 0.85, 0.0, 1.0);
    float spring = t <= 0.0 ? 0.0 : 1.0 + pow(2.0, -9.0 * t) * sin((t * 9.0 - 0.75) * 2.0944) * (1.0 - step(1.0, t));
    float fold = clamp(uFold * 1.7 - length(origin.xy) * 0.016, 0.0, 1.0);
    return spring * (1.0 - fold * fold);
  }
  float hopAt(vec3 origin) {
    float t = uSlam - length(origin.xy) * 0.011;
    if (t <= 0.0) return 0.0;
    return exp(-t * 4.2) * abs(sin(t * 10.0)) * (0.9 + origin.z * 0.9);
  }
`;

/** Soft shadows with or without hardware depth comparison. */
export const SOFT_SHADOW = `
  float softMask() {
    #if defined(SHADOWMAP_TYPE_BASIC) && NUM_DIR_LIGHT_SHADOWS > 0
      vec3 at = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
      if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0) return 1.0;
      float depth = at.z + directionalLightShadows[0].shadowBias;
      vec2 texel = 1.4 / directionalLightShadows[0].shadowMapSize;
      float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
      float light = 0.0;
      for (int i = 0; i < 9; i++) {
        float r = sqrt((float(i) + 0.5) / 9.0) * 1.6;
        float a = float(i) * 2.3999632 + turn;
        light += step(depth, texture2D(directionalShadowMap[0], at.xy + vec2(cos(a), sin(a)) * r * texel).r);
      }
      return light / 9.0;
    #else
      return getShadowMask();
    #endif
  }
`;
