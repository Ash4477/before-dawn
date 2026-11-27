import * as THREE from "three";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/**
 * Atmosphere: the air between the camera and what it sees, done as one
 * full-screen pass over the depth buffer (before tone mapping).
 *
 * - Ground mist: exponential height fog integrated along each view ray,
 *   broken up by slowly drifting noise, so low areas fill with mist.
 * - Lamp glow: light scattered by that air around nearby lamps. For each lamp
 *   the scattering along the visible part of the ray has a closed form
 *   (atan), so halos are smooth, end at walls and cost one formula per lamp.
 * - Sun shafts at dawn: the sky seen past rooftops, smeared toward the sun.
 */

export interface Glow {
  position: THREE.Vector3;
  color: THREE.Color;
  /** Brightness of the halo (scaled by the mist density). */
  strength: number;
}

export interface MistSettings {
  color: THREE.Color;
  /** Density at ground level (per metre). */
  density: number;
  /** Ground height the mist sits on. */
  base: number;
  /** Height over which the density falls to 1/e. */
  falloff: number;
  /** 0..1: how patchy the mist is. */
  patchiness: number;
  /** How much the air scatters lamp light (independent of the mist's look). */
  scatter: number;
}

/** A world's air: mist settings, lamp glows and the sun. Worlds fill it; PostFX draws it. */
export class Atmosphere {
  readonly mist: MistSettings = {
    color: new THREE.Color(0x1a2430),
    density: 0,
    base: 0,
    falloff: 3,
    patchiness: 0.6,
    scatter: 0.6,
  };
  readonly glows: Glow[] = [];
  /** Direction toward the sun and how strong its shafts are (0 = night). */
  readonly sunDir = new THREE.Vector3(0.6, 0.1, -0.8).normalize();
  readonly sunColor = new THREE.Color(0xffc38a);
  sunAmount = 0;

  addGlow(position: THREE.Vector3, color: THREE.ColorRepresentation, strength = 1): Glow {
    const g = { position: position.clone(), color: new THREE.Color(color), strength };
    this.glows.push(g);
    return g;
  }
}

const MAX_GLOWS = 12;

