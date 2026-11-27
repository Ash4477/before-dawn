import * as THREE from "three";

const DISTANCE = { normal: 3.6, aim: 2.5, crouch: 3.0 };
/** How far the camera sits to the right of the player, for an over-the-shoulder view. */
const SHOULDER = { normal: 0.55, aim: 0.95 };
const FOV = { normal: 62, aim: 46 };
const PITCH_MIN = -1.1;
const PITCH_MAX = 0.75;
/** Keep the camera this far in front of walls it would clip through. */
const WALL_PADDING = 0.25;

/**
 * Third-person, over-the-shoulder camera. Yaw 0 looks down -Z; positive pitch
 * looks down. Pulls in when a wall is between it and the player.
 */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = 0.18;
  readonly camera: THREE.PerspectiveCamera;

  private raycaster = new THREE.Raycaster();
  private distance = DISTANCE.normal;
  private shoulder = SHOULDER.normal;
  private pivot = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private dir = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(FOV.normal, aspect, 0.1, 400);
  }

  addLook(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy, PITCH_MIN, PITCH_MAX);
  }

  /** Snaps behind the player with no smoothing, e.g. after a respawn. */
  snap(target: THREE.Vector3, height: number, yaw: number, blockers: THREE.Object3D[]): void {
    this.yaw = yaw;
    this.pitch = 0.18;
    this.update(1, target, height, false, false, blockers);
  }

  update(
    dt: number,
    target: THREE.Vector3,
    height: number,
    aiming: boolean,
    crouching: boolean,
    blockers: THREE.Object3D[],
  ): void {
    const wantDistance = aiming ? DISTANCE.aim : crouching ? DISTANCE.crouch : DISTANCE.normal;
    const wantShoulder = aiming ? SHOULDER.aim : SHOULDER.normal;
    this.distance = THREE.MathUtils.damp(this.distance, wantDistance, 10, dt);
    this.shoulder = THREE.MathUtils.damp(this.shoulder, wantShoulder, 10, dt);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, aiming ? FOV.aim : FOV.normal, 10, dt);
    this.camera.updateProjectionMatrix();

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // Pivot: above the player's shoulder, shifted right.
    this.pivot.set(target.x + cosY * this.shoulder, target.y + height, target.z - sinY * this.shoulder);

    // Direction from the pivot back to the camera.
    const cosP = Math.cos(this.pitch);
    this.dir.set(sinY * cosP, Math.sin(this.pitch), cosY * cosP).normalize();

    let distance = this.distance;
    if (blockers.length > 0) {
      this.raycaster.set(this.pivot, this.dir);
      this.raycaster.far = distance + WALL_PADDING;
      const hit = this.raycaster.intersectObjects(blockers, false)[0];
      if (hit) distance = Math.max(0.4, hit.distance - WALL_PADDING);
    }

    this.desired.copy(this.pivot).addScaledVector(this.dir, distance);
    // Never dip under the ground.
    this.desired.y = Math.max(0.3, this.desired.y);
    this.camera.position.copy(this.desired);
    this.camera.lookAt(this.pivot.x - this.dir.x, this.pivot.y - this.dir.y, this.pivot.z - this.dir.z);
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
