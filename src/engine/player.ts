import * as THREE from "three";
import { nearCover, resolveCircle, type Box } from "./collision";
import type { MoveVector } from "./input";

/** Metres per second. */
const SPEED = { walk: 3.2, run: 5.6, crouch: 1.7, aim: 2.1 };
const ACCELERATION = 14;
const RADIUS = 0.35;
const TURN_SPEED = 12;

export interface PlayerInput {
  move: MoveVector;
  running: boolean;
  aiming: boolean;
  toggleCrouch: boolean;
  /** Camera yaw: movement is relative to where the camera looks. */
  cameraYaw: number;
}

/**
 * Sgt. Aren Kol. A placeholder low-poly soldier made of boxes, so the
 * foundation works with no assets. Swap `buildBody` for a rigged model later.
 */
export class Player {
  readonly object = new THREE.Group();
  readonly velocity = new THREE.Vector3();
  crouching = false;
  /** True when crouched next to something tall enough to hide behind. */
  inCover = false;
  /** Which way the body faces, in radians. */
  yaw = 0;

  private body = new THREE.Group();
  private legL!: THREE.Object3D;
  private legR!: THREE.Object3D;
  private arms!: THREE.Object3D;
  private rifle!: THREE.Object3D;
  private crouchAmount = 0;
  private stride = 0;

  constructor() {
    this.buildBody();
    this.object.add(this.body);
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  /** Eye height used by the camera; drops when crouched. */
  get shoulderHeight(): number {
    return THREE.MathUtils.lerp(1.55, 1.05, this.crouchAmount);
  }

  teleport(x: number, z: number, yaw: number): void {
    this.object.position.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.object.rotation.y = yaw;
  }

  update(dt: number, input: PlayerInput, colliders: readonly Box[]): void {
    if (input.toggleCrouch) this.crouching = !this.crouching;
    // Running stands you up.
    if (input.running && this.crouching && !input.aiming && this.moveLength(input.move) > 0.5) this.crouching = false;

    const speed = input.aiming ? SPEED.aim : this.crouching ? SPEED.crouch : input.running ? SPEED.run : SPEED.walk;

    // Movement relative to the camera. Camera yaw 0 looks down -Z.
    const sin = Math.sin(input.cameraYaw);
    const cos = Math.cos(input.cameraYaw);
    const forward = { x: -sin, z: -cos };
    const right = { x: cos, z: -sin };
    const targetX = (right.x * input.move.x + forward.x * input.move.y) * speed;
    const targetZ = (right.z * input.move.x + forward.z * input.move.y) * speed;

    const blend = 1 - Math.exp(-ACCELERATION * dt);
    this.velocity.x += (targetX - this.velocity.x) * blend;
    this.velocity.z += (targetZ - this.velocity.z) * blend;

    const next = resolveCircle(
      this.position.x + this.velocity.x * dt,
      this.position.z + this.velocity.z * dt,
      RADIUS,
      colliders,
    );
    // Use the real distance moved, so walking into a wall doesn't keep momentum.
    if (dt > 0) {
      this.velocity.x = (next.x - this.position.x) / dt;
      this.velocity.z = (next.z - this.position.z) / dt;
    }
    this.position.x = next.x;
    this.position.z = next.z;

    // Face the camera direction while aiming, otherwise the way you walk.
    const flatSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    let targetYaw = this.yaw;
    if (input.aiming) targetYaw = input.cameraYaw;
    else if (flatSpeed > 0.3) targetYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
    this.yaw = approachAngle(this.yaw, targetYaw, TURN_SPEED * dt);
    this.object.rotation.y = this.yaw;

    this.inCover = this.crouching && nearCover(this.position.x, this.position.z, RADIUS + 0.45, 0.9, colliders);
    this.animate(dt, flatSpeed, input.aiming);
  }

  private moveLength(m: MoveVector): number {
    return Math.hypot(m.x, m.y);
  }

  private animate(dt: number, speed: number, aiming: boolean): void {
    this.crouchAmount = THREE.MathUtils.damp(this.crouchAmount, this.crouching ? 1 : 0, 12, dt);
    this.body.position.y = -0.45 * this.crouchAmount;
    // Negative x rotation leans the top of the body forward (toward -Z).
    this.body.rotation.x = -0.18 * this.crouchAmount;

    this.stride += speed * dt * 2.4;
    const swing = Math.sin(this.stride) * Math.min(1, speed / 3) * 0.6;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    // Raise the arms when aiming; keep the rifle level whatever the arm angle.
    this.arms.rotation.x = THREE.MathUtils.damp(this.arms.rotation.x, aiming ? 1.45 : 0.75, 14, dt);
    this.rifle.rotation.x = -this.arms.rotation.x + (aiming ? 0 : 0.35);
  }

  private buildBody(): void {
    const uniform = new THREE.MeshStandardMaterial({ color: 0x66724f, roughness: 0.9, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3d4235, roughness: 0.85, flatShading: true });
    const skin = new THREE.MeshStandardMaterial({ color: 0xb08868, roughness: 0.8, flatShading: true });
    const metal = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.5, metalness: 0.4, flatShading: true });
    const visor = new THREE.MeshStandardMaterial({ color: 0x220808, emissive: 0xff2a2a, emissiveIntensity: 1.4, roughness: 0.3 });

    const box = (w: number, h: number, d: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.castShadow = true;
      return mesh;
    };

    const torso = box(0.52, 0.62, 0.3, uniform);
    torso.position.y = 1.18;
    const vest = box(0.56, 0.42, 0.34, dark);
    vest.position.y = 1.22;
    const head = box(0.26, 0.28, 0.27, skin);
    head.position.y = 1.65;
    const helmet = box(0.32, 0.14, 0.33, uniform);
    helmet.position.y = 1.81;
    // The visor: Vigil's red lens. Faces -Z, the way the body looks.
    const lens = box(0.27, 0.07, 0.03, visor);
    lens.position.set(0, 1.69, -0.145);
    lens.castShadow = false;

    const leg = (x: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.86, 0);
      const mesh = box(0.2, 0.86, 0.22, dark);
      mesh.position.y = -0.43;
      pivot.add(mesh);
      return pivot;
    };
    this.legL = leg(-0.13);
    this.legR = leg(0.13);

    // Arms hold the rifle as one piece, pivoting at the shoulders.
    const arms = new THREE.Group();
    arms.position.set(0, 1.42, 0);
    const armR = box(0.14, 0.5, 0.14, uniform);
    armR.position.set(0.3, -0.25, 0);
    const armLMesh = box(0.14, 0.5, 0.14, uniform);
    armLMesh.position.set(-0.3, -0.25, 0);
    // Positive x rotation swings the hanging arms forward (toward -Z).
    const rifle = new THREE.Group();
    rifle.position.set(0.12, -0.5, 0);
    const rifleMesh = box(0.07, 0.1, 0.8, metal);
    rifleMesh.position.z = -0.25;
    rifle.add(rifleMesh);
    arms.add(armR, armLMesh, rifle);
    arms.rotation.x = 0.75;
    this.arms = arms;
    this.rifle = rifle;

    this.body.add(torso, vest, head, helmet, lens, this.legL, this.legR, arms);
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
