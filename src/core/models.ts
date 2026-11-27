import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildHumanoid, flatMaterial, type AnimInput, type HumanoidSpec, type Rig } from "./humanoid";

/**
 * Rigged, animated character models (glTF). The game looks for
 * `models/characters.glb` (bodies) and `models/animations.glb` (clips on the
 * same skeleton) next to index.html. If they are missing, every character
 * falls back to the box-built placeholder, so the game always runs.
 *
 * Each person is the base body, tinted for their role (uniform, medic, rail
 * worker…) with gear attached to bones: helmet or cap, rifle or lantern, and
 * the red visor lens on Concord soldiers.
 */

export interface CharacterLibrary {
  /** Body templates by name (e.g. "male", "female"); cloned per character. */
  bodies: Map<string, THREE.Object3D>;
  clips: THREE.AnimationClip[];
  /** Height of the template in its own units, used to scale to ~1.8 m. */
  heights: Map<string, number>;
}

let library: CharacterLibrary | null = null;

export function characterLibrary(): CharacterLibrary | null {
  return library;
}

const MODEL_BASE = `${import.meta.env.BASE_URL}models/`;

/** Loads the models if they exist. Resolves with null (placeholder bodies) otherwise. */
export async function loadCharacterLibrary(): Promise<CharacterLibrary | null> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const load = (file: string) =>
    new Promise<GLTF | null>((resolve) => {
      loader.load(`${MODEL_BASE}${file}`, resolve, undefined, () => resolve(null));
    });
  const [bodiesFile, animFile] = await Promise.all([load("characters.glb"), load("animations.glb")]);
  if (!bodiesFile) return null;

  const bodies = new Map<string, THREE.Object3D>();
  const heights = new Map<string, number>();
  // Each top-level child with a skinned mesh is one body template.
  const roots = bodiesFile.scene.children.filter((c) => {
    let skinned = false;
    c.traverse((o) => ((o as THREE.SkinnedMesh).isSkinnedMesh ? (skinned = true) : undefined));
    return skinned;
  });
  const templates = roots.length > 0 ? roots : [bodiesFile.scene];
  for (const t of templates) {
    const name = t.name.toLowerCase().includes("female") || t.name.toLowerCase().includes("woman") ? "female" : bodies.has("male") ? t.name : "male";
    bodies.set(name, t);
    const box = new THREE.Box3().setFromObject(t);
    heights.set(name, Math.max(0.01, box.max.y - box.min.y));
  }
  const clips = [...bodiesFile.animations, ...(animFile?.animations ?? [])];
  library = { bodies, clips, heights };
  console.info(`[models] bodies: ${[...bodies.keys()].join(", ")} · clips: ${clips.map((c) => c.name).join(", ")}`);
  return library;
}

// ---------- Clip lookup ----------

/** Candidate clip names for each state, tried in order (case-insensitive substring match). */
const CLIP_NAMES = {
  idle: ["idle_loop", "idle", "stand"],
  walk: ["walk_loop", "walk_formal", "walk"],
  run: ["jog_fwd", "jog", "run", "sprint"],
  crouchIdle: ["crouch_idle", "crouch idle", "crouch"],
  crouchWalk: ["crouch_fwd", "crouch_walk", "crouch walk", "sneak"],
  aim: ["pistol_aim", "rifle_aim", "aim", "gun_idle", "pistol_idle"],
  aimWalk: ["pistol_walk", "rifle_walk", "gun_walk"],
  death: ["death01", "death", "die", "dead"],
  sit: ["sitting_idle", "sit_idle", "sitting", "sit"],
  lie: ["lie_idle", "lying", "laying", "sleep"],
  handsUp: ["surrender", "hands_up", "handsup", "cheer"],
  kneel: ["kneel", "crouch_idle", "crouch"],
} as const;

type ClipState = keyof typeof CLIP_NAMES;

function findClip(clips: THREE.AnimationClip[], state: ClipState): THREE.AnimationClip | null {
  for (const want of CLIP_NAMES[state]) {
    const hit = clips.find((c) => c.name.toLowerCase() === want) ?? clips.find((c) => c.name.toLowerCase().includes(want));
    if (hit) return hit;
  }
  return null;
}

const LOCOMOTION = /walk|run|jog|sprint|crouch_fwd|sneak/i;

/** Keeps walk/run cycles in place: the game moves the character, not the clip. */
function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  if (!LOCOMOTION.test(clip.name)) return clip;
  const c = clip.clone();
  for (const t of c.tracks) {
    if (!/(hips|pelvis|root)[^.]*\.position$/i.test(t.name)) continue;
    const v = t.values;
    const x0 = v[0]!;
    const z0 = v[2]!;
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  return c;
}

// ---------- Bones ----------

function findBone(root: THREE.Object3D, patterns: RegExp[]): THREE.Object3D | null {
  for (const re of patterns) {
    let hit: THREE.Object3D | null = null;
    root.traverse((o) => {
      if (!hit && (o as THREE.Bone).isBone && re.test(o.name)) hit = o;
    });
    if (hit) return hit;
  }
  return null;
}

