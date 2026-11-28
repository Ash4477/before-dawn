import * as THREE from "three";
import { photoSet } from "./photo";

/**
 * Surface textures generated in code: a greyscale detail map (multiplied by
 * the material colour), a normal map for bumps, and a roughness map. "Wet"
 * variants add puddles that reflect the lamps. Generated once and shared.
 */

export type SurfaceKind =
  | "dirt"
  | "gravel"
  | "grass"
  | "cobbles"
  | "asphalt"
  | "plaster"
  | "stone"
  | "brick"
  | "wood"
  | "concrete"
  | "metal"
  | "bunker"
  | "tiles"
  | "roof"
  | "fabric"
  | "burlap";

const SIZE = 256;

// ---------- Noise ----------

function makeNoise(seed: number) {
  const perm = new Uint8Array(512);
  let s = seed * 9301 + 49297;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j]!, p[i]!];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]!;
  const grad = (h: number, x: number, y: number) => ((h & 1 ? -x : x) + (h & 2 ? -y : y)) * 0.7;
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  /** Tileable gradient noise with the given period. */
  const noise = (x: number, y: number, period: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X0 = ((xi % period) + period) % period;
    const Y0 = ((yi % period) + period) % period;
    const X1 = (X0 + 1) % period;
    const Y1 = (Y0 + 1) % period;
    const h = (a: number, b: number) => perm[perm[a]! + b]!;
    const u = fade(xf);
    const v = fade(yf);
    const n00 = grad(h(X0, Y0), xf, yf);
    const n10 = grad(h(X1, Y0), xf - 1, yf);
    const n01 = grad(h(X0, Y1), xf, yf - 1);
    const n11 = grad(h(X1, Y1), xf - 1, yf - 1);
    return (n00 + u * (n10 - n00) + v * (n01 + u * (n11 - n01) - (n00 + u * (n10 - n00)))) * 1.4;
  };
  /** Fractal noise in roughly -1..1, tileable over the texture. */
  const fbm = (x: number, y: number, freq: number, octaves = 4) => {
    let total = 0;
    let amp = 0.5;
    let f = freq;
    for (let o = 0; o < octaves; o++) {
      total += amp * noise(x * f, y * f, f);
      f *= 2;
      amp *= 0.5;
    }
    return total;
  };
  return { fbm, rnd };
}

// ---------- Patterns: each returns height (0..1) and shade (multiplier, around 1) ----------

interface Sample {
  height: number;
  shade: number;
  rough: number;
}

type Pattern = (u: number, v: number, n: ReturnType<typeof makeNoise>) => Sample;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Rows of blocks with mortar gaps; returns distance to the nearest gap (0 at mortar). */
function blocks(u: number, v: number, cols: number, rows: number, offset = 0.5) {
  const row = Math.floor(v * rows);
  const shift = row % 2 ? offset : 0;
  const x = u * cols + shift;
  const y = v * rows;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const edge = Math.min(fx, 1 - fx, (fy * cols) / rows, ((1 - fy) * cols) / rows);
  return { edge, id: Math.floor(x) * 31 + row * 17 };
}