const shader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uProjInv: { value: new THREE.Matrix4() },
    uViewInv: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uMistColor: { value: new THREE.Color() },
    uMist: { value: new THREE.Vector4() }, // density, base, falloff, patchiness
    uScatter: { value: 0.6 },
    uGlowPos: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3()) },
    uGlowCol: { value: Array.from({ length: MAX_GLOWS }, () => new THREE.Vector3()) },
    uGlowCount: { value: 0 },
    uSunDir: { value: new THREE.Vector3() },
    uSunCol: { value: new THREE.Vector3() },
    uSunAmount: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    #define MAX_GLOWS ${MAX_GLOWS}
    uniform sampler2D tDiffuse, tDepth;
    uniform mat4 uProjInv, uViewInv, uViewProj;
    uniform vec3 uCamPos, uMistColor, uSunDir, uSunCol;
    uniform vec4 uMist;
    uniform float uTime, uScatter, uSunAmount;
    uniform vec3 uGlowPos[MAX_GLOWS], uGlowCol[MAX_GLOWS];
    uniform int uGlowCount;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.3 + noise(p * 4.3 + 1.7) * 0.15; }
    float mistNoise(vec3 p) {
      vec2 drift = vec2(uTime * 0.35, uTime * 0.12);
      return fbm(p.xz * 0.06 + drift * 0.06 + p.y * 0.05);
    }

    vec3 worldAt(vec2 uv, float depth) {
      vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      v /= v.w;
      return (uViewInv * v).xyz;
    }

    void main() {
      vec3 scene = texture2D(tDiffuse, vUv).rgb;
      float depth = texture2D(tDepth, vUv).x;
      bool sky = depth >= 0.99999;
      vec3 far = worldAt(vUv, sky ? 0.9999 : depth);
      vec3 ray = far - uCamPos;
      float dist = sky ? 90.0 : length(ray);
      vec3 dir = normalize(ray);

      // Height fog: integral of density * exp(-(y - base) / falloff) along the ray.
      float density = uMist.x, base = uMist.y, falloff = uMist.z;
      float k = dir.y / falloff;
      float start = exp(-(uCamPos.y - base) / falloff);
      float optical = abs(k) < 1e-4 ? start * dist : start * (1.0 - exp(-k * dist)) / k;
      // Patches: sample the drifting noise near the camera, mid-way and at the surface.
      float n = mistNoise(uCamPos + dir * min(dist, 5.0)) * 0.3
              + mistNoise(uCamPos + dir * min(dist, 14.0)) * 0.4
              + mistNoise(uCamPos + dir * min(dist, 35.0)) * 0.3;
      optical *= mix(1.0, 0.25 + 1.5 * n, uMist.w);
      float mist = 1.0 - exp(-density * max(optical, 0.0));
      vec3 col = mix(scene, uMistColor, mist);

      // Lamp halos: scattering of each lamp's light along the visible ray segment.
      vec3 glow = vec3(0.0);
      for (int i = 0; i < MAX_GLOWS; i++) {
        if (i >= uGlowCount) break;
        vec3 L = uGlowPos[i] - uCamPos;
        float t0 = dot(L, dir);
        float h = max(length(L - dir * t0), 0.25);
        float seg = (atan((dist - t0) / h) - atan(-t0 / h)) / h;
        // Air near the ground is thicker; lamps sit inside the mist layer.
        float air = 0.35 + exp(-max(uGlowPos[i].y - base, 0.0) / (falloff * 2.0));
        // A lamp lights the air around it, not the whole sky: fade with the ray's distance from it.
        float reach = exp(-h * h / 14.0);
        glow += uGlowCol[i] * seg * air * reach;
      }
      col += glow * uScatter * (0.02 + density * 1.2);

      // Sun shafts: march toward the sun on screen, counting sky pixels.
      if (uSunAmount > 0.0) {
        vec4 sp = uViewProj * vec4(uCamPos + uSunDir * 100.0, 1.0);
        if (sp.w > 0.0) {
          vec2 sunUv = sp.xy / sp.w * 0.5 + 0.5;
          vec2 delta = (sunUv - vUv) / 28.0;
          vec2 uv = vUv;
          float lit = 0.0, w = 1.0;
          for (int i = 0; i < 28; i++) {
            uv += delta;
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
            lit += step(0.99999, texture2D(tDepth, uv).x) * w;
            w *= 0.95;
          }
          float facing = pow(max(dot(dir, uSunDir), 0.0), 3.0);
          col += uSunCol * lit / 14.0 * facing * uSunAmount;
        }
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

const _v = new THREE.Vector3();

/** Draws an Atmosphere. Lives in PostFX right after the scene render. */
export class AtmospherePass extends Pass {
  private quad: FullScreenQuad;
  private material: THREE.ShaderMaterial;
  atmosphere: Atmosphere | null = null;
  private time = 0;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private readonly maxGlows = MAX_GLOWS,
    private readonly depth: { depth: THREE.DepthTexture | null },
  ) {
    super();
    this.material = new THREE.ShaderMaterial({
      ...shader,
      uniforms: THREE.UniformsUtils.clone(shader.uniforms),
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  tick(dt: number): void {
    this.time += dt;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const u = this.material.uniforms;
    const a = this.atmosphere;
    u.tDiffuse!.value = readBuffer.texture;
    u.tDepth!.value = this.depth.depth;
    const cam = this.camera;
    u.uProjInv!.value.copy(cam.projectionMatrixInverse);
    u.uViewInv!.value.copy(cam.matrixWorld);
    u.uViewProj!.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    u.uCamPos!.value.setFromMatrixPosition(cam.matrixWorld);
    u.uTime!.value = this.time;
    if (a) {
      const m = a.mist;
      u.uMistColor!.value.copy(m.color);
      u.uMist!.value.set(m.density, m.base, m.falloff, m.patchiness);
      u.uScatter!.value = m.scatter;
      // The nearest lamps get a halo.
      const camPos = u.uCamPos!.value as THREE.Vector3;
      const near = a.glows
        .filter((g) => g.strength > 0)
        .map((g) => ({ g, d: _v.copy(g.position).sub(camPos).lengthSq() }))
        .sort((x, y) => x.d - y.d)
        .slice(0, this.maxGlows);
      near.forEach(({ g }, i) => {
        (u.uGlowPos!.value as THREE.Vector3[])[i]!.copy(g.position);
        (u.uGlowCol!.value as THREE.Vector3[])[i]!.set(g.color.r * g.strength, g.color.g * g.strength, g.color.b * g.strength);
      });
      u.uGlowCount!.value = near.length;
      u.uSunDir!.value.copy(a.sunDir).normalize();
      u.uSunCol!.value.set(a.sunColor.r, a.sunColor.g, a.sunColor.b);
      u.uSunAmount!.value = a.sunAmount;
    } else {
      u.uMist!.value.set(0, 0, 1, 0);
      u.uGlowCount!.value = 0;
      u.uSunAmount!.value = 0;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
