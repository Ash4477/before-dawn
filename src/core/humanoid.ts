import * as THREE from "three";

/**
 * Low-poly people built from boxes, shared by the player and every NPC.
 * Each body part keeps its "true" material so the visor can swap it for a
 * silhouette and back.
 */

export type Headwear = "helmet" | "cap" | "hood" | "scarf" | "hair" | "none";
export type Prop = "rifle" | "bucket" | "radio" | "clipboard" | "lantern" | "none";
export type Pose = "stand" | "down" | "sit" | "lie" | "handsup" | "kneel";

export interface HumanoidSpec {
  /** Used to pick a body (e.g. Lena gets the female model). */
  name?: string;
  top: number;
  pants: number;
  skin?: number;
  vest?: number | null;
  headwear?: Headwear;
  headwearColor?: number;
  armband?: "redcross" | null;
  prop?: Prop;
  /** 1 = adult (about 1.85 m). A child is about 0.65. */
  scale?: number;
  /** Concord soldiers wear the red visor lens. */
  visorLens?: boolean;
  /** Which long gun a rifle-carrier holds: the Concord's networked carbine, or an old hunting rifle. */
  gun?: "carbine" | "rifle";
  /** The first-person arms: the rifle is fitted to the hands in the aiming pose instead of at rest. */
  firstPerson?: boolean;
}

/**
 * What the game needs from a character body, whether it is the box-built
 * placeholder or a rigged glTF model.
 */
export interface Rig {
  root: THREE.Object3D;
  /** All visible meshes, for hit tests and visor looks. */
  parts: THREE.Mesh[];
  scale: number;
  /** The red visor lens on Concord soldiers, or null. */
  lens: THREE.Mesh | null;
  /** 0 standing, 1 fully crouched (the camera follows this). */
  crouch: number;
  animate(dt: number, a: AnimInput): void;
  /** Visor outline thickness in the body's own units. */
  outlineScale?: number;
  /** The rifle's muzzle, where shots and the flash come from (realistic bodies only). */
  muzzle?: THREE.Object3D | null;
  /** A shot was fired: kick the upper body back a little. */
  recoil?(): void;
  /** Vigil's monster filter on this body: 0 = the real person, 1 = the monster. `instant` skips the easing (glitches). */
  setMonster?(amount: number, instant?: boolean): void;
}

/** The placeholder body made of boxes. */
export interface BoxRig extends Rig {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  arms: THREE.Group;
  prop: THREE.Group;
  stride: number;
  poseBlend: number;
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

export function flatMaterial(
  color: number,
  opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number } = {},
) {
  const key = `${color}|${opts.roughness ?? 0.9}|${opts.metalness ?? 0}|${opts.emissive ?? 0}|${opts.emissiveIntensity ?? 0}`;
  let mat = materialCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.9,
      metalness: opts.metalness ?? 0,
      emissive: opts.emissive ?? 0,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      flatShading: true,
    });
    materialCache.set(key, mat);
  }
  return mat;
}

