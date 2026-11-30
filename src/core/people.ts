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

// ---------- Vigil's monsters ----------

interface MonsterUniforms {
  amount: { value: number };
  time: { value: number };
}

const EYE_GEO = new THREE.SphereGeometry(0.015, 8, 6);
const EYE_MAT = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.35, 0.2), toneMapped: false, fog: false });

const MONSTER_NOISE = /* glsl */ `
  uniform float uMonster;
  uniform float uMTime;
  varying vec3 vMW;
  float mHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float mNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(mHash(i), mHash(i + vec3(1, 0, 0)), f.x), mix(mHash(i + vec3(0, 1, 0)), mHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(mHash(i + vec3(0, 0, 1)), mHash(i + vec3(1, 0, 1)), f.x), mix(mHash(i + vec3(0, 1, 1)), mHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

/**
 * Vigil's filter, in the person's own material: by uMonster the skin goes
 * charred black with glowing red veins that crawl, a red rim burns around the
 * outline, and the surface swells into lumps and spikes. At 0 the person looks
 * like themself, so the visor can let the real face bleed through.
 */
function monsterize(m: THREE.MeshStandardMaterial, u: MonsterUniforms): void {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.uniforms.uMonster = u.amount;
    shader.uniforms.uMTime = u.time;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${MONSTER_NOISE}`).replace(
      "#include <project_vertex>",
      `vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      vMW = (modelMatrix * mvPosition).xyz;
      mvPosition = modelViewMatrix * mvPosition;
      if (uMonster > 0.001) {
        float lump = mNoise(vMW * 7.0 + vec3(0.0, uMTime * 0.6, 0.0));
        float spike = pow(mNoise(vMW * 26.0 + vec3(uMTime * 0.2)), 5.0);
        mvPosition.xyz += normalize(transformedNormal) * (0.008 + 0.03 * lump + 0.11 * spike) * uMonster;
      }
      gl_Position = projectionMatrix * mvPosition;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${MONSTER_NOISE}`).replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      if (uMonster > 0.001) {
        // Charred, matte skin.
        float n = mNoise(vMW * 13.0 + vec3(0.0, -uMTime * 0.35, 0.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.009, 0.008) * (0.6 + 0.8 * n), uMonster);
        roughnessFactor = mix(roughnessFactor, 1.0, uMonster);
        metalnessFactor = mix(metalnessFactor, 0.0, uMonster);
        // Thin cracks of ember, only in patches, breathing.
        float patchy = smoothstep(0.52, 0.78, mNoise(vMW * 3.2 + vec3(uMTime * 0.05)));
        float crack = 1.0 - smoothstep(0.0, 0.018, abs(n - 0.5));
        float pulse = 0.5 + 0.5 * sin(uMTime * 2.4 + vMW.y * 6.0);
        // A thin burning edge around the outline.
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 5.0);
        totalEmissiveRadiance += (vec3(1.0, 0.16, 0.05) * crack * patchy * (0.6 + pulse) * 1.3 + vec3(0.9, 0.07, 0.03) * rim * 0.9) * uMonster;
      }`,
    );
  };
  m.customProgramCacheKey = () => `${prevKey}|monster-v2`;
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

/** Where the hands hold each long gun, in the gun's own space (metres; barrel toward -Z, standing on y = 0). */
const HOLD_POINTS: Record<"carbine" | "rifle", { grip: THREE.Vector3; fore: THREE.Vector3 }> = {
  carbine: { grip: new THREE.Vector3(0, 0.2, 0.03), fore: new THREE.Vector3(0, 0.27, -0.2) },
  rifle: { grip: new THREE.Vector3(0, 0.05, 0.2), fore: new THREE.Vector3(0, 0.05, -0.15) },
};
const _x = new THREE.Vector3(1, 0, 0);
const _z = new THREE.Vector3(0, 0, 1);

/** The barrel tip in the rifle's own space: the middle of the vertices at its far (-Z) end. */
const muzzleCache = new Map<string, THREE.Vector3>();
function muzzleOf(rifle: THREE.Object3D, key: string): THREE.Vector3 {
  const hit = muzzleCache.get(key);
  if (hit) return hit;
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
  muzzleCache.set(key, c);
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

  // How much Vigil's monster filter has this person (0 = themself, 1 = the full monster).
  const mon: MonsterUniforms = { amount: { value: 0 }, time: { value: Math.random() * 100 } };
  let monsterTarget = 0;
  let monsterSnap = false;
  let bodyAmount = 0;
  let twitch = 0;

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
      // Each person owns their materials, so Vigil can turn one of them into a monster.
      return (m as THREE.MeshStandardMaterial).clone();
    };
    const haunt = (m: THREE.Material): THREE.Material => (monsterize(m as THREE.MeshStandardMaterial, mon), m);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(recolour).map(haunt) : haunt(recolour(mesh.material));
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
      new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff1a12, emissiveIntensity: 1.1 }),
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
  // The Concord carry the carbine; Vessans an old Lee-Enfield.
  const gunName = spec.gun === "carbine" && lib.gear.has("carbine") ? "carbine" : "rifle";
  if (spec.prop === "rifle" && lib.gear.has(gunName) && gripR && gripL && chest) {
    rifle = lib.gear.get(gunName)!.clone();
    muzzle = new THREE.Object3D();
    muzzle.position.copy(muzzleOf(rifle, gunName));
    rifle.add(muzzle);
    pose(spec.firstPerson ? "aim" : "armedIdle");
    const r = posOf(gripR, 1.2);
    const l = posOf(gripL, 1.3);
    // Two contact points in the gun's own space: the pistol grip goes in the right hand, the
    // fore-end in the left. The gun is turned so the line between them runs hand to hand,
    // top up, and moved so the grip sits in the right hand.
    const { grip, fore } = HOLD_POINTS[gunName];
    const ga = fore.clone().sub(grip).normalize();
    const gUp = new THREE.Vector3(0, 1, 0).addScaledVector(ga, -ga.y).normalize();
    const gunFrame = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(gUp, ga), gUp, ga);
    const wa = l.clone().sub(r).normalize();
    const wUp = new THREE.Vector3(0, 1, 0).addScaledVector(wa, -wa.y).normalize();
    const handFrame = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(wUp, wa), wUp, wa);
    const turn = handFrame.multiply(gunFrame.invert());
    const pos = r.clone().sub(grip.clone().applyMatrix4(turn));
    rifle.matrix.copy(turn).setPosition(pos);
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

  // The monster's eyes: two red points where the person's eyes are.
  const eyes = new THREE.Group();
  const headBone = bone(model, "Head");
  if (headBone) {
    pose("idle");
    const hp = posOf(headBone, 1.6);
    for (const side of [-1, 1]) {
      const e = new THREE.Mesh(EYE_GEO, EYE_MAT);
      e.position.set(hp.x + side * 0.034 * s, hp.y + 0.085 * s, hp.z - 0.1 * s);
      e.scale.setScalar(s);
      eyes.add(e);
    }
    root.add(eyes);
    root.updateMatrixWorld(true);
    headBone.attach(eyes);
    eyes.visible = false;
  }
  // Rotations layered on top of the animation (monster hunch, recoil). The mixer only rewrites a
  // bone when its animated value changes, so a held pose would keep stacking them: each frame
  // starts by undoing the last frame's layer.
  const layered = new Map<THREE.Object3D, THREE.Quaternion>();
  const layer = (b: THREE.Object3D | null, axis: THREE.Vector3, angle: number) => {
    if (!b || !angle) return;
    if (!layered.has(b)) layered.set(b, b.quaternion.clone());
    b.quaternion.multiply(_q.setFromAxisAngle(axis, angle));
  };
  const unlayer = () => {
    for (const [b, q] of layered) b.quaternion.copy(q);
    layered.clear();
  };

  const deform = {
    spine: bone(model, "Spine1"),
    chestB: bone(model, "Spine2"),
    neck: bone(model, "Neck"),
    head: headBone,
    arms: ["LeftArm", "RightArm", "LeftForeArm", "RightForeArm"].map((n) => bone(model, n)).filter((b): b is THREE.Object3D => !!b),
    hands: ["LeftHand", "RightHand"].map((n) => bone(model, n)).filter((b): b is THREE.Object3D => !!b),
    shoulders: ["LeftShoulder", "RightShoulder"].map((n) => bone(model, n)).filter((b): b is THREE.Object3D => !!b),
  };
  /** Bends and stretches the body into Vigil's monster, by `k` (after the animation has posed it). */
  const monsterPose = (k: number, dt: number) => {
    mon.time.value += dt;
    const bend = (b: THREE.Object3D | null, a: number) => layer(b, _x, a);
    bend(deform.spine, 0.3 * k);
    bend(deform.chestB, 0.22 * k);
    bend(deform.neck, 0.4 * k);
    bend(deform.head, -0.55 * k + (twitch > 0 ? (Math.random() - 0.5) * 0.6 * k : 0));
    for (const b of deform.shoulders) layer(b, _z, (b.name.startsWith("Left") ? -0.25 : 0.25) * k);
    for (const b of deform.arms) b.scale.set(1, 1 + 0.28 * k, 1);
    for (const b of deform.hands) b.scale.setScalar(1 + 0.6 * k);
    deform.head?.scale.setScalar(1 - 0.1 * k);
  };

  // Setup posed the body several times; start the real animation from nothing.
  mixer.stopAllAction();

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
    setMonster(amount: number, instant = false) {
      monsterTarget = amount;
      monsterSnap = instant;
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
      unlayer();
      mixer.update(dt);
      // Vigil's monster: eases in and out, unless the visor is glitching (then it jumps).
      // The skin flips at once when the visor glitches; the body eases, so a stuttering
      // filter reads as a glitch on the glass, not a person jerking about.
      mon.amount.value = monsterSnap ? monsterTarget : THREE.MathUtils.damp(mon.amount.value, monsterTarget, 6, dt);
      bodyAmount = THREE.MathUtils.damp(bodyAmount, monsterTarget, monsterSnap ? 2.5 : 6, dt);
      if (bodyAmount > 0.001 || mon.amount.value > 0.001 || deform.head?.scale.x !== 1) {
        // Monsters move in fits: now and then a twitch of the head.
        twitch = twitch > 0 ? twitch - dt : Math.random() < dt * 0.6 * bodyAmount ? 0.12 : 0;
        monsterPose(bodyAmount, dt);
        eyes.visible = mon.amount.value > 0.45;
      }
      // Recoil: the chest snaps back and settles over about a fifth of a second.
      if (kick > 0.001 && chest) {
        layer(chest, _x, -0.09 * kick);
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
