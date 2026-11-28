import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { flatMaterial, type AnimInput, type HumanoidSpec, type Rig } from "./humanoid";

/**
 * Realistic characters: Mixamo bodies and motion-captured animations
 * (public/models/people.glb and moves.glb, built by scripts/build-mixamo.mjs),
 * and held gear (gear.glb: Lee-Enfield rifle, radio, lantern, bucket).
 *
 * Four bodies cover the cast: a masked soldier for every Concord role, a man
 * for militia and villagers, and two women. Clothes are re-dyed per role in
 * the shader (keeping the folds), so one body serves many people.
 */

export interface PeopleLibrary {
  models: Map<string, THREE.Object3D>;
  heights: Map<string, number>;
  clips: THREE.AnimationClip[];
  gear: Map<string, THREE.Object3D>;
  /** The skeleton the clips were recorded on, in its rest pose. */
  source: THREE.Object3D;
}

let people: PeopleLibrary | null = null;

export function peopleLibrary(): PeopleLibrary | null {
  return people;
}

const BASE = `${import.meta.env.BASE_URL}models/`;

/** Loads the realistic cast if its files exist; resolves with null otherwise. */
export async function loadPeopleLibrary(): Promise<PeopleLibrary | null> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const load = (file: string) => new Promise<GLTF | null>((resolve) => loader.load(`${BASE}${file}`, resolve, undefined, () => resolve(null)));
  const [bodies, moves, gearFile] = await Promise.all([load("people.glb"), load("moves.glb"), load("gear.glb")]);
  if (!bodies || !moves) return null;
  const models = new Map<string, THREE.Object3D>();
  const heights = new Map<string, number>();
  for (const root of [...bodies.scene.children]) {
    root.removeFromParent();
    // GLTFLoader keeps node names unique per file (Hips, Hips_1, ...); clips address plain bone names.
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) o.name = o.name.replace(/_\d+$/, "");
    });
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    models.set(root.name, root);
    const box = new THREE.Box3().setFromObject(root);
    heights.set(root.name, Math.max(0.01, box.max.y - box.min.y));
  }
  const gear = new Map<string, THREE.Object3D>();
  for (const g of [...(gearFile?.scene.children ?? [])]) {
    g.removeFromParent();
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    gear.set(g.name, g);
  }
  // Some Mixamo clips keep the hips at standing height while the body lies flat; drop them to the floor (cm).
  for (const c of moves.animations) {
    const y = HIP_HEIGHT[c.name];
    const t = y === undefined ? null : c.tracks.find((t) => t.name === "Hips.position");
    if (t) for (let i = 1; i < t.values.length; i += 3) t.values[i] = y!;
  }
  moves.scene.updateMatrixWorld(true);
  people = { models, heights, clips: moves.animations, gear, source: moves.scene };
  console.info(`[people] ${[...models.keys()].join(", ")} · ${moves.animations.length} clips · gear: ${[...gear.keys()].join(", ")}`);
  return people;
}

// ---------- Animation ----------

/** Game states -> Mixamo clip names. */
const CLIPS = {
  idle: "Idle",
  armedIdle: "Rifle Idle",
  torchIdle: "Look Around",
  walk: "Walking",
  armedWalk: "Rifle Walk",
  run: "Rifle Run",
  sprint: "Rifle Run",
  crouchIdle: "Rifle Crouch Walk",
  crouchWalk: "Rifle Crouch Walk",
  aim: "Rifle Aim To Down",
  death: "Death From The Front",
  lie: "Laying Breathless",
  sit: "Sitting Idle",
  kneel: "Kneeling",
  handsUp: "Idle",
} as const;
type State = keyof typeof CLIPS;

/** States that hold one frame instead of playing (a crouch at rest, the aim pose). */
const HOLD: Partial<Record<State, number>> = { crouchIdle: 0.35, aim: 0 };
const ONCE = new Set<State>(["death", "kneel"]);
/** Fixed hip height (source cm) for clips exported with the hips left standing. */
const HIP_HEIGHT: Record<string, number> = { "Laying Breathless": 11 };
const LOCOMOTION = /walk|run/i;
const inPlaceCache = new Map<THREE.AnimationClip, THREE.AnimationClip>();