const BONES = {
  head: [/^head$/i, /head(?!.*end)/i],
  handR: [/hand[._ ]?r(?![a-z])/i, /right.?hand/i, /r.?hand/i, /hand_r/i],
  spine: [/spine.?0?2/i, /chest/i, /spine/i],
};

// ---------- Materials by role ----------

/** Recolours a cloned body so roles read at a glance. Materials are matched by name. */
function tint(root: THREE.Object3D, spec: HumanoidSpec): void {
  // A single-material body (one texture atlas) can't be split by role: leave it as authored.
  const names = new Set<string>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) names.add(m.uuid);
  });
  if (names.size < 2) return;
  const role = (name: string): number | null => {
    const n = name.toLowerCase();
    if (/skin|body|face|head/.test(n)) return spec.skin ?? null;
    if (/shirt|top|torso|jacket|coat|cloth|upper/.test(n)) return spec.top;
    if (/pant|trouser|leg|lower|short/.test(n)) return spec.pants;
    if (/shoe|boot|feet|foot/.test(n)) return 0x2a2622;
    if (/hair|brow|beard/.test(n)) return spec.headwearColor ?? null;
    return null;
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const next = mats.map((m) => {
      const std = m as THREE.MeshStandardMaterial;
      const color = role(std.name || mesh.name);
      if (color === null || !std.color) return m;
      const c = std.clone();
      c.color = new THREE.Color(color);
      // Keep any texture detail but let the role colour dominate.
      if (c.map) c.color.multiplyScalar(1.6);
      return c;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
  });
}

// ---------- Gear attached to bones ----------

function gear(spec: HumanoidSpec, unit: number): { head: THREE.Object3D[]; hand: THREE.Object3D[]; lens: THREE.Mesh | null } {
  const head: THREE.Object3D[] = [];
  const hand: THREE.Object3D[] = [];
  const m = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w / unit, h / unit, d / unit), mat);
    mesh.position.set(x / unit, y / unit, z / unit);
    mesh.castShadow = true;
    return mesh;
  };
  const hwMat = flatMaterial(spec.headwearColor ?? spec.top, { roughness: 0.8 });
  switch (spec.headwear) {
    case "helmet": {
      const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17 / unit, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), hwMat);
      helmet.scale.set(1.05, 0.85, 1.12);
      helmet.position.y = 0.1 / unit;
      helmet.castShadow = true;
      head.push(helmet, m(0.36, 0.03, 0.38, hwMat, 0, 0.1, 0));
      break;
    }
    case "cap":
      head.push(m(0.24, 0.07, 0.26, hwMat, 0, 0.16, 0), m(0.2, 0.02, 0.12, hwMat, 0, 0.13, 0.15));
      break;
    case "hood":
    case "scarf":
      head.push(m(0.3, 0.12, 0.3, hwMat, 0, spec.headwear === "hood" ? 0.12 : -0.12, -0.01));
      break;
  }
  let lens: THREE.Mesh | null = null;
  if (spec.visorLens) {
    lens = m(0.24, 0.055, 0.03, new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a2a, emissiveIntensity: 3 }), 0, 0.06, 0.13);
    lens.castShadow = false;
    head.push(lens);
  }
  const metal = flatMaterial(0x1c1d1f, { roughness: 0.45, metalness: 0.5 });
  switch (spec.prop) {
    case "rifle": {
      const rifle = new THREE.Group();
      rifle.add(m(0.06, 0.09, 0.78, metal, 0, 0, 0.18), m(0.05, 0.16, 0.06, metal, 0, -0.1, 0.06), m(0.06, 0.1, 0.22, flatMaterial(0x3a2d21), 0, -0.02, -0.25));
      hand.push(rifle);
      break;
    }
    case "lantern": {
      const glow = new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffa040, emissiveIntensity: 4 });
      hand.push(m(0.13, 0.2, 0.13, glow, 0, -0.14, 0));
      break;
    }
    case "bucket":
      hand.push(m(0.26, 0.28, 0.26, flatMaterial(0x6b6f72, { metalness: 0.3 }), 0, -0.2, 0));
      break;
    case "radio":
      hand.push(m(0.16, 0.24, 0.1, flatMaterial(0x2b2d2a), 0, -0.05, 0.05), m(0.02, 0.3, 0.02, metal, 0.05, 0.18, 0.05));
      break;
    case "clipboard":
      hand.push(m(0.22, 0.3, 0.03, flatMaterial(0x8a6a44), 0, -0.05, 0.1));
      break;
  }
  return { head, hand, lens };
}

// ---------- The rig ----------

