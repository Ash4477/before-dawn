import * as THREE from "three";

const FOV = { normal: 72, aim: 50 };
const PITCH_LIMIT = 1.35;

/**
 * First-person camera at Aren's eyes, behind the visor. Yaw 0 looks down -Z;
 * positive pitch looks down (the same convention the input and the old
 * third-person camera use). Walking bobs the head a little.
 */
export class FirstPersonCamera {
  yaw = 0;
  pitch = 0;
  readonly camera: THREE.PerspectiveCamera;
  /** 0 at the hip, 1 looking down the sights (the viewmodel and HUD read this). */
  aim = 0;
  /** Seconds of walking, for the bob and the viewmodel's sway. */
  bobPhase = 0;
  /** How much the head is bobbing now (0 still, 1 running). */
  bobAmount = 0;

  private shake = 0;
  private look = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(FOV.normal, aspect, 0.04, 400);
    this.camera.rotation.order = "YXZ";
  }

  addLook(dx: number, dy: number): void {
    // Aiming down the sights slows the look, so small corrections are easy.
    const k = 1 - this.aim * 0.35;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -PITCH_LIMIT, PITCH_LIMIT);
  }

  /** Puts the view straight at the eyes, looking level along `yaw`. */
  snap(target: THREE.Vector3, eye: number, yaw: number): void {
    this.yaw = yaw;
    this.pitch = 0;
    this.bobAmount = 0;
    this.update(1, target, eye, false, 0);
  }

  /** A hit, an explosion: a short jolt of the view. */
  kick(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /** Turns the view toward a point (scripted moments: someone speaks, something happens). */
  turnToward(point: THREE.Vector3, dt: number, rate = 3): void {
    this.dir.copy(point).sub(this.camera.position);
    const flat = Math.hypot(this.dir.x, this.dir.z);
    const wantYaw = Math.atan2(-this.dir.x, -this.dir.z);
    const wantPitch = THREE.MathUtils.clamp(-Math.atan2(this.dir.y, flat), -PITCH_LIMIT, PITCH_LIMIT);
    let dy = (wantYaw - this.yaw) % (Math.PI * 2);
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    const k = 1 - Math.exp(-rate * dt);
    this.yaw += dy * k;
    this.pitch += (wantPitch - this.pitch) * k;
  }

  update(dt: number, feet: THREE.Vector3, eye: number, aiming: boolean, speed: number): void {
    this.aim = THREE.MathUtils.damp(this.aim, aiming ? 1 : 0, 12, dt);
    this.camera.fov = THREE.MathUtils.lerp(FOV.normal, FOV.aim, this.aim);
    this.camera.updateProjectionMatrix();

    // Head bob: a step every half cycle, gentler while aiming.
    const want = THREE.MathUtils.clamp(speed / 4.5, 0, 1) * (1 - this.aim * 0.7);
    this.bobAmount = THREE.MathUtils.damp(this.bobAmount, want, 8, dt);
    this.bobPhase += dt * (5.2 + speed * 0.9) * (speed > 0.2 ? 1 : 0.15);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.045 * this.bobAmount;
    const bobX = Math.cos(this.bobPhase) * 0.025 * this.bobAmount;

    this.shake = Math.max(0, this.shake - dt * 3);
    const sh = this.shake * this.shake;
    const jx = (Math.random() - 0.5) * 0.04 * sh;
    const jy = (Math.random() - 0.5) * 0.04 * sh;

    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    this.camera.position.set(feet.x + c * bobX, feet.y + eye + bobY - 0.02 * this.bobAmount, feet.z - s * bobX);
    this.camera.rotation.set(-this.pitch + jy, this.yaw + jx, Math.cos(this.bobPhase) * 0.006 * this.bobAmount);
    this.look.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
  }

  /** The direction the view points, for scripts and aiming. */
  get forward(): THREE.Vector3 {
    return this.look;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
