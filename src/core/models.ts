import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { buildHumanoid, flatMaterial, type AnimInput, type HumanoidSpec, type Rig } from "./humanoid";
import { createPerson, peopleLibrary } from "./people";

/**
 * Rigged, animated characters from glTF (Quaternius Universal Base
 * Characters + Universal Animation Library, CC0). Built by
 * scripts/build-models.mjs into public/models/. If the files are missing,
 * every character falls back to the box-built placeholder.
 *
 * The base bodies come in underwear, so clothing is painted on in the shader:
 * every vertex is tagged by the bone that moves it (torso, legs, feet, skin)
 * and coloured by role. Hair is re-bound to each body's skeleton; helmets,
 * caps, vests and the visor lens ride on bones; held items follow the hand.
 */

export interface CharacterLibrary {
  bodies: Map<string, THREE.Object3D>;
  hairs: Map<string, THREE.SkinnedMesh>;
  clips: THREE.AnimationClip[];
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
    new Promise<GLTF | null>((resolve) => loader.load(`${MODEL_BASE}${file}`, resolve, undefined, () => resolve(null)));
  const [chars, anims] = await Promise.all([load("characters.glb"), load("animations.glb")]);
  if (!chars) return null;

  const bodies = new Map<string, THREE.Object3D>();
  const hairs = new Map<string, THREE.SkinnedMesh>();
  const heights = new Map<string, number>();
  restoreBoneNames(chars.scene, anims?.animations ?? []);
  for (const root of chars.scene.children) {
    const name = root.name.toLowerCase();
    if (name.startsWith("hair_")) {
      let mesh: THREE.SkinnedMesh | null = null;
      root.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
      });
      if (mesh) hairs.set(name.slice(5), mesh);
    } else {
      bodies.set(name, root);
      const box = new THREE.Box3().setFromObject(root);
      heights.set(name, Math.max(0.01, box.max.y - box.min.y));
    }
  }
  const clips = [...chars.animations, ...(anims?.animations ?? [])];
  library = { bodies, hairs, clips, heights };
  console.info(`[models] bodies: ${[...bodies.keys()].join(", ")} · hair: ${[...hairs.keys()].join(", ")} · clips: ${clips.length}`);
  return library;
}

/**
 * Every character in characters.glb shares one skeleton layout, and GLTFLoader
 * makes node names unique across the file ("pelvis", "pelvis_1", ...). Clips,
 * hair binding and gear all look bones up by name, so the suffixes come off.
 */
function restoreBoneNames(scene: THREE.Object3D, clips: THREE.AnimationClip[]): void {
  const known = new Set<string>();
  for (const clip of clips) for (const t of clip.tracks) known.add(t.name.slice(0, t.name.lastIndexOf(".")));
  const first = scene.children.find((r) => r.getObjectByProperty("isBone", true));
  first?.traverse((o) => {
    if ((o as THREE.Bone).isBone) known.add(o.name);
  });
  scene.traverse((o) => {
    if (!(o as THREE.Bone).isBone || known.has(o.name)) return;
    const base = o.name.replace(/_\d+$/, "");
    if (known.has(base)) o.name = base;
  });
}

// ---------- Clips ----------

const CLIP_NAMES = {
  idle: ["Idle_Loop", "idle"],
  armedIdle: ["Pistol_Idle_Loop", "gun_idle"],
  torchIdle: ["Idle_Torch_Loop"],
  walk: ["Walk_Loop", "walk"],
  run: ["Jog_Fwd_Loop", "jog", "run"],
  sprint: ["Sprint_Loop", "sprint"],
  crouchIdle: ["Crouch_Idle_Loop", "crouch_idle"],
  crouchWalk: ["Crouch_Fwd_Loop", "crouch_fwd"],
  aim: ["Pistol_Aim_Neutral", "aim"],
  death: ["Death01", "death"],
  sit: ["Sitting_Idle_Loop", "sitting"],
  kneel: ["Fixing_Kneeling", "kneel"],
  handsUp: ["hands_up", "surrender"],
} as const;
type ClipState = keyof typeof CLIP_NAMES;

function findClip(clips: THREE.AnimationClip[], state: ClipState): THREE.AnimationClip | null {
  for (const want of CLIP_NAMES[state]) {
    const w = want.toLowerCase();
    const hit = clips.find((c) => c.name.toLowerCase() === w) ?? clips.find((c) => c.name.toLowerCase().includes(w));
    if (hit) return hit;
  }
  return null;
}

