import * as THREE from "three";

/**
 * A sky dome that follows the camera: a gradient from horizon to zenith,
 * stars and a hazy moon at night, a warm glow where the sun will rise, and
 * slow-drifting cloud bands. `setDawn(0..1)` moves it from night to sunrise.
 */

export interface SkyColors {
  zenith: number;
  horizon: number;
  ground: number;
  glow: number;
  stars: number;
  clouds: number;
  /** A photographed sky (public/textures/sky) laid over the gradient, if loaded. */
  photo?: SkyPhotoKey;
  /** Its brightness against the horizon colour, and how far its colour bends to this grade (0 = photo, 1 = grade). */
  photoGain?: number;
  photoTint?: number;
  /** Where it lines up: its bright spot (moon/sun) turns to face the moon light or the sun. */
  photoFace?: "moon" | "sun";
}

type SkyPhotoKey = "night" | "sunrise" | "overcast";
interface SkyPhoto {
  texture: THREE.Texture;
  /** Azimuth (degrees, around the panorama) of the sun and of the brightest spot high in the sky. */
  sun: number;
  high: number;
  /** Mean linear colour of the sky as sampled, 10-45 degrees up. */
  level: [number, number, number];
}
const photos = new Map<SkyPhotoKey, SkyPhoto>();
let photoLow = -12;

/** Loads the sky panoramas built by scripts/build-skies.mjs (Poly Haven HDRIs, CC0). Missing files keep the painted sky. */
export async function loadSkyPhotos(): Promise<void> {
  const base = `${import.meta.env.BASE_URL}textures/sky/`;
  let manifest: { low: number; skies: Record<string, { sun: number[]; high: number[]; level: [number, number, number] }> };
  try {
    const res = await fetch(`${base}skies.json`);
    if (!res.ok) return;
    manifest = await res.json();
  } catch {
    return;
  }
  photoLow = manifest.low;
  const loader = new THREE.TextureLoader();
  await Promise.all(
    Object.entries(manifest.skies).map(([key, m]) =>
      loader
        .loadAsync(`${base}${key}.webp`)
        .then((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.ClampToEdgeWrapping;
          t.generateMipmaps = false;
          t.minFilter = THREE.LinearFilter;
          photos.set(key as SkyPhotoKey, { texture: t, sun: m.sun[0]!, high: m.high[0]!, level: m.level });
        })
        .catch(() => undefined),
    ),
  );
}

/** Directions the photos line up with (match the moon light in kit.environment and the sun below). */
const MOON_AZ = Math.atan2(-18, -12);
const SUN_AZ = Math.atan2(0.6, 0.8);
const lumOf = (c: THREE.Color | [number, number, number]) =>
  Array.isArray(c) ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

export const SKIES = {
  night: { zenith: 0x05080c, horizon: 0x1a2430, ground: 0x07090b, glow: 0x2a2a35, stars: 0.6, clouds: 0.55, photo: "night", photoGain: 1.8, photoTint: 0.6, photoFace: "moon" },
  rain: { zenith: 0x080b0e, horizon: 0x18212a, ground: 0x07090b, glow: 0x1d232a, stars: 0.0, clouds: 0.9, photo: "night", photoGain: 1.5, photoTint: 0.75, photoFace: "moon" },
  dawn: { zenith: 0x2b3a5c, horizon: 0xe39a6e, ground: 0x2a2220, glow: 0xffc38a, stars: 0.0, clouds: 0.5, photo: "sunrise", photoGain: 0.75, photoTint: 0.15, photoFace: "sun" },
  memory: { zenith: 0x9fa4a6, horizon: 0xd8d2c4, ground: 0x6e6a60, glow: 0xf3ead8, stars: 0.0, clouds: 0.25, photo: "overcast", photoGain: 0.95, photoTint: 0.5, photoFace: "sun" },
} satisfies Record<string, SkyColors>;

const vertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }`;

const fragment = /* glsl */ `
  uniform vec3 uZenith, uHorizon, uGround, uGlow, uSunDir;
  uniform float uStars, uClouds, uTime;
  // Photographed skies: A at night, B at sunrise, crossfaded by uDawn.
  uniform sampler2D uPhotoA, uPhotoB;
  uniform vec3 uScaleA, uScaleB;
  uniform float uRotA, uRotB, uUseA, uUseB, uDawn, uLow;
  varying vec3 vDir;

  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = hash(vec3(i, 0.0)), b = hash(vec3(i + vec2(1, 0), 0.0));
    float c = hash(vec3(i + vec2(0, 1), 0.0)), d = hash(vec3(i + vec2(1, 1), 0.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = h > 0.0 ? mix(uHorizon, uZenith, pow(h, 0.55)) : mix(uHorizon, uGround, pow(-h, 0.4));
    // Glow around the sun (or moon) direction.
    float g = max(dot(d, normalize(uSunDir)), 0.0);
    col += uGlow * (pow(g, 8.0) * 0.6 + pow(g, 120.0) * 1.2) * smoothstep(-0.1, 0.1, h + 0.05);
    // Stars, only above the horizon.
    if (uStars > 0.0 && h > 0.0) {
      vec3 cell = floor(d * 220.0);
      float s = hash(cell);
      float twinkle = 0.6 + 0.4 * sin(uTime * 2.0 + s * 40.0);
      col += vec3(step(0.9975, s) * twinkle * uStars * smoothstep(0.0, 0.25, h)) * (uUseA > 0.0 ? 0.35 : 1.0);
    }
    // The photographed sky, faded out toward the horizon (its ground and distant lights never show).
    float photo = 0.0;
    if (uUseA + uUseB > 0.0) {
      float elev = degrees(asin(clamp(h, -1.0, 1.0)));
      float az = atan(d.x, -d.z) / 6.28318530718;
      float v = clamp((elev - uLow) / (90.0 - uLow), 0.0, 0.999);
      vec3 a = texture2D(uPhotoA, vec2(fract(az + uRotA), v)).rgb * uScaleA;
      vec3 b = texture2D(uPhotoB, vec2(fract(az + uRotB), v)).rgb * uScaleB;
      float wa = uUseA * (1.0 - uDawn), wb = uUseB * uDawn;
      vec3 p = (a * wa + b * wb) / max(wa + wb, 1e-4);
      float fade = smoothstep(1.5, 7.0, elev) * min(wa + wb, 1.0);
      // Below the photo's treeline, its brightness still sets the sky at the horizon.
      col = mix(col, p, fade);
      photo = fade;
    }
    // Cloud bands drifting across (the photos have their own).
    if (uClouds > 0.0 && h > -0.02 && photo < 0.99) {
      vec2 uv = d.xz / (h + 0.25) * 1.6 + vec2(uTime * 0.01, 0.0);
      float n = fbm(uv);
      float cl = smoothstep(0.45, 0.85, n) * uClouds * smoothstep(0.0, 0.3, h + 0.05);
      vec3 cloudCol = mix(uHorizon * 0.8, uGlow, 0.25);
      col = mix(col, cloudCol, cl * 0.8 * (1.0 - photo));
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;
  private from: SkyColors;
  private to: SkyColors;
  private time = 0;

  constructor(night: SkyColors, dawn: SkyColors = SKIES.dawn) {
    this.from = night;
    this.to = dawn;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0.6, 0.05, -0.8) },
        uStars: { value: 0 },
        uClouds: { value: 0 },
        uTime: { value: 0 },
        uPhotoA: { value: null },
        uPhotoB: { value: null },
        uScaleA: { value: new THREE.Vector3(1, 1, 1) },
        uScaleB: { value: new THREE.Vector3(1, 1, 1) },
        uRotA: { value: 0 },
        uRotB: { value: 0 },
        uUseA: { value: 0 },
        uUseB: { value: 0 },
        uDawn: { value: 0 },
        uLow: { value: photoLow },
      },
    });
    this.bindPhoto("A", night);
    this.bindPhoto("B", dawn);
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.setDawn(0);
  }

  /** Lays a photographed sky over one end of the night-to-dawn blend, graded toward that end's colours. */
  private bindPhoto(slot: "A" | "B", grade: SkyColors): void {
    const u = this.material.uniforms;
    const p = grade.photo ? photos.get(grade.photo) : undefined;
    if (!p) return;
    u[`uPhoto${slot}`]!.value = p.texture;
    u[`uUse${slot}`]!.value = 1;
    // Turn the photo so its bright spot sits where the light comes from.
    const want = (grade.photoFace === "moon" ? MOON_AZ : SUN_AZ) / (Math.PI * 2);
    const spot = (grade.photoFace === "moon" ? p.high : p.sun) / 360;
    u[`uRot${slot}`]!.value = spot - want;
    // Brightness: the photo's sky level lands on the grade's horizon colour; tint bends its hue toward the grade.
    const horizon = new THREE.Color(grade.horizon);
    const gain = ((grade.photoGain ?? 1) * lumOf(horizon)) / Math.max(1e-4, lumOf(p.level));
    const tint = grade.photoTint ?? 0.5;
    const scale = u[`uScale${slot}`]!.value as THREE.Vector3;
    const hl = Math.max(1e-4, lumOf(horizon));
    const pl = Math.max(1e-4, lumOf(p.level));
    const ch = [horizon.r / hl / (p.level[0] / pl), horizon.g / hl / (p.level[1] / pl), horizon.b / hl / (p.level[2] / pl)];
    scale.set(gain * (1 + (ch[0]! - 1) * tint), gain * (1 + (ch[1]! - 1) * tint), gain * (1 + (ch[2]! - 1) * tint));
  }

  /** The colour at the horizon, for matching the fog. */
  readonly horizon = new THREE.Color();

  setDawn(t: number): void {
    const u = this.material.uniforms;
    const lerp = (a: number, b: number, out: THREE.Color) => out.set(a).lerp(new THREE.Color(b), t);
    lerp(this.from.zenith, this.to.zenith, u.uZenith!.value);
    lerp(this.from.horizon, this.to.horizon, u.uHorizon!.value);
    lerp(this.from.ground, this.to.ground, u.uGround!.value);
    lerp(this.from.glow, this.to.glow, u.uGlow!.value);
    u.uStars!.value = this.from.stars * (1 - t) + this.to.stars * t;
    u.uClouds!.value = this.from.clouds * (1 - t) + this.to.clouds * t;
    u.uDawn!.value = t;
    (u.uSunDir!.value as THREE.Vector3).set(0.6, -0.15 + t * 0.25, -0.8);
    this.horizon.copy(u.uHorizon!.value);
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.material.uniforms.uTime!.value = this.time;
    this.mesh.position.copy(camera.position);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