/** The game moves characters; keep walk/run cycles from drifting the hips forward. */
function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  if (!LOCOMOTION.test(clip.name)) return clip;
  let c = inPlaceCache.get(clip);
  if (c) return c;
  c = clip.clone();
  for (const t of c.tracks) {
    if (!/^Hips\.position$/.test(t.name)) continue;
    const v = t.values;
    const x0 = v[0]!;
    const z0 = v[2]!;
    for (let i = 0; i < v.length; i += 3) {
      v[i] = x0;
      v[i + 2] = z0;
    }
  }
  inPlaceCache.set(clip, c);
  return c;
}

// ---------- Retargeting ----------

const retargeted = new Map<string, THREE.AnimationClip>();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** A bone's world rotation at rest (parents above the skeleton included). */
function restWorldQuat(node: THREE.Object3D | null | undefined): THREE.Quaternion {
  const q = new THREE.Quaternion();
  if (node) node.getWorldQuaternion(q);
  return q;
}

/**
 * Bodies from different Mixamo downloads hold their bones at different rest
 * angles, so a clip recorded on one skeleton twists another. Re-express each
 * bone's rotation for the target: with C = rest offset between the two
 * skeletons, target = C(parent)^-1 * source * C(bone). Hip movement is moved
 * into the target's space and scaled to its hip height.
 */
function retarget(clip: THREE.AnimationClip, key: string, target: THREE.Object3D, source: THREE.Object3D): THREE.AnimationClip {
  const id = `${key}|${clip.uuid}`;
  const hit = retargeted.get(id);
  if (hit) return hit;
  target.updateMatrixWorld(true);
  const out = clip.clone();
  const srcHips = source.getObjectByName("Hips");
  const dstHips = target.getObjectByName("Hips");
  const hipScale =
    srcHips && dstHips ? dstHips.getWorldPosition(new THREE.Vector3()).y / Math.max(1e-6, srcHips.getWorldPosition(new THREE.Vector3()).y) : 1;
  for (const t of out.tracks) {
    const dot = t.name.lastIndexOf(".");
    const name = t.name.slice(0, dot);
    const prop = t.name.slice(dot + 1);
    const s = source.getObjectByName(name);
    const d = target.getObjectByName(name);
    if (!s || !d) continue;
    if (prop === "quaternion") {
      const Sb = restWorldQuat(s);
      const Tb = restWorldQuat(d);
      const Sp = restWorldQuat(s.parent);
      const Tp = restWorldQuat(d.parent);
      // left = Tp^-1 * Sp ; right = Sb^-1 * Tb
      const left = Tp.clone().invert().multiply(Sp);
      const right = Sb.clone().invert().multiply(Tb);
      const v = t.values;
      for (let i = 0; i < v.length; i += 4) {
        _qa.fromArray(v, i);
        _qb.copy(left).multiply(_qa).multiply(right);
        _qb.toArray(v, i);
      }
    } else if (prop === "position" && name === "Hips" && s.parent && d.parent) {
      // Source parent space -> world (scaled to the target's hip height) -> target parent space.
      const toWorld = s.parent.matrixWorld;
      const toTarget = _m.copy(d.parent.matrixWorld).invert();
      const v = t.values;
      const p = new THREE.Vector3();
      for (let i = 0; i < v.length; i += 3) {
        p.fromArray(v, i).applyMatrix4(toWorld).multiplyScalar(hipScale).applyMatrix4(toTarget);
        p.toArray(v, i);
      }
    }
  }
  // Only rotations and the hips move; stray position/scale tracks would stretch the target.
  out.tracks = out.tracks.filter((t) => t.name.endsWith(".quaternion") || t.name === "Hips.position");
  retargeted.set(id, out);
  return out;
}

// ---------- Clothes ----------

/**
 * Re-dyes a garment: its texture's brightness keeps the folds and seams, the
 * colour comes from the role. `clampAt` flattens bright marks (the soldier's
 * vest lettering) into the cloth.
 */