const LOCOMOTION = /walk|jog|run|sprint|crouch_fwd/i;
const inPlaceCache = new Map<THREE.AnimationClip, THREE.AnimationClip>();

/** Keeps walk/run cycles in place: the game moves the character, not the clip. */
function inPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  if (!LOCOMOTION.test(clip.name)) return clip;
  let c = inPlaceCache.get(clip);
  if (c) return c;
  c = clip.clone();
  for (const t of c.tracks) {
    if (!/(root|pelvis)\.position$/i.test(t.name)) continue;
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

// ---------- Clothing by body region ----------

/** 0 skin, 1 top, 2 trousers, 3 boots. */
function regionForBone(name: string): number {
  const n = name.toLowerCase();
  if (/foot|ball/.test(n)) return 3;
  if (/pelvis|thigh|calf/.test(n)) return 2;
  if (/spine|clavicle|upperarm|lowerarm/.test(n)) return 1;
  return 0;
}

const regionCache = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>();

/** Tags each vertex with the region of the bone that moves it most. */
function regionAttribute(mesh: THREE.SkinnedMesh): THREE.BufferAttribute {
  const geo = mesh.geometry;
  const cached = regionCache.get(geo);
  if (cached) return cached;
  const idx = geo.attributes.skinIndex as THREE.BufferAttribute;
  const wts = geo.attributes.skinWeight as THREE.BufferAttribute;
  const bones = mesh.skeleton.bones;
  const out = new Float32Array(idx.count);
  for (let i = 0; i < idx.count; i++) {
    let best = 0;
    let bestW = -1;
    for (let k = 0; k < 4; k++) {
      const w = wts.getComponent(i, k);
      if (w > bestW) {
        bestW = w;
        best = idx.getComponent(i, k);
      }
    }
    out[i] = regionForBone(bones[best]?.name ?? "");
  }
  const attr = new THREE.BufferAttribute(out, 1);
  regionCache.set(geo, attr);
  return attr;
}

interface Outfit {
  skin: THREE.Color;
  top: THREE.Color;
  pants: THREE.Color;
  boots: THREE.Color;
}

function clothed(base: THREE.MeshStandardMaterial, outfit: Outfit): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.normalScale = new THREE.Vector2(0.55, 0.55);
  const uniforms = {
    uSkin: { value: outfit.skin },
    uTop: { value: outfit.top },
    uPants: { value: outfit.pants },
    uBoots: { value: outfit.boots },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float region;\nvarying float vRegion;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRegion = region;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vRegion;\nuniform vec3 uSkin, uTop, uPants, uBoots;")
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float rSkin = clamp(1.0 - vRegion, 0.0, 1.0);
        float rTop = clamp(1.0 - abs(vRegion - 1.0), 0.0, 1.0);
        float rPants = clamp(1.0 - abs(vRegion - 2.0), 0.0, 1.0);
        float rBoots = clamp(vRegion - 2.0, 0.0, 1.0);
        float detail = dot(diffuseColor.rgb, vec3(0.333));
        vec3 cloth = uTop * rTop + uPants * rPants + uBoots * rBoots;
        diffuseColor.rgb = diffuseColor.rgb * uSkin * rSkin + cloth * (0.82 + 0.35 * detail) * (1.0 - rSkin);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.92, clamp(vRegion, 0.0, 1.0));",
      );
  };
  m.customProgramCacheKey = () => "clothed-v1";
  return m;
}

/** Skin tint relative to the light base texture. */
function skinTint(hex: number | undefined): THREE.Color {
  const ref = new THREE.Color(0xc89878);
  const c = new THREE.Color(hex ?? 0xb08868);
  return new THREE.Color(Math.min(1.3, c.r / ref.r), Math.min(1.3, c.g / ref.g), Math.min(1.3, c.b / ref.b));
}

// ---------- Hair ----------

function hairFor(spec: HumanoidSpec, female: boolean): { style: string | null; beard: boolean; color: number } {
  const name = (spec.name ?? "").toLowerCase();
  if (name.includes("pell")) return { style: "simpleparted", beard: true, color: 0x9a948c };
  if (name.includes("lena")) return { style: "buns", beard: false, color: 0x3a2418 };
  if (spec.headwear === "helmet") return { style: "buzzed", beard: false, color: 0x2a2018 };
  if (female) return { style: "long", beard: false, color: spec.headwearColor ?? 0x3a2a1c };
  return { style: spec.headwear === "hair" ? "simpleparted" : "buzzed", beard: false, color: spec.headwearColor ?? 0x2a2018 };
}

