import * as THREE from "three";
import type { Actor, ActorSpec } from "../core/actor";
import type { Director } from "../core/director";
import type { Point } from "../world/kit";

/** Looks for every kind of person in the game. Positions are filled in by the scripts. */

type Look = Omit<ActorSpec, "x" | "z">;

const CONCORD = { top: 0x66724f, pants: 0x3d4235, vest: 0x3d4235, headwear: "helmet", headwearColor: 0x66724f, gun: "carbine" } as const;

export const CAST = {
  theo: { ...CONCORD, name: "Theo", tag: "ally", prop: "rifle", visorLens: true, skin: 0xc49a78, speed: 2.4 } as Look,
  dace: {
    top: 0x3b3f36,
    pants: 0x2c2f29,
    vest: null,
    headwear: "cap",
    headwearColor: 0x2c2f29,
    name: "Captain Dace",
    tag: "ally",
    prop: "none",
    skin: 0xa77d5e,
  } as Look,
  soldier: { ...CONCORD, tag: "ally", prop: "rifle", visorLens: true } as Look,
  mp: {
    top: 0x55604a,
    pants: 0x34382d,
    vest: 0x2e3328,
    headwear: "cap",
    headwearColor: 0x8a2a22,
    tag: "ally",
    prop: "rifle",
    gun: "carbine",
    visorLens: true,
  } as Look,
  clerk: { top: 0x55604a, pants: 0x34382d, headwear: "none", tag: "ally", prop: "clipboard" } as Look,
  militia: { top: 0x5b4a3a, pants: 0x3a3329, headwear: "scarf", headwearColor: 0x4a3c30, tag: "hostile", prop: "rifle" } as Look,
  militiaLantern: {
    top: 0x5b4a3a,
    pants: 0x3a3329,
    headwear: "hood",
    headwearColor: 0x3d3328,
    tag: "hostile",
    prop: "lantern",
    armed: false,
  } as Look,
  railWorker: { top: 0x4a5560, pants: 0x2f3338, headwear: "cap", headwearColor: 0x3a3f44, tag: "hostile", prop: "rifle" } as Look,
  boy: {
    top: 0x8a3b2a,
    pants: 0x30343a,
    headwear: "hair",
    headwearColor: 0x2a1f18,
    tag: "hostile",
    prop: "radio",
    armed: false,
    scale: 0.86,
    skin: 0xb88d6c,
  } as Look,
  woman: {
    top: 0x6b4f5f,
    pants: 0x3c3540,
    headwear: "scarf",
    headwearColor: 0x7a6a5a,
    tag: "hostile",
    prop: "bucket",
    armed: false,
  } as Look,
  man: { top: 0x5a5148, pants: 0x34302b, headwear: "cap", headwearColor: 0x3a342d, tag: "civilian", prop: "none", armed: false } as Look,
  child: {
    top: 0x3f6a8a,
    pants: 0x2f3338,
    headwear: "hair",
    headwearColor: 0x2a1f18,
    tag: "civilian",
    prop: "none",
    armed: false,
    scale: 0.62,
  } as Look,
  patient: {
    top: 0xc9c3b2,
    pants: 0x8f8a7c,
    headwear: "hair",
    headwearColor: 0x2a2018,
    tag: "civilian",
    prop: "none",
    armed: false,
    pose: "lie",
  } as Look,
  lena: {
    top: 0xd8d4c8,
    pants: 0x3a4a5a,
    armband: "redcross",
    headwear: "hair",
    headwearColor: 0x3a2418,
    name: "Lena",
    tag: "hostile",
    prop: "none",
    armed: false,
    skin: 0xc29a7a,
    speed: 2.4,
  } as Look,
  pell: {
    top: 0x6a5a48,
    pants: 0x3b3b3b,
    headwear: "cap",
    headwearColor: 0x50463a,
    name: "Pell",
    tag: "none",
    prop: "none",
    armed: false,
    skin: 0xa88466,
  } as Look,
  prisoner: {
    top: 0x8a8274,
    pants: 0x4a463e,
    headwear: "hair",
    headwearColor: 0x2a2018,
    tag: "civilian",
    prop: "none",
    armed: false,
    pose: "sit",
  } as Look,
};

/** Puts a look at a point. */
export function at(look: Look, p: Point | { x: number; z: number }, extra: Partial<ActorSpec> = {}): ActorSpec {
  return { ...look, x: p.x, z: p.z, yaw: (p as Point).yaw ?? 0, ...extra };
}

/** Where a companion walks, relative to Aren: off his left shoulder, a little behind (out of the line of fire; a glance left finds them). */
const BESIDE = { x: -1.6, z: 0.35 };

/**
 * Makes a companion walk beside the player, where a first-person view still
 * catches them. The spot is set by the way Aren *walks*, not where he looks:
 * in first person the view turns constantly, and a spot tied to it would send
 * the companion running in circles every time you glance around.
 */
export function walkBeside(d: Director, actor: Actor): void {
  const target = new THREE.Vector3();
  const last = d.player.position.clone();
  let heading = d.player.yaw;
  actor.follow(
    () => {
      const p = d.player.position;
      const dx = p.x - last.x;
      const dz = p.z - last.z;
      if (Math.hypot(dx, dz) > 0.6) {
        heading = Math.atan2(-dx, -dz);
        last.copy(p);
      }
      const c = Math.cos(heading);
      const s = Math.sin(heading);
      return target.set(p.x + c * BESIDE.x + s * BESIDE.z, 0, p.z - s * BESIDE.x + c * BESIDE.z);
    },
    1.1,
    () => heading,
  );
}

/** Puts a companion straight at their spot beside the player. */
export function placeBeside(d: Director, actor: Actor): void {
  const p = d.player.position;
  const yaw = d.player.yaw;
  actor.teleport(p.x + Math.cos(yaw) * BESIDE.x + Math.sin(yaw) * BESIDE.z, p.z - Math.sin(yaw) * BESIDE.x + Math.cos(yaw) * BESIDE.z, yaw);
}
