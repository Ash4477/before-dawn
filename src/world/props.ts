import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * The environment models (public/models/environment.glb, built by
 * scripts/build-env.mjs): house pieces, trees, rocks and props. Each model is
 * one named root. Worlds place them through Kit.place(), which draws every
 * copy of a model as one instanced mesh per material.
 */

export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** The part's transform inside the model (includes the model's scale). */
  matrix: THREE.Matrix4;
}

export interface PropModel {
  name: string;
  parts: PropPart[];
  /** Bounds in model space, after the model's scale. */
  bounds: THREE.Box3;
}

export interface PropLibrary {
  get(name: string): PropModel | undefined;
  /** Shared materials by glTF name (MegaKit surfaces like "MI_Plaster"). */
  material(name: string): THREE.MeshStandardMaterial | undefined;
  names(): string[];
}

let library: PropLibrary | null = null;

export function propLibrary(): PropLibrary | null {
  return library;
}

const URL = `${import.meta.env.BASE_URL}models/environment.glb`;
/** Photo-scanned props (scripts/build-photoprops.mjs); a name here replaces the same model in environment.glb. */
const PHOTO_URL = `${import.meta.env.BASE_URL}models/photoprops.glb`;

/** Loads the environment models if they exist; resolves with null otherwise (box worlds). */
export async function loadPropLibrary(): Promise<PropLibrary | null> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const load = (url: string) => new Promise<{ scene: THREE.Group } | null>((resolve) => loader.load(url, resolve, undefined, () => resolve(null)));
  const [gltf, photo] = await Promise.all([load(URL), load(PHOTO_URL)]);
  if (!gltf) return null;

  const models = new Map<string, PropModel>();
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const inverse = new THREE.Matrix4();
  const roots = [gltf.scene, ...(photo ? [photo.scene] : [])];
  for (const root of roots) root.updateMatrixWorld(true);
  for (const node of roots.flatMap((r) => [...r.children])) {
    // Parts are expressed relative to the model's parent, so the model's own scale is kept.
    inverse.copy(node.parent!.matrixWorld).invert();
    const parts: PropPart[] = [];
    const bounds = new THREE.Box3();
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (!materials.has(std.name)) materials.set(std.name, std);
        tune(std);
      }
      const matrix = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(matrix));
      parts.push({ geometry: mesh.geometry, material: mats[0]!, matrix });
    });
    models.set(node.name, { name: node.name, parts, bounds });
  }
  library = {
    get: (name) => models.get(name),
    material: (name) => materials.get(name),
    names: () => [...models.keys()],
  };
  console.info(`[props] ${models.size} models, ${materials.size} materials`);
  return library;
}

const tuned = new WeakSet<THREE.Material>();

/**
 * The pack colours are bright and toy-like. Pull flat-coloured materials
 * toward a muted, war-weary palette so they sit next to the textured houses.
 */
function tune(m: THREE.MeshStandardMaterial): void {
  if (tuned.has(m)) return;
  tuned.add(m);
  // Pack models carry their (already muted) colours in the vertices.
  if (m.vertexColors) return;
  if (m.name.startsWith("PH_")) {
    // Photo-scanned props: already realistic; just keep them from glowing under the night grade.
    if (m.map) m.map.anisotropy = 4;
    m.color.multiplyScalar(0.85);
    return;
  }
  if (m.map) {
    // Textured MegaKit surfaces: a little darker and dustier for a village at war.
    m.map.anisotropy = 4;
    if (/RoundTiles/.test(m.name)) {
      m.color.setRGB(0.62, 0.55, 0.52);
      desaturate(m, 0.45);
    } else if (/Wood/.test(m.name)) {
      m.color.multiplyScalar(0.6);
      desaturate(m, 0.5);
    } else {
      m.color.multiplyScalar(0.82);
      desaturate(m, 0.8);
    }
    return;
  }
  const c = m.color;
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s * 0.6, hsl.l > 0.75 ? hsl.l * 0.62 : hsl.l * 0.82);
  m.roughness = Math.max(m.roughness, 0.85);
  m.metalness = Math.min(m.metalness, 0.2);
}

/** Mixes a textured material's colour toward grey (amount 1 = unchanged). */
function desaturate(m: THREE.MeshStandardMaterial, amount: number): void {
  m.userData.saturation = amount;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.saturation = { value: m.userData.saturation as number };
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "uniform float saturation;\nvoid main() {")
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\n  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, saturation);",
      );
  };
  m.customProgramCacheKey = () => `desat${amount}`;
}

const surfaces = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A MegaKit surface (e.g. "MI_Plaster") for plain boxes: a copy of the
 * material sharing its textures, tinted, optionally wet. Null without models.
 */
export function kitSurface(name: string, tint = 0xffffff, o: { wet?: boolean } = {}): THREE.MeshStandardMaterial | null {
  const base = library?.material(name);
  if (!base) return null;
  const key = `${name}|${tint}|${o.wet ?? false}`;
  let m = surfaces.get(key);
  if (!m) {
    m = base.clone();
    if (base.userData.saturation !== undefined) desaturate(m, base.userData.saturation as number);
    m.color.multiply(new THREE.Color(tint));
    if (o.wet) {
      m.roughness *= 0.55;
      m.color.multiplyScalar(0.8);
    }
    surfaces.set(key, m);
  }
  return m;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A placement transform: position, turn about Y, uniform or per-axis scale. */
export function placement(x: number, y: number, z: number, rotY = 0, scale: number | [number, number, number] = 1): THREE.Matrix4 {
  _q.setFromAxisAngle(UP, rotY);
  _p.set(x, y, z);
  if (typeof scale === "number") _s.set(scale, scale, scale);
  else _s.set(...scale);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

/**
 * Collects placements and turns them into instanced meshes: one per model
 * part, so a hundred trees cost a couple of draw calls.
 */
export class PropBatch {
  private placed = new Map<string, { name: string; shadow: boolean; list: THREE.Matrix4[] }>();

  constructor(private readonly lib: PropLibrary) {}

  /**
   * Queues one copy of a model. `chunk` (metres) groups copies by map area so
   * the ones off screen are culled; `shadow: false` keeps them out of the shadow map.
   */
  add(name: string, matrix: THREE.Matrix4, o: { shadow?: boolean; chunk?: number } = {}): PropModel | undefined {
    const model = this.lib.get(name);
    if (!model) {
      console.warn(`[props] no model "${name}"`);
      return undefined;
    }
    const shadow = o.shadow ?? true;
    let key = `${name}|${shadow ? 1 : 0}`;
    if (o.chunk) {
      const x = matrix.elements[12]!;
      const z = matrix.elements[14]!;
      key += `|${Math.floor(x / o.chunk)},${Math.floor(z / o.chunk)}`;
    }
    let entry = this.placed.get(key);
    if (!entry) this.placed.set(key, (entry = { name, shadow, list: [] }));
    entry.list.push(matrix);
    return model;
  }

  /** Builds the instanced meshes into `parent`. */
  flush(parent: THREE.Object3D, o: { shadows: boolean; noShadow?: (name: string) => boolean }): void {
    for (const { name, shadow, list } of this.placed.values()) {
      const model = this.lib.get(name)!;
      const cast = o.shadows && shadow && !(o.noShadow?.(name) ?? false);
      for (const part of model.parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((m, i) => mesh.setMatrixAt(i, _m.multiplyMatrices(m, part.matrix)));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = cast;
        mesh.receiveShadow = o.shadows;
        mesh.name = name;
        parent.add(mesh);
      }
    }
    this.placed.clear();
  }
}