function attachHair(lib: CharacterLibrary, body: THREE.SkinnedMesh, style: string, color: number): void {
  const tpl = lib.hairs.get(style);
  if (!tpl || !body.parent) return;
  const byName = new Map(body.skeleton.bones.map((b) => [b.name, b]));
  const bones = tpl.skeleton.bones.map((b) => byName.get(b.name) ?? body.skeleton.bones[0]!);
  const mat = (tpl.material as THREE.MeshStandardMaterial).clone();
  mat.color = new THREE.Color(color).multiplyScalar(2.2);
  const hair = new THREE.SkinnedMesh(tpl.geometry, mat);
  hair.castShadow = true;
  hair.frustumCulled = false;
  body.parent.add(hair);
  hair.bind(new THREE.Skeleton(bones, tpl.skeleton.boneInverses), body.bindMatrix);
}

// ---------- Gear helpers ----------

function findBone(root: THREE.Object3D, name: RegExp): THREE.Object3D | null {
  let hit: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (!hit && (o as THREE.Bone).isBone && name.test(o.name)) hit = o;
  });
  return hit;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/**
 * The model files face +Z; the game's forward is -Z, so bodies are turned
 * half a circle. Flip this if a different pack faces the other way.
 */
const TURN = Math.PI;

// ---------- The rig ----------

