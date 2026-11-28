import * as THREE from "three";
import { type Rig } from "../core/humanoid";
import { createBody } from "../core/models";
import { nearCover, resolveCircle, type Box } from "./collision";
import type { MoveVector } from "./input";

/** Metres per second. */
const SPEED = { walk: 3.2, run: 5.6, crouch: 1.7, aim: 2.1 };
const ACCELERATION = 14;
export const PLAYER_RADIUS = 0.35;

/** Aren: a Concord sergeant with the visor and the networked carbine. */
export const PLAYER_LOOK = {
  top: 0x66724f,
  pants: 0x3d4235,
  vest: 0x3d4235,
  headwear: "helmet",
  headwearColor: 0x66724f,
  prop: "rifle",
  gun: "carbine",
  visorLens: true,
  skin: 0xb08868,
} as const;

export interface PlayerInput {
  move: MoveVector;
  running: boolean;
  aiming: boolean;
  toggleCrouch: boolean;
  /** Camera yaw: movement is relative to where the camera looks. */
  cameraYaw: number;
}

/** Sgt. Aren Kol. A low-poly soldier made of boxes, wearing Vigil's red visor lens. */
export class Player {
  readonly object = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  rig: Rig;
  crouching = false;
  /** True when crouched next to something tall enough to hide behind. */
  inCover = false;
  /** Which way the body faces, in radians. */
  yaw = 0;
  /** False in story scenes where Aren's rifle stays slung. */
  armed = true;
  health = 100;

  constructor() {
    this.rig = createBody(PLAYER_LOOK);
    this.object.add(this.rig.root);
    // First person: the camera is inside this body, so it isn't drawn (the viewmodel shows the arms).
    this.rig.root.visible = false;
  }

  /** Swaps in a new body (e.g. once the character models have loaded). */
  rebuild(): void {
    this.object.remove(this.rig.root);
    this.rig = createBody(PLAYER_LOOK);
    this.object.add(this.rig.root);
    this.rig.root.visible = false;
  }

  /** Eye height for the first-person camera; drops when crouched. */
  get eyeLevel(): number {
    return THREE.MathUtils.lerp(1.64, 1.08, this.rig.crouch);
  }

  /** 0 standing, 1 crouched (smoothed). */
  get crouch(): number {
    return this.rig.crouch;
  }

  /** Ground speed in m/s. */
  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  /** Eye height used by the camera; drops when crouched. */
  get shoulderHeight(): number {
    return THREE.MathUtils.lerp(1.55, 1.05, this.rig.crouch);
  }

  /** Eye height for enemy line of sight. */
  get eyeHeight(): number {
    return this.crouching ? 1.0 : 1.6;
  }

  /** Shows or hides the red visor lens (it comes off in Act 3). */
  setLensVisible(visible: boolean): void {
    if (this.rig.lens) this.rig.lens.visible = visible;
  }

  teleport(x: number, z: number, yaw: number): void {
    this.object.position.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.object.rotation.y = yaw;
  }

  /** Seconds left with the rifle raised after a shot from the hip. */
  private fireHold = 0;

  /** A shot: turn to the crosshair and raise the rifle, even without aiming. */
  shoot(cameraYaw: number): void {
    this.fireHold = 0.7;
    this.yaw = cameraYaw;
    this.object.rotation.y = cameraYaw;
    this.rig.recoil?.();
  }

  update(dt: number, input: PlayerInput, colliders: readonly Box[]): void {
    if (input.toggleCrouch) this.crouching = !this.crouching;
    this.fireHold = Math.max(0, this.fireHold - dt);
    // Aiming, or just fired: rifle up, facing where the camera looks.
    const aiming = (input.aiming || this.fireHold > 0) && this.armed;
    const slow = input.aiming && this.armed;
    // Running stands you up.
    if (input.running && this.crouching && !aiming && Math.hypot(input.move.x, input.move.y) > 0.5) this.crouching = false;

    const speed = slow ? SPEED.aim : this.crouching ? SPEED.crouch : input.running ? SPEED.run : SPEED.walk;

    // Movement relative to the camera. Camera yaw 0 looks down -Z.
    const sin = Math.sin(input.cameraYaw);
    const cos = Math.cos(input.cameraYaw);
    const targetX = (cos * input.move.x - sin * input.move.y) * speed;
    const targetZ = (-sin * input.move.x - cos * input.move.y) * speed;

    const blend = 1 - Math.exp(-ACCELERATION * dt);
    this.velocity.x += (targetX - this.velocity.x) * blend;
    this.velocity.z += (targetZ - this.velocity.z) * blend;

    const next = resolveCircle(this.position.x + this.velocity.x * dt, this.position.z + this.velocity.z * dt, PLAYER_RADIUS, colliders);
    // Use the real distance moved, so walking into a wall doesn't keep momentum.
    if (dt > 0) {
      this.velocity.x = (next.x - this.position.x) / dt;
      this.velocity.z = (next.z - this.position.z) / dt;
    }
    this.position.x = next.x;
    this.position.z = next.z;

    // First person: the body always faces where you look.
    const flatSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.yaw = input.cameraYaw;
    this.object.rotation.y = this.yaw;

    this.inCover = this.crouching && nearCover(this.position.x, this.position.z, PLAYER_RADIUS + 0.45, 0.9, colliders);
    this.rig.animate(dt, { speed: flatSpeed, crouching: this.crouching, aiming, pose: "stand", armed: true });
  }

  /** Animates in place, e.g. during cutscenes. */
  idle(dt: number): void {
    this.velocity.set(0, 0, 0);
    this.rig.animate(dt, { speed: 0, crouching: this.crouching, aiming: false, pose: "stand", armed: true });
  }
}

/** Turns `current` toward `target` by at most `maxStep` radians, the short way round. */
export function approachAngle(current: number, target: number, maxStep: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  if (Math.abs(delta) <= maxStep) return target;
  return current + Math.sign(delta) * maxStep;
}
