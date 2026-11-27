import * as THREE from "three";

/**
 * GPU particles: every particle's position, size and fade are a function of
 * time and its own random seed, worked out in the vertex shader, so emitters
 * cost nothing on the CPU. One Points object per emitter.
 *
 * - smoke: soft puffs that rise, spread, drift with the wind and fade
 * - flame: short-lived additive tongues, yellow to red
 * - embers: tiny additive sparks that swirl upward
 * - splashes: rain hitting the ground in a ring around the camera
 */

export type ParticleKind = "smoke" | "flame" | "embers" | "splashes";

export interface EmitterOptions {
  count: number;
  /** Seconds each particle lives. */
  life: number;
  /** Upward speed (m/s). */
  rise: number;
  /** Horizontal spread at the end of life (m). */
  spread: number;
  /** Size at birth and at death (m). */
  size: [number, number];
  color: THREE.ColorRepresentation;
  /** Second colour (flames fade from color to color2). */
  color2?: THREE.ColorRepresentation;
  opacity: number;
  /** Constant wind (m/s), bends smoke columns. */
  wind?: THREE.Vector3;
  /** Emitter radius at the source (m). */
  source?: number;
}

const PRESETS: Record<Exclude<ParticleKind, "splashes">, EmitterOptions> = {
  smoke: {
    count: 40,
    life: 9,
    rise: 0.7,
    spread: 2.6,
    size: [0.8, 4.2],
    color: 0x3e434b,
    opacity: 0.34,
    wind: new THREE.Vector3(0.35, 0, 0.12),
    source: 0.25,
  },
  flame: {
    count: 46,
    life: 0.85,
    rise: 1.3,
    spread: 0.35,
    size: [0.55, 0.12],
    color: 0xffc060,
    color2: 0xff3008,
    opacity: 0.55,
    source: 0.35,
  },
  embers: {
    count: 30,
    life: 2.6,
    rise: 1.6,
    spread: 1.4,
    size: [0.05, 0.02],
    color: 0xffa040,
    opacity: 1,
    wind: new THREE.Vector3(0.2, 0, 0.1),
    source: 0.3,
  },
};

const vertexShader = /* glsl */ `
  uniform float uTime, uLife, uRise, uSpread, uSizeA, uSizeB, uOpacity, uViewH, uSource, uSwirl;
  uniform vec3 uWind;
  attribute vec4 aSeed;
  varying float vAlpha, vAge, vSeed;
  #include <fog_pars_vertex>
  void main() {
    float age = mod(uTime + aSeed.x * uLife, uLife);
    float t = age / uLife;
    // Each cycle a particle takes a new direction.
    float cycle = floor((uTime + aSeed.x * uLife) / uLife);
    float a = fract(sin(dot(aSeed.yz + cycle * 0.137, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832;
    float r = sqrt(fract(aSeed.w + cycle * 0.618));
    vec2 out2 = vec2(cos(a), sin(a)) * r;
    vec3 p = position;
    p.xz += out2 * (uSource + uSpread * t);
    p.y += uRise * age * (1.0 + aSeed.w * 0.4);
    p += uWind * age * t;
    p.x += sin(age * 3.0 + aSeed.y * 6.28) * uSwirl * t;
    p.z += cos(age * 2.6 + aSeed.z * 6.28) * uSwirl * t;
    vAge = t;
    vSeed = aSeed.y;
    vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.55, 1.0, t)) * uOpacity;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = mix(uSizeA, uSizeB, t) * projectionMatrix[1][1] * uViewH * 0.5 / max(-mvPosition.z, 0.1);
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor, uColor2;
  uniform float uSoft, uPuff, uNarrow;
  varying float vAlpha, vAge, vSeed;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    // Flames are tongues: narrow, pointed at the top (gl_PointCoord.y grows downward).
    c.x *= 1.0 + uNarrow * (1.0 - gl_PointCoord.y) * 1.6;
    float d = length(c);
    float a = smoothstep(0.5, 0.5 - uSoft, d);
    // Smoke puffs get a cloudy, uneven edge.
    a *= mix(1.0, 0.45 + 0.75 * noise(gl_PointCoord * 3.5 + vSeed * 17.0 + vAge * 1.5), uPuff);
    vec3 col = mix(uColor, uColor2, vAge);
    gl_FragColor = vec4(col, a * vAlpha);
    #include <fog_fragment>
  }`;

const _size = new THREE.Vector2();

/** A particle emitter at a fixed point. Add `.points` to the scene and call `update`. */
export class Emitter {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;