/** Builds a rigged model body for a role, or the box placeholder when no models are loaded. */
export function createBody(spec: HumanoidSpec): Rig {
  // The realistic Mixamo cast wins when it's there.
  const real = peopleLibrary();
  if (real) return createPerson(spec, real);
  const lib = library;
  if (!lib) return buildHumanoid(spec);
  const female = /lena|woman|female/i.test(spec.name ?? "") || spec.prop === "bucket";
  const key = female && lib.bodies.has("female") ? "female" : "male";
  const template = lib.bodies.get(key) ?? [...lib.bodies.values()][0]!;
  const model = cloneSkinned(template);
  const s = spec.scale ?? 1;
  const fit = ((female ? 1.72 : 1.82) * s) / (lib.heights.get(key) ?? 1.8);

  const root = new THREE.Group();
  const pivot = new THREE.Group(); // tips over when there's no death clip
  const turn = new THREE.Group();
  turn.rotation.y = TURN;
  model.scale.multiplyScalar(fit);
  turn.add(model);
  pivot.add(turn);
  root.add(pivot);

  const outfit: Outfit = {
    skin: skinTint(spec.skin),
    top: new THREE.Color(spec.top),
    pants: new THREE.Color(spec.pants),
    boots: new THREE.Color(0x221f1b),
  };

  let body: THREE.SkinnedMesh | null = null;
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    if (!body || mesh.geometry.attributes.position!.count > body.geometry.attributes.position!.count) body = mesh;
  });
  if (body) {
    const b = body as THREE.SkinnedMesh;
    b.geometry.setAttribute("region", regionAttribute(b));
    b.material = clothed(b.material as THREE.MeshStandardMaterial, outfit);
    const hair = hairFor(spec, female);
    if (hair.style && spec.headwear !== "hood") attachHair(lib, b, hair.style, hair.color);
    if (hair.beard) attachHair(lib, b, "beard", hair.color);
  }
  const parts: THREE.Mesh[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.userData.trueMat = mesh.material;
      parts.push(mesh);
    }
  });

  // Gear, placed in character space (metres, forward is -Z), then attached to bones.
  root.updateMatrixWorld(true);
  const head = findBone(model, /^head$/i);
  const chest = findBone(model, /^spine_03$/i) ?? findBone(model, /spine/i);
  const pelvis = findBone(model, /^pelvis$/i);
  const handR = findBone(model, /^hand_r$/i);
  const pos = (bone: THREE.Object3D | null, fallbackY: number) =>
    bone ? root.worldToLocal(bone.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0, fallbackY * s, 0);
  const headPos = pos(head, 1.65);
  const chestPos = pos(chest, 1.3);
  const pelvisPos = pos(pelvis, 0.95);
  const gear = (bone: THREE.Object3D | null, obj: THREE.Object3D) => {
    root.add(obj);
    root.updateMatrixWorld(true);
    if (bone) bone.attach(obj);
    obj.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) {
        x.castShadow = true;
        x.userData.trueMat = (x as THREE.Mesh).material;
        parts.push(x as THREE.Mesh);
      }
    });
  };

  const hwMat = flatMaterial(spec.headwearColor ?? spec.top, { roughness: 0.75 });
  if (spec.headwear === "helmet") {
    const g = new THREE.Group();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.155 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hwMat);
    dome.scale.set(1.0, 0.85, 1.1);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.172 * s, 0.176 * s, 0.02 * s, 18), hwMat);
    rim.scale.set(1, 1, 1.12);
    g.add(dome, rim);
    g.position.set(headPos.x, headPos.y + 0.1 * s, headPos.z + 0.005 * s);
    gear(head, g);
  } else if (spec.headwear === "cap") {
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(new THREE.CylinderGeometry(0.112 * s, 0.122 * s, 0.08 * s, 16), hwMat),
      box(0.2 * s, 0.015 * s, 0.1 * s, hwMat, 0, -0.03 * s, -0.12 * s),
    );
    g.position.set(headPos.x, headPos.y + 0.15 * s, headPos.z + 0.01 * s);
    gear(head, g);
  } else if (spec.headwear === "hood" || spec.headwear === "scarf") {
    const scarf = new THREE.Mesh(new THREE.SphereGeometry(0.135 * s, 14, 10), hwMat);
    scarf.scale.set(1.05, spec.headwear === "hood" ? 1.15 : 0.95, 1.12);
    scarf.position.set(headPos.x, headPos.y + (spec.headwear === "hood" ? 0.08 : 0.05) * s, headPos.z + 0.015 * s);
    gear(head, scarf);
  }
  let lens: THREE.Mesh | null = null;
  if (spec.visorLens) {
    lens = new THREE.Mesh(
      new THREE.BoxGeometry(0.19 * s, 0.045 * s, 0.02 * s),
      new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a2a, emissiveIntensity: 3.5 }),
    );
    lens.position.set(headPos.x, headPos.y + 0.07 * s, headPos.z - 0.135 * s);
    gear(head, lens);
  }
  if (spec.vest) {
    const vestMat = flatMaterial(spec.vest, { roughness: 0.85 });
    // A field pack on the back, with a bedroll on top.
    const pack = new THREE.Group();
    pack.add(
      box(0.32 * s, 0.38 * s, 0.16 * s, vestMat),
      box(0.26 * s, 0.12 * s, 0.05 * s, vestMat, 0, -0.08 * s, 0.1 * s),
      new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 0.36 * s, 10), flatMaterial(0x5a5440)),
    );
    const roll = pack.children[2]!;
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 0.24 * s, 0);
    pack.position.set(chestPos.x, chestPos.y - 0.12 * s, chestPos.z + 0.2 * s);
    gear(chest, pack);
    gear(pelvis, box(0.4 * s, 0.06 * s, 0.28 * s, flatMaterial(0x2a2620), pelvisPos.x, pelvisPos.y + 0.05 * s, pelvisPos.z));
  }
  if (spec.armband === "redcross") {
    const upper = findBone(model, /^upperarm_l$/i);
    if (upper) {
      const p = pos(upper, 1.4);
      const band = new THREE.Group();
      band.add(
        box(0.13 * s, 0.08 * s, 0.13 * s, flatMaterial(0xf2efe6)),
        box(0.05 * s, 0.05 * s, 0.02 * s, flatMaterial(0xc4251c), 0, 0, -0.07 * s),
      );
      band.position.set(p.x + 0.14 * s, p.y - 0.04 * s, p.z);
      gear(upper, band);
    }
  }

  // Held items follow the right hand but stay level, whatever the animation does.
  const held = new THREE.Group();
  const metal = flatMaterial(0x1c1d1f, { roughness: 0.45, metalness: 0.5 });
  switch (spec.prop) {
    case "rifle":
      held.add(
        box(0.055 * s, 0.085 * s, 0.82 * s, metal, 0, 0.02 * s, -0.22 * s),
        box(0.05 * s, 0.15 * s, 0.06 * s, metal, 0, -0.08 * s, -0.06 * s),
        box(0.06 * s, 0.1 * s, 0.24 * s, flatMaterial(0x3a2d21), 0, 0, 0.24 * s),
      );
      break;
    case "lantern":
      held.add(
        box(
          0.13 * s,
          0.2 * s,
          0.13 * s,
          new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffa040, emissiveIntensity: 5 }),
          0,
          -0.14 * s,
          0,
        ),
      );
      break;
    case "bucket":
      held.add(box(0.26 * s, 0.28 * s, 0.26 * s, flatMaterial(0x6b6f72, { metalness: 0.3 }), 0, -0.2 * s, 0));
      break;
    case "radio":
      held.add(
        box(0.16 * s, 0.24 * s, 0.1 * s, flatMaterial(0x2b2d2a), 0, -0.05 * s, -0.04 * s),
        box(0.02 * s, 0.3 * s, 0.02 * s, metal, 0.05 * s, 0.18 * s, -0.04 * s),
      );
      break;
    case "clipboard":
      held.add(box(0.22 * s, 0.3 * s, 0.03 * s, flatMaterial(0x8a6a44), 0, -0.05 * s, -0.08 * s));
      break;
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

  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<ClipState, THREE.AnimationAction | null>();
  const action = (state: ClipState): THREE.AnimationAction | null => {
    if (actions.has(state)) return actions.get(state)!;
    const clip = findClip(lib.clips, state);
    const a = clip ? mixer.clipAction(inPlace(clip)) : null;
    if (a && (state === "death" || state === "kneel")) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(state, a);
    return a;
  };
  let current: THREE.AnimationAction | null = null;
  let currentState: ClipState | null = null;
  let fall = 0;
  const v = new THREE.Vector3();

  const rig: Rig = {
    root,
    parts,
    scale: s,
    lens,
    crouch: 0,
    outlineScale: 0.018 / fit,
    animate(dt: number, a: AnimInput) {
      rig.crouch = THREE.MathUtils.damp(rig.crouch, a.crouching || a.pose === "kneel" ? 1 : 0, 10, dt);
      let state: ClipState;
      if (a.pose === "down" || a.pose === "lie") state = "death";
      else if (a.pose === "sit") state = "sit";
      else if (a.pose === "handsup") state = "handsUp";
      else if (a.pose === "kneel") state = "kneel";
      else if (a.crouching) state = a.speed > 0.3 ? "crouchWalk" : "crouchIdle";
      else if (a.aiming) state = a.speed > 0.3 ? "walk" : "aim";
      else if (a.speed > 5.2) state = "sprint";
      else if (a.speed > 3.4) state = "run";
      else if (a.speed > 0.25) state = "walk";
      else if (spec.prop === "lantern") state = "torchIdle";
      else if (a.armed && spec.prop === "rifle") state = "armedIdle";
      else state = "idle";

      let next = action(state);
      const fallen = state === "death" && !next;
      fall = THREE.MathUtils.damp(fall, fallen ? 1 : 0, 6, dt);
      pivot.rotation.x = -fall * (Math.PI / 2 - 0.08);
      pivot.position.y = fall * 0.15;
      if (!next) next = action(a.crouching ? "crouchIdle" : a.speed > 0.25 ? "walk" : "idle") ?? action("idle");
      if (next && next !== current) {
        next.reset().play();
        if (current) next.crossFadeFrom(current, state === "death" ? 0.12 : 0.25, false);
        current = next;
        currentState = state;
      }
      if (current) {
        const base =
          currentState === "sprint"
            ? 6
            : currentState === "run"
              ? 4.2
              : currentState === "walk"
                ? 1.6
                : currentState === "crouchWalk"
                  ? 1.4
                  : 0;
        current.timeScale = base ? THREE.MathUtils.clamp(a.speed / base, 0.6, 1.6) : 1;
        // Patients lie still: jump straight to the end of the fall.
        if (a.pose === "lie" && currentState === "death") current.time = current.getClip().duration;
      }
      mixer.update(dt);

      // Held item: at the right hand, kept level, pointing forward (or slung when unarmed).
      if (held.children.length && handR) {
        root.updateMatrixWorld(true);
        root.worldToLocal(handR.getWorldPosition(v));
        held.position.copy(v);
        if (spec.prop === "rifle") {
          if (!a.armed) held.rotation.set(-1.25, 0, 0.25);
          else held.rotation.set(a.aiming ? 0 : -0.35, 0, 0);
        } else held.rotation.set(0, 0, 0);
        held.visible = a.pose !== "down" && a.pose !== "lie";
      }
    },
  };
  return rig;
}
