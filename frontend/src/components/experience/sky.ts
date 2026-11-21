/**
 * Procedural sky + cloud deck shared by the background dome and every cabin window, so what you see
 * through a window matches the world outside. Illustrative, not physically based.
 */
import { Color, ShaderMaterial, Vector3, type Side } from "three";

export const SKY_GLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform float uNight;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}

vec3 skyColor(vec3 dir) {
  float h = dir.y;
  vec3 col = mix(uHorizon, uZenith, smoothstep(-0.05, 0.55, h));
  float sun = max(dot(dir, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sun, 900.0) * 6.0 + pow(sun, 12.0) * 0.35) * (1.0 - uNight * 0.85);

  if (h < 0.02) {
    // An endless deck of cumulus below the aircraft, drifting aft.
    float k = 1.0 / max(0.035, -h + 0.035);
    vec2 uv = dir.xz * k * 0.42 + vec2(0.0, uTime * 0.035);
    float c = fbm(uv) * 0.75 + fbm(uv * 3.1 + 4.0) * 0.25;
    float cover = smoothstep(0.38, 0.72, c);
    float lit = clamp(0.55 + 0.45 * dot(normalize(uSunDir), vec3(0.0, 1.0, 0.0)) + (c - 0.5), 0.0, 1.0);
    vec3 cloud = mix(uCloudShade, uCloudLit, lit);
    float haze = smoothstep(0.02, -0.18, h);
    vec3 under = mix(uHorizon, uCloudShade * 0.9, haze);
    col = mix(under, cloud, cover * haze + (1.0 - haze) * 0.15);
    col = mix(col, uHorizon, smoothstep(-0.06, 0.02, h) * 0.85);
  } else {
    vec2 uv = dir.xz / (h + 0.25) * 1.1 + vec2(uTime * 0.01, 0.0);
    float wisp = smoothstep(0.58, 0.9, fbm(uv * 1.7));
    col = mix(col, uCloudLit, wisp * 0.32 * smoothstep(0.0, 0.25, h) * (1.0 - uNight * 0.7));
    float stars = step(0.9975, hash(floor(dir.xz / (h + 0.3) * 260.0))) * uNight * smoothstep(0.05, 0.4, h);
    col += vec3(stars);
  }
  return col;
}
`;

const VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    p = instanceMatrix * p;
  #endif
  vec4 world = modelMatrix * p;
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAG = /* glsl */ `
${SKY_GLSL}
uniform float uExposure;
uniform float uTint;
varying vec3 vWorld;
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 col = skyColor(dir) * uExposure;
  col = mix(col, col * vec3(0.92, 0.96, 1.05), uTint);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

interface Palette {
  zenith: string;
  horizon: string;
  sun: string;
  cloudLit: string;
  cloudShade: string;
  sunElevation: number;
  night: number;
}

const PALETTES: Palette[] = [
  { zenith: "#2a5d9a", horizon: "#bcd4ea", sun: "#fff6e0", cloudLit: "#ffffff", cloudShade: "#9fb3c8", sunElevation: 0.75, night: 0 },
  { zenith: "#2b3f6b", horizon: "#f2b77e", sun: "#ffc27a", cloudLit: "#ffd9b0", cloudShade: "#6f5c6e", sunElevation: 0.06, night: 0.1 },
  { zenith: "#03060d", horizon: "#16243b", sun: "#9fb4ff", cloudLit: "#3b4a66", cloudShade: "#0c1424", sunElevation: -0.25, night: 1 },
];

export function createSkyUniforms() {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new Vector3(-0.6, 0.4, -0.7).normalize() },
    uSunColor: { value: new Color(PALETTES[0].sun) },
    uZenith: { value: new Color(PALETTES[0].zenith) },
    uHorizon: { value: new Color(PALETTES[0].horizon) },
    uCloudLit: { value: new Color(PALETTES[0].cloudLit) },
    uCloudShade: { value: new Color(PALETTES[0].cloudShade) },
    uNight: { value: 0 },
  };
}

export type SkyUniforms = ReturnType<typeof createSkyUniforms>;

const tmpA = new Color();
const tmpB = new Color();

/** daylight: 0 = midday → 0.5 = golden hour → 1 = night */
export function applyDaylight(u: SkyUniforms, daylight: number) {
  const t = Math.min(1, Math.max(0, daylight)) * (PALETTES.length - 1);
  const i = Math.min(PALETTES.length - 2, Math.floor(t));
  const f = t - i;
  const a = PALETTES[i];
  const b = PALETTES[i + 1];
  const mix = (key: "zenith" | "horizon" | "sun" | "cloudLit" | "cloudShade", target: Color) =>
    target.copy(tmpA.set(a[key]).lerp(tmpB.set(b[key]), f));
  mix("zenith", u.uZenith.value);
  mix("horizon", u.uHorizon.value);
  mix("sun", u.uSunColor.value);
  mix("cloudLit", u.uCloudLit.value);
  mix("cloudShade", u.uCloudShade.value);
  const elev = a.sunElevation + (b.sunElevation - a.sunElevation) * f;
  u.uSunDir.value.set(-0.62, elev, -0.75).normalize();
  u.uNight.value = a.night + (b.night - a.night) * f;
}

export function createSkyMaterial(uniforms: SkyUniforms, opts: { exposure?: number; tint?: number; side?: Side } = {}) {
  return new ShaderMaterial({
    uniforms: { ...uniforms, uExposure: { value: opts.exposure ?? 1 }, uTint: { value: opts.tint ?? 0 } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: opts.side,
    depthWrite: opts.side === undefined,
    toneMapped: true,
  });
}

/** Cabin lighting presets: [ambient sky colour, ambient intensity, cove colour, cove intensity] */
export const CABIN_LIGHTING = {
  boarding: { ambient: "#fff1dc", intensity: 1.15, cove: "#ffe2b8", coveStrength: 1.4, label: "Boarding" },
  cruise: { ambient: "#dfe6ff", intensity: 0.85, cove: "#8fa8ff", coveStrength: 1.6, label: "Cruise" },
  sunset: { ambient: "#ffd2b0", intensity: 0.8, cove: "#ff9d6b", coveStrength: 1.8, label: "Sunset" },
  night: { ambient: "#5a6aa0", intensity: 0.32, cove: "#4f63ff", coveStrength: 1.1, label: "Night" },
} as const;