const PATTERNS: Record<SurfaceKind, Pattern> = {
  dirt: (u, v, n) => {
    const big = n.fbm(u, v, 3);
    const small = n.fbm(u, v, 24, 3);
    const pebble = n.fbm(u + 3.1, v, 40, 2) > 0.32 ? 0.15 : 0;
    return { height: clamp01(0.5 + big * 0.4 + small * 0.25 + pebble), shade: 0.85 + big * 0.2 + small * 0.12 + pebble, rough: 0.95 };
  },
  gravel: (u, v, n) => {
    const stones = n.fbm(u, v, 48, 2);
    const big = n.fbm(u, v, 4);
    return { height: clamp01(0.5 + stones * 0.9), shade: 0.8 + stones * 0.35 + big * 0.1, rough: 0.9 };
  },
  grass: (u, v, n) => {
    const tufts = n.fbm(u * 1.0, v * 3, 20, 3);
    const big = n.fbm(u, v, 3);
    return { height: clamp01(0.5 + tufts * 0.6), shade: 0.82 + tufts * 0.25 + big * 0.2, rough: 0.95 };
  },
  cobbles: (u, v, n) => {
    const b = blocks(u + n.fbm(u, v, 8, 2) * 0.02, v, 8, 12, 0.5);
    const gap = clamp01(b.edge * 9);
    const tone = 0.85 + ((b.id * 0.137) % 1) * 0.25;
    return { height: gap * (0.8 + n.fbm(u, v, 30, 2) * 0.2), shade: (0.55 + gap * 0.45) * tone, rough: 0.75 + (1 - gap) * 0.2 };
  },
  asphalt: (u, v, n) => {
    const grain = n.fbm(u, v, 64, 2);
    const patches = n.fbm(u, v, 3);
    return { height: clamp01(0.5 + grain * 0.5), shade: 0.85 + grain * 0.15 + patches * 0.15, rough: 0.85 };
  },
  plaster: (u, v, n) => {
    const stains = n.fbm(u, v, 3);
    const fine = n.fbm(u, v, 32, 3);
    // Damp creeping up from the bottom of each tile.
    const damp = clamp01((v - 0.75) * 3) * (0.5 + n.fbm(u, v, 6) * 0.5);
    return { height: clamp01(0.5 + fine * 0.4), shade: 0.9 + stains * 0.12 + fine * 0.06 - damp * 0.25, rough: 0.92 };
  },
  stone: (u, v, n) => {
    const b = blocks(u + n.fbm(u, v, 6, 2) * 0.04, v + n.fbm(v, u, 6, 2) * 0.03, 3, 5, 0.45);
    const gap = clamp01(b.edge * 10);
    const tone = 0.8 + ((b.id * 0.271) % 1) * 0.3;
    const rough = n.fbm(u, v, 20, 3);
    return { height: gap * (0.75 + rough * 0.3), shade: (0.6 + gap * 0.4) * tone * (0.92 + rough * 0.12), rough: 0.95 };
  },
  brick: (u, v, n) => {
    const b = blocks(u, v, 4, 12);
    const gap = clamp01(b.edge * 14);
    const tone = 0.82 + ((b.id * 0.193) % 1) * 0.25;
    return { height: gap * 0.9, shade: (0.65 + gap * 0.35) * tone * (0.95 + n.fbm(u, v, 30, 2) * 0.1), rough: 0.9 };
  },
  wood: (u, v, n) => {
    const plank = Math.floor(u * 5);
    const fx = u * 5 - plank;
    const seam = clamp01(Math.min(fx, 1 - fx) * 30);
    const grain = Math.sin((v * 40 + n.fbm(u, v, 6, 3) * 6 + plank * 3.1) * 2) * 0.5 + 0.5;
    const tone = 0.85 + ((plank * 0.37) % 1) * 0.25;
    return { height: seam * (0.7 + grain * 0.15), shade: (0.7 + seam * 0.3) * tone * (0.88 + grain * 0.15), rough: 0.8 };
  },
  concrete: (u, v, n) => {
    const big = n.fbm(u, v, 4);
    const pores = n.fbm(u, v, 64, 2) > 0.35 ? -0.25 : 0;
    const seamY = clamp01(Math.min((v * 2) % 1, 1 - ((v * 2) % 1)) * 60);
    return {
      height: clamp01(0.55 + pores * 0.5 + n.fbm(u, v, 24, 2) * 0.15) * (0.6 + seamY * 0.4),
      shade: (0.88 + big * 0.16 + pores * 0.3) * (0.85 + seamY * 0.15),
      rough: 0.9,
    };
  },
  metal: (u, v, n) => {
    const scratches = Math.abs(n.fbm(u * 0.2, v * 6, 16, 2)) < 0.02 ? 0.25 : 0;
    const rust = clamp01(n.fbm(u, v, 5) * 2 - 0.3);
    const panel = clamp01(Math.min((u * 2) % 1, 1 - ((u * 2) % 1)) * 80);
    return { height: 0.5 * panel + 0.1, shade: (0.9 + scratches - rust * 0.3) * (0.8 + panel * 0.2), rough: 0.45 + rust * 0.45 };
  },
  bunker: (u, v, n) => {
    const band = v > 0.72 ? 0.78 : 1;
    const big = n.fbm(u, v, 3);
    const seam = clamp01(Math.min((u * 2) % 1, 1 - ((u * 2) % 1)) * 70);
    return { height: 0.4 + seam * 0.4 + n.fbm(u, v, 30, 2) * 0.1, shade: band * (0.9 + big * 0.12) * (0.85 + seam * 0.15), rough: 0.7 };
  },
  tiles: (u, v, n) => {
    const b = blocks(u, v, 4, 4, 0);
    const gap = clamp01(b.edge * 25);
    return { height: gap, shade: (0.7 + gap * 0.3) * (0.95 + n.fbm(u, v, 8) * 0.1), rough: 0.55 + (1 - gap) * 0.35 };
  },
  roof: (u, v, n) => {
    const b = blocks(u, v, 8, 10);
    const fy = (v * 10) % 1;
    const lip = clamp01(fy * 4);
    const tone = 0.85 + ((b.id * 0.29) % 1) * 0.25;
    return { height: lip * clamp01(b.edge * 12), shade: (0.6 + lip * 0.4) * tone * (0.95 + n.fbm(u, v, 20, 2) * 0.1), rough: 0.85 };
  },
  fabric: (u, v, n) => {
    const weave = Math.sin(u * SIZE * 1.2) * Math.sin(v * SIZE * 1.2) * 0.5 + 0.5;
    return { height: weave * 0.4 + 0.3, shade: 0.9 + weave * 0.08 + n.fbm(u, v, 4) * 0.1, rough: 0.95 };
  },
  burlap: (u, v, n) => {
    const weave = Math.sin(u * SIZE * 0.8) * Math.sin(v * SIZE * 0.8) * 0.5 + 0.5;
    const lumps = n.fbm(u, v, 8);
    return { height: clamp01(weave * 0.5 + lumps * 0.4 + 0.2), shade: 0.85 + weave * 0.1 + lumps * 0.15, rough: 0.98 };
  },
};

