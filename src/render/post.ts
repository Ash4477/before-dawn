import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FXAAPass } from "three/examples/jsm/postprocessing/FXAAPass.js";

/**
 * The look of the game after the 3D render: bloom on lamps, screens and the
 * visor lens, then a colour grade (the visor's drained, green-tinted view, the
 * sepia memory replay, or plain full colour), chromatic fringing when the
 * visor fractures, a vignette and fine film grain.
 */

export interface Grade {
  saturation: number;
  contrast: number;
  brightness: number;
  /** Colour multiplied in at `tintAmount`. */
  tint: [number, number, number];
  tintAmount: number;
  /** 0–1 sepia, for the memory replay. */
  sepia: number;
  /** Red/cyan channel offset in pixels, for the fractured visor. */
  chroma: number;
  vignette: number;
}

export const GRADES = {
  visor: { saturation: 0.62, contrast: 1.08, brightness: 1.0, tint: [0.82, 1.0, 0.82], tintAmount: 0.35, sepia: 0, chroma: 0, vignette: 0.5 },
  fracture: { saturation: 0.66, contrast: 1.14, brightness: 1.0, tint: [0.85, 1.0, 0.85], tintAmount: 0.3, sepia: 0, chroma: 1.6, vignette: 0.55 },
  clear: { saturation: 1.12, contrast: 1.04, brightness: 1.02, tint: [1, 0.97, 0.92], tintAmount: 0.15, sepia: 0, chroma: 0, vignette: 0.38 },
  memory: { saturation: 0.5, contrast: 1.0, brightness: 0.94, tint: [1, 0.95, 0.85], tintAmount: 0.3, sepia: 0.55, chroma: 0.4, vignette: 0.6 },
} satisfies Record<string, Grade>;

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uSaturation: { value: 1 },
    uContrast: { value: 1 },
    uBrightness: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uTintAmount: { value: 0 },
    uSepia: { value: 0 },
    uChroma: { value: 0 },
    uVignette: { value: 0.4 },
    uGrain: { value: 0.045 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime, uSaturation, uContrast, uBrightness, uTintAmount, uSepia, uChroma, uVignette, uGrain;
    uniform vec3 uTint;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 off = vec2(uChroma / uResolution.x, 0.0);
      vec3 c;
      if (uChroma > 0.0) {
        c.r = texture2D(tDiffuse, vUv + off).r;
        c.g = texture2D(tDiffuse, vUv).g;
        c.b = texture2D(tDiffuse, vUv - off).b;
      } else {
        c = texture2D(tDiffuse, vUv).rgb;
      }
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(luma), c, uSaturation);
      vec3 sepia = vec3(dot(c, vec3(0.393, 0.769, 0.189)), dot(c, vec3(0.349, 0.686, 0.168)), dot(c, vec3(0.272, 0.534, 0.131)));
      c = mix(c, sepia, uSepia);
      c = mix(c, c * uTint, uTintAmount);
      c = (c - 0.5) * uContrast + 0.5;
      c *= uBrightness;
      vec2 d = vUv - 0.5;
      float vig = smoothstep(0.85, 0.2, length(d * vec2(1.0, 0.85)));
      c *= mix(1.0, vig, uVignette);
      c += (hash(vUv * uResolution + uTime) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class PostFX {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass;
  private fxaa: FXAAPass | null = null;
  private target: Grade = { ...GRADES.visor };
  private current: Grade = { ...GRADES.visor };
  private time = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    opts: { bloom: boolean },
  ) {
    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    if (opts.bloom) {
      // Half-resolution bloom keeps it cheap; only bright things (lamps, screens, the lens) glow.
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.42, 0.45, 0.9);
      this.composer.addPass(this.bloom);
    }
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    if (opts.bloom) {
      // Antialiasing for the composed image (the canvas' own MSAA doesn't apply to render targets).
      this.fxaa = new FXAAPass();
      this.composer.addPass(this.fxaa);
    }
    this.setSize(size.x, size.y);
  }

  /** Eases toward a new grade over about a second. */
  setGrade(grade: Grade, instant = false): void {
    this.target = { ...grade };
    if (instant) this.current = { ...grade };
  }

  setSize(w: number, h: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    const pr = this.renderer.getPixelRatio();
    (this.grade.uniforms.uResolution!.value as THREE.Vector2).set(w * pr, h * pr);
  }

  render(dt: number): void {
    this.time += dt;
    const k = 1 - Math.exp(-2.5 * dt);
    const c = this.current;
    const t = this.target;
    for (const key of ["saturation", "contrast", "brightness", "tintAmount", "sepia", "chroma", "vignette"] as const) {
      c[key] += (t[key] - c[key]) * k;
    }
    c.tint = [c.tint[0] + (t.tint[0] - c.tint[0]) * k, c.tint[1] + (t.tint[1] - c.tint[1]) * k, c.tint[2] + (t.tint[2] - c.tint[2]) * k];
    const u = this.grade.uniforms;
    u.uTime!.value = this.time % 100;
    u.uSaturation!.value = c.saturation;
    u.uContrast!.value = c.contrast;
    u.uBrightness!.value = c.brightness;
    (u.uTint!.value as THREE.Vector3).set(...c.tint);
    u.uTintAmount!.value = c.tintAmount;
    u.uSepia!.value = c.sepia;
    u.uChroma!.value = c.chroma;
    u.uVignette!.value = c.vignette;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