function dyed(base: THREE.Material, color: number, clampAt = 1): THREE.MeshStandardMaterial {
  const m = (base as THREE.MeshStandardMaterial).clone();
  const dye = new THREE.Color(color);
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDye = { value: dye };
    shader.uniforms.uClamp = { value: clampAt };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uDye;\nuniform float uClamp;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float lum = min(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114)), uClamp);
        diffuseColor.rgb = uDye * (0.45 + 0.9 * lum);`,
      );
  };
  m.customProgramCacheKey = () => "dyed-v1";
  m.roughness = Math.max(m.roughness, 0.8);
  return m;
}

/** Which body plays this role. */
function bodyFor(spec: HumanoidSpec): string {
  const name = spec.name ?? "";
  if (/lena/i.test(name)) return "woman";
  if (spec.prop === "bucket" || /woman|female/i.test(name)) return "woman2";
  if (spec.visorLens || spec.headwear === "helmet" || /dace|clerk/i.test(name) || spec.prop === "clipboard") return "soldier";
  return "man";
}

// ---------- The rig ----------

const TURN = Math.PI; // Mixamo bodies face +Z; the game's forward is -Z.
const _x = new THREE.Vector3(1, 0, 0);

/** The barrel tip in the rifle's own space: the middle of the vertices at its far (-Z) end. */
let muzzleCache: THREE.Vector3 | null = null;
function muzzleOf(rifle: THREE.Object3D): THREE.Vector3 {
  if (muzzleCache) return muzzleCache;
  rifle.updateMatrixWorld(true);
  const inv = rifle.matrixWorld.clone().invert();
  const pts: THREE.Vector3[] = [];
  rifle.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = inv.clone().multiply(mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
  });
  const minZ = Math.min(...pts.map((p) => p.z));
  const tip = pts.filter((p) => p.z < minZ + 0.015);
  const c = tip.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(Math.max(1, tip.length));
  muzzleCache = c;
  return c;
}
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

function bone(root: THREE.Object3D, ...names: string[]): THREE.Object3D | null {
  for (const n of names) {
    const hit = root.getObjectByName(n);
    if (hit) return hit;
  }
  return null;
}

/** Builds a realistic character for a role. */
export function createPerson(spec: HumanoidSpec, lib: PeopleLibrary): Rig {
  const key = bodyFor(spec);
  const template = lib.models.get(key) ?? [...lib.models.values()][0]!;
  const model = cloneSkinned(template);
  const s = spec.scale ?? 1;
  const female = key.startsWith("woman");
  const fit = ((female ? 1.7 : 1.8) * s) / (lib.heights.get(key) ?? 1.8);

  const root = new THREE.Group();
  const turn = new THREE.Group();
  turn.rotation.y = TURN;
  model.scale.multiplyScalar(fit);
  turn.add(model);
  root.add(turn);

  // Clothes and skin.
  const parts: THREE.Mesh[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const n = mesh.name.toLowerCase();
    const recolour = (m: THREE.Material): THREE.Material => {
      if (key === "soldier") return dyed(m, spec.top, 0.28);
      if (/shirt|coat|suit|top/.test(n)) return dyed(m, spec.top);
      if (/pants|trouser|skirt/.test(n)) return dyed(m, spec.pants);
      if (/shoe|sneaker|heel|boot/.test(n)) return dyed(m, 0x26221e, 0.6);
      return m;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolour) : recolour(mesh.material);
    mesh.userData.trueMat = mesh.material;
    parts.push(mesh);
  });

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<State, THREE.AnimationAction | null>();
  const action = (state: State): THREE.AnimationAction | null => {
    if (actions.has(state)) return actions.get(state)!;
    const raw = lib.clips.find((c) => c.name === CLIPS[state]);
    const clip = raw ? retarget(raw, key, template, lib.source) : undefined;
    let a: THREE.AnimationAction | null = null;
    if (clip) {
      // Held poses get their own action so they can sit on one frame.
      const c = HOLD[state] !== undefined ? clip.clone() : inPlace(clip);
      if (HOLD[state] !== undefined) c.name = `${clip.name}#hold`;
      a = mixer.clipAction(c);
      if (ONCE.has(state)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
    }
    actions.set(state, a);
    return a;
  };

  // Gear in character space (metres, forward -Z), then attached to bones.
  const head = bone(model, "Head");
  const chest = bone(model, "Spine2", "Spine1");
  const handR = bone(model, "RightHand");
  const gripR = bone(model, "RightHandMiddle1", "RightHand");
  const gripL = bone(model, "LeftHandMiddle1", "LeftHand");
  const armL = bone(model, "LeftArm");
  const posOf = (b: THREE.Object3D | null, fallbackY: number) =>
    b ? root.worldToLocal(b.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0, fallbackY * s, 0);
  const gear = (parent: THREE.Object3D | null, obj: THREE.Object3D) => {
    root.add(obj);
    root.updateMatrixWorld(true);
    if (parent) parent.attach(obj);
    obj.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) {
        x.castShadow = true;
        x.userData.trueMat = (x as THREE.Mesh).material;
        parts.push(x as THREE.Mesh);
      }
    });
  };

  // Measure the body in its rifle stance: where the hands are says how to hold the rifle.
  const pose = (state: State) => {
    const a = action(state);
    if (!a) return;
    mixer.stopAllAction();
    a.reset().play();
    mixer.update(0);
    root.updateMatrixWorld(true);
  };

  let lens: THREE.Mesh | null = null;
  if (spec.visorLens) {
    pose("idle");
    const hp = posOf(head, 1.65);
    // The red Vigil lens across the gas mask's eyes.
    lens = new THREE.Mesh(
      new THREE.BoxGeometry(0.15 * s, 0.03 * s, 0.015 * s),
      new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff1a12, emissiveIntensity: 2.2 }),
    );
    lens.position.set(hp.x, hp.y + 0.108 * s, hp.z - 0.15 * s);
    gear(head, lens);
  }
  if (spec.armband === "redcross" && armL) {
    pose("idle");
    const p = posOf(armL, 1.4);
    const band = new THREE.Group();
    band.add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.055 * s, 0.055 * s, 0.08 * s, 12), flatMaterial(0xf2efe6)),
      new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.05 * s, 0.012 * s), flatMaterial(0xc4251c)),
    );
    band.children[1]!.position.set(0.0, 0, -0.058 * s);
    band.position.set(p.x + 0.12 * s, p.y - 0.02 * s, p.z);
    band.rotation.z = Math.PI / 2 - 0.15;
    gear(armL, band);
  }

  // The rifle: in the hands when armed, slung on the back otherwise.
  let rifle: THREE.Object3D | null = null;
  let muzzle: THREE.Object3D | null = null;
  const inHands = new THREE.Matrix4();
  const onBack = new THREE.Matrix4();
  if (spec.prop === "rifle" && lib.gear.has("rifle") && gripR && gripL && chest) {
    rifle = lib.gear.get("rifle")!.clone();
    muzzle = new THREE.Object3D();
    muzzle.position.copy(muzzleOf(rifle));
    rifle.add(muzzle);
    pose("armedIdle");
    const r = posOf(gripR, 1.2);
    const l = posOf(gripL, 1.3);
    // Barrel from the right hand toward the left; the grip (about 0.2 m behind
    // the rifle's middle, below the bore) sits in the right hand.
    const zAxis = r.clone().sub(l).normalize(); // the rifle's +Z points to the stock
    const xAxis = new THREE.Vector3(0, 1, 0).cross(zAxis).normalize();
    const yAxis = zAxis.clone().cross(xAxis);
    const grip = new THREE.Vector3(0, 0.05, 0.2);
    const pos = r.clone().sub(xAxis.clone().multiplyScalar(grip.x)).sub(yAxis.clone().multiplyScalar(grip.y)).sub(zAxis.clone().multiplyScalar(grip.z));
    rifle.matrix.makeBasis(xAxis, yAxis, zAxis).setPosition(pos);
    rifle.matrix.decompose(rifle.position, rifle.quaternion, rifle.scale);
    gear(gripR, rifle);
    inHands.copy(rifle.matrix);
    // Slung: barrel up over the right shoulder, across the back.
    pose("idle");
    const c = posOf(chest, 1.3);
    const sling = new THREE.Object3D();
    sling.position.set(c.x + 0.05 * s, c.y - 0.15 * s, c.z + 0.2 * s);
    sling.rotation.set(-Math.PI / 2 + 0.25, 0, 0.5);
    root.add(sling);
    root.updateMatrixWorld(true);
    chest.attach(sling);
    onBack.copy(sling.matrix);
    sling.removeFromParent();
  }
  let kick = 0;
  let rifleArmed = true;
  const holdRifle = (armed: boolean) => {
    if (!rifle || armed === rifleArmed) return;
    rifleArmed = armed;
    (armed ? gripR! : chest!).add(rifle);
    rifle.matrix.copy(armed ? inHands : onBack);
    rifle.matrix.decompose(rifle.position, rifle.quaternion, rifle.scale);
  };

  // Other things carried in the right hand hang level from it.
  const held = new THREE.Group();
  const heldModel = spec.prop === "lantern" || spec.prop === "bucket" || spec.prop === "radio" ? lib.gear.get(spec.prop) : undefined;
  if (heldModel) {
    const m = heldModel.clone();
    // Lantern and bucket hang below the hand by their handles; the radio is held upright.
    const box = new THREE.Box3().setFromObject(m);
    m.position.y = spec.prop === "radio" ? -0.08 : -(box.max.y - box.min.y) + 0.02;
    held.add(m);
    if (spec.prop === "lantern") {
      const glass = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffa040, emissiveIntensity: 6 }),
      );
      glass.position.y = m.position.y + 0.11;
      held.add(glass);
    }
  } else if (spec.prop === "clipboard") {
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 0.3 * s, 0.015 * s), flatMaterial(0x8a6a44));
    board.position.set(0, -0.05 * s, -0.08 * s);
    held.add(board);
  }
  if (held.children.length) gear(null, held);

  // Bullets hit an invisible capsule, steadier than testing a skinned mesh.
  const hitbox = new THREE.Mesh(new THREE.CapsuleGeometry(0.28 * s, 1.2 * s, 4, 8), new THREE.MeshBasicMaterial());
  hitbox.position.y = 0.9 * s;
  hitbox.visible = false;
  hitbox.userData.hitbox = true;
  hitbox.userData.trueMat = hitbox.material;
  root.add(hitbox);
  parts.push(hitbox);

  mixer.stopAllAction();
  let current: THREE.AnimationAction | null = null;
  let currentState: State | null = null;

  const rig: Rig = {
    root,
    parts,
    scale: s,
    lens,
    crouch: 0,
    outlineScale: 0.018 / fit,
    muzzle,
    recoil() {
      kick = 1;
    },
    animate(dt: number, a: AnimInput) {
      rig.crouch = THREE.MathUtils.damp(rig.crouch, a.crouching || a.pose === "kneel" ? 1 : 0, 10, dt);
      const armed = a.armed && spec.prop === "rifle";
      let state: State;
      if (a.pose === "down") state = "death";
      else if (a.pose === "lie") state = "lie";
      else if (a.pose === "sit") state = "sit";
      else if (a.pose === "handsup") state = "handsUp";
      else if (a.pose === "kneel") state = "kneel";
      else if (a.crouching) state = a.speed > 0.3 ? "crouchWalk" : "crouchIdle";
      else if (a.aiming) state = a.speed > 0.3 ? "armedWalk" : "aim";
      else if (a.speed > 3.4) state = a.speed > 5.2 ? "sprint" : "run";
      else if (a.speed > 0.25) state = armed ? "armedWalk" : "walk";
      else if (spec.prop === "lantern") state = "torchIdle";
      else if (armed) state = "armedIdle";
      else state = "idle";

      // Rifle poses keep the rifle in the hands; everything else slings it.
      holdRifle(spec.prop === "rifle" && (armed || /crouch|run|sprint|aim|armed/i.test(state)) && a.pose !== "down" && a.pose !== "lie");

      const next = action(state) ?? action("idle");
      if (next && next !== current) {
        next.reset().play();
        // Raising the rifle to shoot is quick; other changes blend more slowly.
        if (current) next.crossFadeFrom(current, state === "death" ? 0.12 : state === "aim" ? 0.1 : 0.25, false);
        current = next;
        currentState = state;
      }
      if (current && currentState) {
        const hold = HOLD[currentState];
        if (hold !== undefined) {
          current.time = hold * current.getClip().duration;
          current.timeScale = 0;
        } else {
          const base = { sprint: 5.2, run: 4.2, walk: 1.5, armedWalk: 1.5, crouchWalk: 1.4 }[currentState as string] ?? 0;
          current.timeScale = base ? THREE.MathUtils.clamp(a.speed / base, 0.6, 1.6) : 1;
        }
      }
      mixer.update(dt);
      // Recoil: the chest snaps back and settles over about a fifth of a second.
      if (kick > 0.001 && chest) {
        _q.setFromAxisAngle(_x, -0.09 * kick);
        chest.quaternion.multiply(_q);
        kick *= Math.exp(-dt * 16);
      }

      if (held.children.length && handR) {
        root.updateMatrixWorld(true);
        root.worldToLocal(handR.getWorldPosition(_v));
        held.position.copy(_v);
        held.quaternion.copy(_q.identity());
        held.visible = a.pose !== "down" && a.pose !== "lie";
      }
    },
  };
  return rig;
}