export interface SurfaceMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const cache = new Map<string, SurfaceMaps>();

/** Builds (once) the detail, normal and roughness maps for a surface. */
export function surfaceMaps(kind: SurfaceKind, wet = false): SurfaceMaps {
  const key = `${kind}|${wet}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const n = makeNoise(kind.length * 97 + kind.charCodeAt(0));
  const pattern = PATTERNS[kind];
  const height = new Float32Array(SIZE * SIZE);
  const color = new Uint8ClampedArray(SIZE * SIZE * 4);
  const rough = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const s = pattern(u, v, n);
      let shade = s.shade;
      let r = s.rough;
      if (wet) {
        // Puddles collect in the low spots: dark, smooth and reflective.
        const puddle = clamp01((n.fbm(u, v, 3) - 0.08) * 6) * clamp01((0.6 - s.height) * 3 + 0.5);
        shade *= 1 - puddle * 0.35 - 0.1;
        r = r * (1 - puddle) * 0.75 + puddle * 0.08;
      }
      const i = y * SIZE + x;
      height[i] = s.height;
      const c = Math.round(clamp01(shade / 1.3) * 255);
      color[i * 4] = color[i * 4 + 1] = color[i * 4 + 2] = c;
      color[i * 4 + 3] = 255;
      rough[i * 4] = rough[i * 4 + 2] = 0;
      rough[i * 4 + 1] = Math.round(clamp01(r) * 255);
      rough[i * 4 + 3] = 255;
    }
  }

  // Normals from the height field (wrapping, so the texture still tiles).
  const normal = new Uint8ClampedArray(SIZE * SIZE * 4);
  const strength = 2.2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const h = (xx: number, yy: number) => height[((yy + SIZE) % SIZE) * SIZE + ((xx + SIZE) % SIZE)]!;
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * SIZE + x) * 4;
      normal[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }

  const tex = (data: Uint8ClampedArray, srgb: boolean) => {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), SIZE, SIZE, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const maps = { map: tex(color, true), normalMap: tex(normal, false), roughnessMap: tex(rough, false) };
  cache.set(key, maps);
  return maps;
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A textured material: `color` sets the hue, the surface kind adds detail and
 * bumps. Wet surfaces get puddles. Shared across the game.
 */
export function surface(
  kind: SurfaceKind,
  color: number,
  opts: { wet?: boolean; metalness?: number; normal?: number } = {},
): THREE.MeshStandardMaterial {
  const key = `${kind}|${color}|${opts.wet ?? false}|${opts.metalness ?? 0}|${opts.normal ?? 1}`;
  let m = materialCache.get(key);
  if (!m) m = photoSurface(kind, color, opts) ?? undefined;
  if (m) materialCache.set(key, m);
  if (!m) {
    const maps = surfaceMaps(kind, opts.wet);
    const lift = 1.3; // the detail map is stored darkened by 1/1.3
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(lift),
      map: maps.map,
      normalMap: maps.normalMap,
      normalScale: new THREE.Vector2(opts.normal ?? 1, opts.normal ?? 1),
      roughnessMap: maps.roughnessMap,
      roughness: 1,
      metalness: opts.metalness ?? 0,
    });
    materialCache.set(key, m);
  }
  return m;
}

// ---------- Photo-scanned surfaces ----------

/** Which photo set stands in for each kind (kinds without one stay procedural). */
const PHOTO: Partial<Record<SurfaceKind, string>> = {
  dirt: "dirt",
  gravel: "gravel",
  grass: "grass",
  cobbles: "cobbles",
  plaster: "plaster",
  stone: "stone",
  brick: "brick",
  wood: "wood",
  concrete: "concrete",
  bunker: "concrete",
  metal: "metal",
  roof: "roof",
};

/**
 * The colour each kind was designed around. A caller's colour is applied
 * relative to it, so "dark plaster" or "olive paint" still shift the photo
 * texture the way they used to shift the procedural one.
 */
const REFERENCE: Partial<Record<SurfaceKind, number>> = {
  dirt: 0x4a4234,
  gravel: 0x57534b,
  grass: 0x343f2c,
  cobbles: 0x5c5850,
  plaster: 0xa49882,
  stone: 0x7d776c,
  brick: 0x7a4a38,
  wood: 0x6a5238,
  concrete: 0x807e77,
  bunker: 0x807e77,
  metal: 0x4a4c4e,
  roof: 0x6e3c2d,
};

/** Overall brightness per kind: photo albedo is truer (brighter) than the old palette. */
const GAIN: Partial<Record<SurfaceKind, number>> = { plaster: 0.8, concrete: 0.85, bunker: 0.7, grass: 0.85, cobbles: 0.9 };

/** Ground kinds get large-scale colour variation so the tiling doesn't show. */
const GROUND = new Set<SurfaceKind>(["dirt", "gravel", "grass", "cobbles"]);

function photoSurface(
  kind: SurfaceKind,
  color: number,
  opts: { wet?: boolean; metalness?: number; normal?: number },
): THREE.MeshStandardMaterial | null {
  const name = PHOTO[kind];
  const set = name ? photoSet(name) : undefined;
  if (!set) return null;
  const ref = new THREE.Color(REFERENCE[kind] ?? 0x808080);
  const c = new THREE.Color(color);
  const tint = new THREE.Color(
    THREE.MathUtils.clamp(c.r / Math.max(ref.r, 1e-3), 0.3, 1.8),
    THREE.MathUtils.clamp(c.g / Math.max(ref.g, 1e-3), 0.3, 1.8),
    THREE.MathUtils.clamp(c.b / Math.max(ref.b, 1e-3), 0.3, 1.8),
  ).multiplyScalar(GAIN[kind] ?? 1);
  const metal = opts.metalness ?? 0;
  const m = new THREE.MeshStandardMaterial({
    color: tint,
    map: set.map,
    normalMap: set.normalMap,
    normalScale: new THREE.Vector2(opts.normal ?? 1, opts.normal ?? 1),
    roughnessMap: set.orm,
    roughness: 1,
    aoMap: set.orm,
    aoMapIntensity: 0.8,
    metalnessMap: metal > 0 ? set.orm : null,
    metalness: metal,
  });
  if (opts.wet) {
    // Rain-soaked: darker and much glossier, so lamps streak across it.
    m.color.multiplyScalar(0.72);
    m.roughness = 0.5;
  }
  if (GROUND.has(kind)) breakUpTiling(m);
  return m;
}

/** Multiplies the albedo by slow world-space noise: patches of darker and lighter ground. */
function breakUpTiling(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", "varying vec3 vGroundPos;\nvoid main() {")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n  vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "void main() {",
        `varying vec3 vGroundPos;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float gNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
        }
        void main() {`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float gv = gNoise(vGroundPos.xz * 0.07) * 0.6 + gNoise(vGroundPos.xz * 0.23 + 4.1) * 0.4;
        diffuseColor.rgb *= mix(0.72, 1.18, gv);`,
      );
  };
  m.customProgramCacheKey = () => "ground-variation";
}