  constructor(kind: Exclude<ParticleKind, "splashes">, at: THREE.Vector3, overrides: Partial<EmitterOptions> = {}, lowSpec = false) {
    const o = { ...PRESETS[kind], ...overrides };
    const count = Math.max(4, Math.round(o.count * (lowSpec ? 0.5 : 1)));
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      pos.set([at.x, at.y, at.z], i * 3);
      seed.set([i / count, Math.random(), Math.random(), Math.random()], i * 4);
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    // Bounds big enough for the whole plume, so it isn't culled while visible.
    g.boundingSphere = new THREE.Sphere(at.clone().add(new THREE.Vector3(0, (o.rise * o.life) / 2, 0)), o.rise * o.life + o.spread + 4);
    const additive = kind !== "smoke";
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: Math.random() * 100 },
          uLife: { value: o.life },
          uRise: { value: o.rise },
          uSpread: { value: o.spread },
          uSizeA: { value: o.size[0] },
          uSizeB: { value: o.size[1] },
          uOpacity: { value: o.opacity },
          uViewH: { value: 720 },
          uSource: { value: o.source ?? 0.2 },
          uSwirl: { value: kind === "embers" ? 0.5 : kind === "smoke" ? 0.25 : 0.08 },
          uWind: { value: o.wind ?? new THREE.Vector3() },
          uColor: { value: new THREE.Color(o.color) },
          uColor2: { value: new THREE.Color(o.color2 ?? o.color) },
          uSoft: { value: kind === "embers" ? 0.25 : 0.5 },
          uPuff: { value: kind === "smoke" ? 1 : kind === "flame" ? 0.6 : 0 },
          uNarrow: { value: kind === "flame" ? 1 : 0 },
        },
      ]),
    });
    this.points = new THREE.Points(g, this.material);
    this.points.renderOrder = additive ? 4 : 3;
    this.points.onBeforeRender = (renderer) => {
      this.material.uniforms.uViewH!.value = renderer.getDrawingBufferSize(_size).y;
    };
  }

  update(dt: number): void {
    this.material.uniforms.uTime!.value += dt;
  }

  /** Smoke from burning things lit orange from below, for instance. */
  setColor(c: THREE.ColorRepresentation): void {
    (this.material.uniforms.uColor!.value as THREE.Color).set(c);
  }
}

const splashVertex = /* glsl */ `
  uniform float uTime, uViewH, uRadius;
  uniform vec3 uCam;
  attribute vec4 aSeed;
  varying float vAlpha;
  #include <fog_pars_vertex>
  void main() {
    float life = 0.45;
    float age = mod(uTime + aSeed.x * life, life);
    float cycle = floor((uTime + aSeed.x * life) / life);
    // A new random spot on the ground each cycle, in a square that travels with the camera.
    vec2 rnd = fract(sin(vec2(dot(aSeed.yz + cycle * 0.31, vec2(12.99, 78.23)), dot(aSeed.zw + cycle * 0.17, vec2(39.35, 11.13)))) * 43758.55);
    vec2 xz = uCam.xz + (rnd - 0.5) * 2.0 * uRadius;
    vec3 p = vec3(xz.x, 0.03 + age * 0.4 * (1.0 - age / life), xz.y);
    float t = age / life;
    vAlpha = (1.0 - t) * smoothstep(uRadius, uRadius * 0.4, distance(xz, uCam.xz));
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = mix(0.03, 0.11, t) * projectionMatrix[1][1] * uViewH * 0.5 / max(-mvPosition.z, 0.1);
    #include <fog_vertex>
  }`;

const splashFragment = /* glsl */ `
  varying float vAlpha;
  #include <fog_pars_fragment>
  void main() {
    float d = length(gl_PointCoord - 0.5);
    // A thin ring, like a drop's crown seen from above.
    float ring = smoothstep(0.5, 0.38, d) * smoothstep(0.18, 0.34, d);
    gl_FragColor = vec4(vec3(0.75, 0.82, 0.9), ring * vAlpha * 0.28);
    #include <fog_fragment>
  }`;

/** Rain landing on the ground around the camera. */
export class Splashes {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;

  constructor(count: number, radius = 12) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
    this.material = new THREE.ShaderMaterial({
      vertexShader: splashVertex,
      fragmentShader: splashFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime: { value: 0 }, uViewH: { value: 720 }, uRadius: { value: radius }, uCam: { value: new THREE.Vector3() } },
      ]),
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.onBeforeRender = (renderer) => {
      this.material.uniforms.uViewH!.value = renderer.getDrawingBufferSize(_size).y;
    };
  }

  update(dt: number, camera: THREE.Camera): void {
    this.material.uniforms.uTime!.value += dt;
    (this.material.uniforms.uCam!.value as THREE.Vector3).copy(camera.position);
  }
}