const boxGeoCache = new Map<string, THREE.BoxGeometry>();
function boxGeo(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w}|${h}|${d}`;
  let g = boxGeoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    boxGeoCache.set(key, g);
  }
  return g;
}

export function buildHumanoid(spec: HumanoidSpec): BoxRig {
  const scale = spec.scale ?? 1;
  const skin = flatMaterial(spec.skin ?? 0xb08868, { roughness: 0.8 });
  const top = flatMaterial(spec.top);
  const pants = flatMaterial(spec.pants);
  const metal = flatMaterial(0x1c1d1f, { roughness: 0.5, metalness: 0.4 });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const parts: THREE.Mesh[] = [];

  const part = (parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(boxGeo(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.userData.trueMat = mat;
    parent.add(mesh);
    parts.push(mesh);
    return mesh;
  };

  part(body, 0.52, 0.62, 0.3, top, 0, 1.18, 0);
  if (spec.vest) part(body, 0.56, 0.42, 0.34, flatMaterial(spec.vest), 0, 1.22, 0);
  if (spec.armband === "redcross") {
    part(body, 0.16, 0.12, 0.16, flatMaterial(0xf2efe6), -0.3, 1.36, 0);
    part(body, 0.17, 0.04, 0.04, flatMaterial(0xc4251c), -0.3, 1.36, -0.07);
  }
  part(body, 0.26, 0.28, 0.27, skin, 0, 1.65, 0);

  const hw = spec.headwear ?? "none";
  const hwMat = flatMaterial(spec.headwearColor ?? spec.top);
  if (hw === "helmet") part(body, 0.32, 0.14, 0.33, hwMat, 0, 1.81, 0);
  if (hw === "cap") {
    part(body, 0.28, 0.08, 0.29, hwMat, 0, 1.81, 0);
    part(body, 0.24, 0.03, 0.12, hwMat, 0, 1.78, -0.17);
  }
  if (hw === "hood") part(body, 0.32, 0.36, 0.33, hwMat, 0, 1.69, 0.03);
  if (hw === "scarf") part(body, 0.3, 0.14, 0.3, hwMat, 0, 1.5, 0);
  if (hw === "hair") part(body, 0.28, 0.12, 0.29, hwMat, 0, 1.8, 0.01);

  let lens: THREE.Mesh | null = null;
  if (spec.visorLens) {
    const lensMat = new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a2a, emissiveIntensity: 1.4, roughness: 0.3 });
    lens = part(body, 0.27, 0.07, 0.03, lensMat, 0, 1.69, -0.145);
    lens.castShadow = false;
  }

  const leg = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.86, 0);
    part(pivot, 0.2, 0.86, 0.22, pants, 0, -0.43, 0);
    root.add(pivot);
    return pivot;
  };
  const legL = leg(-0.13);
  const legR = leg(0.13);

  const arms = new THREE.Group();
  arms.position.set(0, 1.42, 0);
  part(arms, 0.14, 0.5, 0.14, top, 0.3, -0.25, 0);
  part(arms, 0.14, 0.5, 0.14, top, -0.3, -0.25, 0);
  const prop = new THREE.Group();
  prop.position.set(0.12, -0.5, 0);
  arms.add(prop);
  body.add(arms);

  switch (spec.prop ?? "none") {
    case "rifle":
      part(prop, 0.07, 0.1, 0.8, metal, 0, 0, -0.25);
      break;
    case "bucket":
      part(prop, 0.26, 0.28, 0.26, flatMaterial(0x6b6f72, { metalness: 0.3 }), 0.18, -0.05, 0);
      break;
    case "radio":
      part(prop, 0.16, 0.24, 0.1, flatMaterial(0x2b2d2a), 0, 0.05, -0.12);
      part(prop, 0.02, 0.3, 0.02, metal, 0.05, 0.3, -0.12);
      break;
    case "clipboard":
      part(prop, 0.22, 0.3, 0.03, flatMaterial(0x8a6a44), -0.1, 0.05, -0.18);
      break;
    case "lantern": {
      const glow = new THREE.MeshStandardMaterial({ color: 0xffd28a, emissive: 0xffa040, emissiveIntensity: 2.2 });
      const l = part(prop, 0.14, 0.2, 0.14, glow, 0.15, -0.05, 0);
      l.castShadow = false;
      break;
    }
  }

  root.scale.setScalar(scale);
  const rig: BoxRig = {
    root,
    body,
    legL,
    legR,
    arms,
    prop,
    parts,
    scale,
    lens,
    stride: 0,
    crouch: 0,
    poseBlend: 0,
    animate: (dt, a) => animateHumanoid(rig, dt, a),
  };
  return rig;
}

export interface AnimInput {
  /** Ground speed in m/s. */
  speed: number;
  crouching: boolean;
  aiming: boolean;
  pose: Pose;
  /** Holding a rifle: arms forward. Otherwise they hang. */
  armed: boolean;
}

/** Procedural animation: walk cycle, crouch, aim and a few static poses. */
export function animateHumanoid(rig: BoxRig, dt: number, a: AnimInput): void {
  const damp = THREE.MathUtils.damp;
  rig.crouch = damp(rig.crouch, a.crouching || a.pose === "kneel" ? 1 : 0, 12, dt);

  const lying = a.pose === "down" || a.pose === "lie";
  rig.poseBlend = damp(rig.poseBlend, lying ? 1 : 0, a.pose === "down" ? 7 : 20, dt);

  // Crouch: drop the body and lean forward. Lying: rotate onto the back.
  // The body pivots at the feet, so when lying it is shifted back to meet the hips.
  rig.body.position.y = -0.45 * rig.crouch + 0.15 * rig.poseBlend;
  rig.body.rotation.x = -0.18 * rig.crouch + (Math.PI / 2 - 0.05) * rig.poseBlend;
  rig.body.position.z = -0.86 * rig.poseBlend;

  if (a.pose === "sit") {
    rig.body.position.y = -0.42;
    rig.legL.rotation.x = rig.legR.rotation.x = -1.4;
    rig.legL.position.y = rig.legR.position.y = 0.45;
  } else {
    rig.legL.position.y = rig.legR.position.y = 0.86;
    if (lying) {
      rig.legL.rotation.x = rig.legR.rotation.x = (Math.PI / 2) * rig.poseBlend;
      rig.legL.position.y = rig.legR.position.y = 0.86 - 0.7 * rig.poseBlend;
    } else {
      rig.stride += a.speed * dt * 2.4;
      const swing = Math.sin(rig.stride) * Math.min(1, a.speed / 3) * 0.6;
      rig.legL.rotation.x = swing;
      rig.legR.rotation.x = -swing;
    }
  }

  let armTarget = a.armed ? (a.aiming ? 1.45 : 0.75) : 0.12;
  if (a.pose === "handsup") armTarget = Math.PI - 0.15;
  if (a.pose === "kneel" && !a.armed) armTarget = 0.9;
  rig.arms.rotation.x = damp(rig.arms.rotation.x, armTarget, 14, dt);
  // Keep a rifle level whatever the arm angle.
  rig.prop.rotation.x = a.armed ? -rig.arms.rotation.x + (a.aiming ? 0 : 0.35) : -rig.arms.rotation.x;
}