/** Builds a rigged model body for a role, or the box placeholder when no models are loaded. */
export function createBody(spec: HumanoidSpec): Rig {
  const lib = library;
  if (!lib) return buildHumanoid(spec);
  const female = /lena|woman|female/i.test(spec.name ?? "") || spec.prop === "bucket";
  const key = female && lib.bodies.has("female") ? "female" : "male";
  const template = lib.bodies.get(key) ?? [...lib.bodies.values()][0]!;
  const model = cloneSkinned(template);
  const height = lib.heights.get(key) ?? 1.8;
  const scale = spec.scale ?? 1;
  const fit = (1.82 * scale) / height;
  const unit = fit;

  tint(model, spec);
  const root = new THREE.Group();
  model.scale.multiplyScalar(fit);
  // The model keeps its own authored transform; falling over rotates this wrapper.
  const pivot = new THREE.Group();
  pivot.add(model);
  root.add(pivot);

  const parts: THREE.Mesh[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinned bounds don't follow animation
      mesh.userData.trueMat = mesh.material;
      parts.push(mesh);
    }
  });

  const head = findBone(model, BONES.head);
  const hand = findBone(model, BONES.handR);
  // Gear is sized in metres, so divide by the bone's world scale.
  root.updateMatrixWorld(true);
  const ws = new THREE.Vector3();
  (head ?? model).getWorldScale(ws);
  const g = gear(spec, ws.x || unit);
  const headParent = head ?? model;
  for (const o of g.head) {
    headParent.add(o);
    o.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) {
        x.userData.trueMat = (x as THREE.Mesh).material;
        parts.push(x as THREE.Mesh);
      }
    });
  }
  for (const o of g.hand) {
    (hand ?? model).add(o);
    o.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) {
        x.userData.trueMat = (x as THREE.Mesh).material;
        parts.push(x as THREE.Mesh);
      }
    });
  }

  // An invisible capsule for bullets: cheaper and steadier than ray-testing a skinned mesh.
  const hitbox = new THREE.Mesh(new THREE.CapsuleGeometry(0.28 * scale, 1.2 * scale, 4, 8), new THREE.MeshBasicMaterial());
  hitbox.position.y = 0.9 * scale;
  hitbox.visible = false;
  hitbox.userData.hitbox = true;
  hitbox.userData.trueMat = hitbox.material;
  root.add(hitbox);
  parts.push(hitbox);

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<ClipState, THREE.AnimationAction>();
  const action = (state: ClipState): THREE.AnimationAction | null => {
    if (actions.has(state)) return actions.get(state)!;
    const clip = findClip(lib.clips, state);
    if (!clip) return null;
    const a = mixer.clipAction(inPlace(clip));
    if (state === "death") {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(state, a);
    return a;
  };
  let current: THREE.AnimationAction | null = null;
  let fall = 0;
  let currentState: ClipState | null = null;

  const rig: Rig = {
    root,
    parts,
    scale,
    lens: g.lens,
    crouch: 0,
    outlineScale: 0.02 / fit,
    animate(dt: number, a: AnimInput) {
      rig.crouch = THREE.MathUtils.damp(rig.crouch, a.crouching || a.pose === "kneel" ? 1 : 0, 10, dt);
      let state: ClipState;
      if (a.pose === "down") state = "death";
      else if (a.pose === "lie") state = action("lie") ? "lie" : "death";
      else if (a.pose === "sit") state = "sit";
      else if (a.pose === "handsup") state = "handsUp";
      else if (a.pose === "kneel") state = "kneel";
      else if (a.crouching) state = a.speed > 0.3 ? "crouchWalk" : "crouchIdle";
      else if (a.aiming) state = a.speed > 0.3 ? "aimWalk" : "aim";
      else if (a.speed > 3.6) state = "run";
      else if (a.speed > 0.25) state = "walk";
      else state = "idle";

      let next = action(state);
      // No death/lying clip in the pack: tip the body over by hand instead.
      const fallen = (state === "death" || state === "lie") && !next;
      fall = THREE.MathUtils.damp(fall, fallen ? 1 : 0, state === "death" ? 6 : 30, dt);
      pivot.rotation.x = -fall * (Math.PI / 2 - 0.08);
      pivot.position.y = fall * 0.15;
      if (!next) next = action(a.crouching ? "crouchIdle" : a.speed > 0.25 ? "walk" : "idle") ?? action("idle");
      if (fallen && next) next.timeScale = 0;
      if (next && next !== current) {
        next.reset().play();
        if (current) next.crossFadeFrom(current, state === "death" ? 0.15 : 0.25, false);
        current = next;
        currentState = state;
      }
      // Match the walk cycle to the real speed so feet don't slide.
      if (current && (currentState === "walk" || currentState === "run" || currentState === "crouchWalk" || currentState === "aimWalk")) {
        const base = currentState === "run" ? 4.2 : currentState === "walk" ? 1.5 : 1.2;
        current.timeScale = THREE.MathUtils.clamp(a.speed / base, 0.6, 1.6);
      } else if (current) current.timeScale = 1;
      // Lying patients: the death clip's last frame, held.
      if (state === "lie" && currentState === "death" && current) current.time = current.getClip().duration;
      mixer.update(dt);
    },
  };
  return rig;
}
