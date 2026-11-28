import * as THREE from "three";
import type { HumanoidSpec, Rig } from "../core/humanoid";

/**
 * What you see of yourself in first person: Aren's arms and carbine.
 *
 * It is a second copy of Aren's body held in the rifle-aim pose, with the head
 * hidden, fixed to the camera so the carbine's sight line runs just under the
 * eye. At the hip the whole thing sits lower and to the right; aiming slides
 * it to the centre. Walking bobs it, turning makes it lag (sway), shots kick
 * it back, and it tucks down when you walk up to a wall.
 */

const SIGHT_CLEAR = 0.022; // when aiming, the top of the rifle sits this far below the eye
/** At the hip the rifle is held out, right and low (metres from the aiming position). */
const HIP = new THREE.Vector3(0.15, -0.1, -0.06);
const HIP_TURN = new THREE.Euler(0.05, 0.1, 0.22, "YXZ");

export class Viewmodel {
  /** Add this to the camera. */
  readonly root = new THREE.Group();
  private holder = new THREE.Group();
  private rig: Rig | null = null;
  /** The carbine's barrel tip, for the muzzle flash and tracers. */
  muzzle: THREE.Object3D | null = null;

  private adsPos = new THREE.Vector3();
  private adsQuat = new THREE.Quaternion();
  private hipQuat = new THREE.Quaternion();
  private sway = new THREE.Vector2();
  private lastYaw = 0;
  private lastPitch = 0;
  private recoil = 0;
  private tuck = 0;
  private lower = 0;
  private _q = new THREE.Quaternion();
  private _e = new THREE.Euler(0, 0, 0, "YXZ");

  constructor() {
    this.root.add(this.holder);
    this.root.visible = false;
  }

  /** Builds the arms from a body factory. Bodies without a rifle muzzle (placeholders) show nothing. */
  build(make: (spec: HumanoidSpec) => Rig, look: HumanoidSpec): void {
    if (this.rig) this.holder.remove(this.rig.root);
    this.rig = null;
    this.muzzle = null;
    const rig = make({ ...look, firstPerson: true });
    if (!rig.muzzle) return;
    // Hold the aim pose and measure it.
    for (let i = 0; i < 6; i++) rig.animate(0.2, AIM_POSE);
    const root = rig.root;
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.updateMatrixWorld(true);
    const head = root.getObjectByName("Head");
    const rifle = rig.muzzle.parent;
    if (!head || !rifle) return;
    // The eyes: a little above and in front of the head bone.
    const eye = root.worldToLocal(head.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, 0.08, -0.1));
    const muzzle = root.worldToLocal(rig.muzzle.getWorldPosition(new THREE.Vector3()));
    // Turn the body so the rifle sits level and points straight ahead: its +Z (stock) to the view's
    // +Z, its +Y (top) up. Then slide it so the sight line runs just under the eye.
    const rq = rifle.getWorldQuaternion(new THREE.Quaternion());
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(rq);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq);
    up.addScaledVector(back, -up.dot(back)).normalize();
    const side = new THREE.Vector3().crossVectors(up, back);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, back)).invert();
    const m = muzzle.clone().sub(eye).applyQuaternion(q);
    // How far the rifle's highest point (sights, carry handle) stands above its barrel.
    const inv = rifle.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    rifle.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(inv.clone().multiply(mesh.matrixWorld)));
    });
    const topAbove = box.max.y - rig.muzzle.position.y;
    const t = new THREE.Vector3(-m.x, -SIGHT_CLEAR - topAbove - m.y, 0);
    root.quaternion.copy(q);
    root.position.copy(eye.clone().negate().applyQuaternion(q).add(t));
    this.adsPos.set(0, 0, 0);
    this.adsQuat.identity();
    this.hipQuat.setFromEuler(HIP_TURN);
    // No head in your own view (the helmet and mask hang off the head and neck), no lens.
    (root.getObjectByName("Neck") ?? head).scale.setScalar(0.0001);
    if (rig.lens) rig.lens.visible = false;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = false;
        o.frustumCulled = false;
      }
    });
    this.holder.add(root);
    this.rig = rig;
    this.muzzle = rig.muzzle;
  }

  /** A shot: kick back and up. */
  fire(): void {
    this.recoil = Math.min(1.4, this.recoil + 1);
  }

  update(
    dt: number,
    o: {
      visible: boolean;
      aim: number;
      yaw: number;
      pitch: number;
      bobPhase: number;
      bobAmount: number;
      /** Free space in front of the muzzle, in metres (walls make the rifle tuck). */
      clearance: number;
      running: boolean;
      crouch: number;
    },
  ): void {
    this.root.visible = o.visible && !!this.rig;
    // Sway: the arms lag behind the turn of the head.
    let dy = o.yaw - this.lastYaw;
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    const dp = o.pitch - this.lastPitch;
    this.lastYaw = o.yaw;
    this.lastPitch = o.pitch;
    if (!this.root.visible || !this.rig) return;
    this.rig.animate(dt, AIM_POSE);

    const steady = 1 - o.aim * 0.75;
    this.sway.x = THREE.MathUtils.damp(this.sway.x, THREE.MathUtils.clamp(dy * 2.2, -0.08, 0.08), 9, dt);
    this.sway.y = THREE.MathUtils.damp(this.sway.y, THREE.MathUtils.clamp(dp * 2.2, -0.08, 0.08), 9, dt);
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.tuck = THREE.MathUtils.damp(this.tuck, THREE.MathUtils.clamp((0.95 - o.clearance) / 0.55, 0, 1), 10, dt);
    this.lower = THREE.MathUtils.damp(this.lower, o.running && o.aim < 0.2 ? 1 : 0, 7, dt);

    const hip = 1 - o.aim;
    const k = this.recoil * this.recoil;
    const bx = Math.cos(o.bobPhase) * 0.014 * o.bobAmount * steady;
    const by = -Math.abs(Math.sin(o.bobPhase)) * 0.018 * o.bobAmount * steady;
    this.holder.position.set(
      this.adsPos.x + HIP.x * hip + bx + this.sway.x * 0.35 * steady + this.lower * 0.02,
      this.adsPos.y + HIP.y * hip + by - this.sway.y * 0.25 * steady - this.tuck * 0.12 - this.lower * 0.06 + o.crouch * 0.01,
      this.adsPos.z + HIP.z * hip + k * 0.07 + this.tuck * 0.22,
    );
    this._e.set(
      k * 0.07 - this.tuck * 0.55 - this.lower * 0.45 + this.sway.y * 0.6 * steady,
      this.sway.x * 1.2 * steady + this.lower * 0.5,
      this.lower * 0.25 + this.sway.x * 0.8 * steady,
      "YXZ",
    );
    this._q.setFromEuler(this._e);
    this.holder.quaternion.copy(this.adsQuat).slerp(this.hipQuat, hip).multiply(this._q);
  }

  /** The muzzle in world space (call after the camera has moved this frame). */
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.muzzle || !this.root.visible) return null;
    this.root.updateWorldMatrix(true, true);
    return this.muzzle.getWorldPosition(out);
  }

  /** Forward direction of the barrel in world space. */
  barrelWorld(out: THREE.Vector3): THREE.Vector3 | null {
    const rifle = this.muzzle?.parent;
    if (!rifle) return null;
    return rifle.getWorldDirection(out).negate();
  }
}

/** The pose the arms hold: rifle at the shoulder. */
const AIM_POSE = { speed: 0, crouching: false, aiming: true, pose: "stand" as const, armed: true };
