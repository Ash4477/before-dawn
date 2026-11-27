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
}

export const SKIES = {
  night: { zenith: 0x05080c, horizon: 0x1a2430, ground: 0x07090b, glow: 0x2a2a35, stars: 0.6, clouds: 0.55 },
  rain: { zenith: 0x080b0e, horizon: 0x18212a, ground: 0x07090b, glow: 0x1d232a, stars: 0.0, clouds: 0.9 },
  dawn: { zenith: 0x2b3a5c, horizon: 0xe39a6e, ground: 0x2a2220, glow: 0xffc38a, stars: 0.0, clouds: 0.5 },
  memory: { zenith: 0x9fa4a6, horizon: 0xd8d2c4, ground: 0x6e6a60, glow: 0xf3ead8, stars: 0.0, clouds: 0.25 },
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
      col += vec3(step(0.9975, s) * twinkle * uStars * smoothstep(0.0, 0.25, h));
    }
    // Cloud bands drifting across.
    if (uClouds > 0.0 && h > -0.02) {
      vec2 uv = d.xz / (h + 0.25) * 1.6 + vec2(uTime * 0.01, 0.0);
      float n = fbm(uv);
      float cl = smoothstep(0.45, 0.85, n) * uClouds * smoothstep(0.0, 0.3, h + 0.05);
      vec3 cloudCol = mix(uHorizon * 0.8, uGlow, 0.25);
      col = mix(col, cloudCol, cl * 0.8);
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
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.setDawn(0);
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
