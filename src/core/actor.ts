import * as THREE from "three";
import { resolveCircle, sightBlocked, type Box } from "../engine/collision";
import { approachAngle } from "../engine/player";
import { type HumanoidSpec, type Pose, type Rig } from "./humanoid";
import { createBody } from "./models";

/**
 * Non-player characters: Theo, Lena, Dace, soldiers, militia, civilians.
 * Each one can walk to points, patrol, follow, fight from cover, and watch
 * for the player with a vision cone. The visor decides how they look.
 */

/** How Vigil classifies someone. "none" means the visor leaves them alone. */
export type Tag = "hostile" | "civilian" | "ally" | "none";

export interface ActorSpec extends HumanoidSpec {
  name?: string;
  tag?: Tag;
  x: number;
  z: number;
  yaw?: number;
  pose?: Pose;
  /** Holding a rifle at the ready. */
  armed?: boolean;
  hp?: number;
  speed?: number;
}

export interface PatrolPoint {
  x: number;
  z: number;
  /** Seconds to wait here, looking around. */
  wait?: number;
}

export type Behavior =
  | { kind: "idle" }
  | { kind: "patrol"; points: PatrolPoint[]; index: number; waiting: number }
  | { kind: "follow"; target: () => THREE.Vector3; distance: number; facing?: () => number }
  | { kind: "combat"; phase: "hide" | "peek"; timer: number; shotTimer: number };

export interface ActorContext {
  colliders: readonly Box[];
  playerPos: THREE.Vector3;
  playerEye: number;
  playerCrouching: boolean;
  /** Strict stealth: a clear sighting is an instant detection. */
  stealthStrict?: boolean;
  /** Story difficulty: slower detection, fewer hits. */
  forgiving: boolean;
  /** Vision cones only work during stealth sections. */
  stealthActive: boolean;
  combatActive: boolean;
  onShot(actor: Actor, hit: boolean): void;
}

export interface Vision {
  range: number;
  /** Field of view in radians. */
  fov: number;
  /** 0–1. At 1 the player is spotted. */
  meter: number;
  cone: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

const HOSTILE_SILHOUETTE = new THREE.MeshBasicMaterial({ color: 0x2a0606 });
const CIVILIAN_SILHOUETTE = new THREE.MeshBasicMaterial({ color: 0x4a4f54 });
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0xff2a2a, side: THREE.BackSide, fog: false });
const CONE_CALM = new THREE.Color(0xffd36b);
const CONE_ALERT = new THREE.Color(0xff3020);

export type Look = "true" | "hostile" | "civilian";

/** Inverted-hull outline material for skinned bodies: pushes vertices out along their normals. */
const skinnedOutlines = new Map<number, THREE.MeshBasicMaterial>();
function skinnedOutline(thickness: number): THREE.MeshBasicMaterial {
  const key = Math.round(thickness * 1e5);
  let m = skinnedOutlines.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: 0xff2a2a, side: THREE.BackSide, fog: false });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>\n  transformed += normalize(objectNormal) * ${thickness.toFixed(5)};`,
      );
    };
    m.customProgramCacheKey = () => `outline${key}`;
    skinnedOutlines.set(key, m);
  }
  return m;
}

/** A red outline around one body part, for Vigil's "hostile" look. */
function outlineFor(part: THREE.Mesh, thickness: number): THREE.Mesh {
  if ((part as THREE.SkinnedMesh).isSkinnedMesh) {
    const sk = part as THREE.SkinnedMesh;
    const o = new THREE.SkinnedMesh(sk.geometry, skinnedOutline(thickness));
    o.bind(sk.skeleton, sk.bindMatrix);
    o.frustumCulled = false;
    o.castShadow = false;
    sk.parent?.add(o);
    o.position.copy(sk.position);
    o.quaternion.copy(sk.quaternion);
    o.scale.copy(sk.scale);
    return o;
  }
  const geo = part.geometry as THREE.BoxGeometry;
  const { width = 0.3, height = 0.3, depth = 0.3 } = geo.parameters ?? {};
  const o = new THREE.Mesh(geo, OUTLINE);
  o.scale.set(1 + 0.09 / width, 1 + 0.09 / height, 1 + 0.09 / depth);
  o.castShadow = false;
  part.add(o);
  return o;
}

export class Actor {
  readonly object = new THREE.Group();
  readonly rig: Rig;
  readonly name: string;
  tag: Tag;
  pose: Pose;
  armed: boolean;
  hp: number;
  speed: number;
  behavior: Behavior = { kind: "idle" };
  vision: Vision | null = null;
  crouching = false;
  /** Visor bookkeeping: seconds left showing the true look during a flicker. */
  flicker = 0;
  /** Text Vigil shows above this person, or null for none. */
  labelText: string | null = null;
  /** Replaces Vigil's usual label, e.g. "VALID TARGET" on a medic. */
  labelOverride: string | null = null;
  look: Look = "true";

  private goal: { x: number; z: number; speed: number; resolve: () => void } | null = null;
  private faceYaw: number | null = null;
  private yaw: number;
  private moved = 0;
  private outlines: THREE.Mesh[] | null = null;
  private stuckTime = 0;

  constructor(spec: ActorSpec) {
    this.rig = createBody(spec);
    this.name = spec.name ?? "";
    this.tag = spec.tag ?? "none";
    this.pose = spec.pose ?? "stand";
    this.armed = spec.armed ?? spec.prop === "rifle";
    this.hp = spec.hp ?? 2;
    this.speed = spec.speed ?? 1.6;
    this.yaw = spec.yaw ?? 0;
    this.object.add(this.rig.root);
    this.object.position.set(spec.x, 0, spec.z);
    this.object.rotation.y = this.yaw;
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get down(): boolean {
    return this.pose === "down";
  }

  /** Head position in world space, for labels. */
  headPosition(out: THREE.Vector3): THREE.Vector3 {
    const h = (this.pose === "down" || this.pose === "lie" ? 0.5 : this.crouching ? 1.5 : 2.05) * this.rig.scale;
    return out.set(this.position.x, h, this.position.z);
  }

  /** Walks to a point. Resolves on arrival; a new command cancels the old one silently. */
  moveTo(x: number, z: number, speed = this.speed): Promise<void> {
    this.goal?.resolve();
    return new Promise((resolve) => {
      this.goal = { x, z, speed, resolve };
      this.stuckTime = 0;
    });
  }

  stop(): void {
    this.goal?.resolve();
    this.goal = null;
  }

  teleport(x: number, z: number, yaw = this.yaw): void {
    this.stop();
    this.object.position.set(x, 0, z);
    this.yaw = yaw;
    this.object.rotation.y = yaw;
  }

  face(x: number, z: number): void {
    this.faceYaw = Math.atan2(-(x - this.position.x), -(z - this.position.z));
  }

  faceYawNow(yaw: number): void {
    this.faceYaw = yaw;
  }

  setPose(pose: Pose): void {
    this.pose = pose;
    if (pose === "down") {
      this.stop();
      this.behavior = { kind: "idle" };
      this.setVision(null);
      this.crouching = false;
    }
  }

  patrol(points: PatrolPoint[]): void {
    this.behavior = { kind: "patrol", points, index: 0, waiting: points[0]?.wait ?? 0 };
  }

  /** Keeps near a moving point. `facing` gives the direction to look while standing there. */
  follow(target: () => THREE.Vector3, distance = 2.2, facing?: () => number): void {
    this.behavior = { kind: "follow", target, distance, facing };
  }

  /** Fights from where it stands: crouch behind cover, stand to shoot. */
  fight(): void {
    this.behavior = { kind: "combat", phase: "hide", timer: 1 + Math.random() * 2, shotTimer: 0.6 };
  }

  idle(): void {
    this.behavior = { kind: "idle" };
    this.stop();
  }

  /** Gives this actor a vision cone, or removes it with null. */
  setVision(spec: { range: number; fovDeg: number } | null): void {
    if (this.vision) {
      this.object.remove(this.vision.cone);
      this.vision.cone.geometry.dispose();
      this.vision.material.dispose();
      this.vision = null;
    }
    if (!spec) return;
    const fov = THREE.MathUtils.degToRad(spec.fovDeg);
    const geo = new THREE.CircleGeometry(spec.range, 18, Math.PI / 2 - fov / 2, fov);
    geo.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ color: CONE_CALM, transparent: true, opacity: 0.13, depthWrite: false });
    const cone = new THREE.Mesh(geo, material);
    cone.position.y = 0.04;
    cone.renderOrder = 1;
    this.object.add(cone);
    this.vision = { range: spec.range, fov, meter: 0, cone, material };
  }

  /** Applies a visor look by swapping materials. */
  /**
   * How the visor shows this person. Realistic bodies become Vigil's monster
   * (`monster` 0..1, so the real face can bleed through); placeholder bodies
   * fall back to a dark silhouette with a red outline.
   */
  setLook(look: Look, monster = 1, instant = false): void {
    if (this.rig.setMonster) {
      this.rig.setMonster(look === "hostile" ? monster : 0, instant);
      // Monsters wear their own (filtered) skin; only bystanders become grey shapes.
      look = look === "hostile" ? "true" : look;
    }
    if (look === this.look) return;
    this.look = look;
    for (const part of this.rig.parts) {
      if (part === this.rig.lens || part.userData.hitbox) continue;
      part.material = look === "true" ? part.userData.trueMat : look === "hostile" ? HOSTILE_SILHOUETTE : CIVILIAN_SILHOUETTE;
    }
    if (look === "hostile" && !this.outlines) {
      this.outlines = this.rig.parts.filter((p) => p !== this.rig.lens && !p.userData.hitbox).map((part) => outlineFor(part, this.rig.outlineScale ?? 0.02));
    }
    for (const o of this.outlines ?? []) o.visible = look === "hostile";
  }

  update(dt: number, ctx: ActorContext): void {
    const before = { x: this.position.x, z: this.position.z };
    if (this.pose !== "down") this.think(dt, ctx);

    if (this.goal && this.pose !== "down") {
      const dx = this.goal.x - this.position.x;
      const dz = this.goal.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.15) {
        const done = this.goal.resolve;
        this.goal = null;
        done();
      } else {
        const step = Math.min(dist, this.goal.speed * dt);
        const next = resolveCircle(this.position.x + (dx / dist) * step, this.position.z + (dz / dist) * step, 0.3, ctx.colliders);
        this.position.x = next.x;
        this.position.z = next.z;
        this.faceYaw = Math.atan2(-dx, -dz);
        // Give up on a goal it can't reach, rather than walking into a wall forever.
        const progress = Math.hypot(next.x - before.x, next.z - before.z);
        this.stuckTime = progress < step * 0.2 ? this.stuckTime + dt : 0;
        if (this.stuckTime > 1.5) {
          const done = this.goal.resolve;
          this.goal = null;
          done();
        }
      }
    }

    // Wounded people lie on beds, not on the floor.
    this.object.position.y = this.pose === "lie" ? 0.58 : 0;

    if (this.faceYaw !== null) {
      this.yaw = approachAngle(this.yaw, this.faceYaw, 8 * dt);
      this.object.rotation.y = this.yaw;
    }
    this.moved = dt > 0 ? Math.hypot(this.position.x - before.x, this.position.z - before.z) / dt : 0;
    this.rig.animate(dt, {
      speed: this.moved,
      crouching: this.crouching,
      aiming: this.behavior.kind === "combat" && !this.crouching,
      pose: this.pose,
      armed: this.armed,
    });
  }

  private think(dt: number, ctx: ActorContext): void {
    const b = this.behavior;
    if (b.kind === "patrol" && b.points.length > 0) {
      if (!this.goal) {
        if (b.waiting > 0) {
          b.waiting -= dt;
          // Look around while waiting.
          this.faceYaw = this.yaw + Math.sin(performance.now() / 700) * 0.02;
        } else {
          const p = b.points[b.index]!;
          void this.moveTo(p.x, p.z).then(() => {
            if (this.behavior !== b) return;
            b.waiting = p.wait ?? 0;
            b.index = (b.index + 1) % b.points.length;
          });
        }
      }
    } else if (b.kind === "follow") {
      const t = b.target();
      const dist = Math.hypot(t.x - this.position.x, t.z - this.position.z);
      if (dist > 14) {
        // Too far behind (stuck on scenery): catch up out of sight.
        this.teleport(t.x + 1.5, t.z + 1.5);
      } else if (dist > b.distance + 0.8) {
        const speed = dist > 6 ? 5 : 3.2;
        if (this.goal) {
          this.goal.x = t.x;
          this.goal.z = t.z;
          this.goal.speed = speed;
        } else {
          void this.moveTo(t.x, t.z, speed);
        }
      } else if (dist < b.distance && this.goal) {
        this.stop();
      }
      // Standing at the spot: look the way the group is going (not at the ground underfoot).
      if (!this.goal) {
        if (b.facing) this.faceYawNow(b.facing());
        else if (dist > 0.6) this.face(t.x, t.z);
      }
      this.crouching = ctx.playerCrouching;
    } else if (b.kind === "combat" && ctx.combatActive) {
      this.face(ctx.playerPos.x, ctx.playerPos.z);
      b.timer -= dt;
      if (b.timer <= 0) {
        b.phase = b.phase === "hide" ? "peek" : "hide";
        b.timer = b.phase === "peek" ? 1.4 + Math.random() * 1.4 : 1.2 + Math.random() * 2;
      }
      this.crouching = b.phase === "hide";
      if (b.phase === "peek") {
        b.shotTimer -= dt;
        if (b.shotTimer <= 0) {
          b.shotTimer = 0.7 + Math.random() * 0.7;
          if (this.canSee(ctx, 1.6, 40)) {
            let chance = 0.4;
            if (ctx.playerCrouching) chance *= 0.6;
            if (ctx.forgiving) chance *= 0.6;
            ctx.onShot(this, Math.random() < chance);
          }
        }
      }
    }

    if (this.vision) this.watch(dt, ctx);
  }

  /** Line of sight to the player within range. */
  private canSee(ctx: ActorContext, eye: number, range: number): boolean {
    const p = ctx.playerPos;
    const dist = Math.hypot(p.x - this.position.x, p.z - this.position.z);
    if (dist > range) return false;
    return !sightBlocked(this.position.x, this.position.z, p.x, p.z, Math.min(eye, ctx.playerEye) - 0.05, ctx.colliders);
  }

  private watch(dt: number, ctx: ActorContext): void {
    const v = this.vision!;
    if (!ctx.stealthActive) {
      v.meter = 0;
      v.cone.visible = false;
      return;
    }
    v.cone.visible = true;
    const p = ctx.playerPos;
    const dx = p.x - this.position.x;
    const dz = p.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const range = v.range * (ctx.playerCrouching ? 0.6 : 1);
    let seen = false;
    if (dist < range) {
      const angleTo = Math.atan2(-dx, -dz);
      let delta = (angleTo - this.yaw) % (Math.PI * 2);
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      // Very close counts as seen whatever the angle (they hear you).
      const inCone = Math.abs(delta) <= v.fov / 2 || dist < 1.4;
      seen = inCone && this.canSee(ctx, 1.6, range);
    }
    if (seen) {
      const closeness = 1 - dist / range;
      // Strict: being in clear sight at all gives you away (a beat to react on Story).
      const rate = ctx.stealthStrict ? (ctx.forgiving ? 2.5 : 8) : (0.45 + 1.6 * closeness) * (ctx.forgiving ? 0.6 : 1);
      v.meter = Math.min(1, v.meter + rate * dt);
      this.face(p.x, p.z);
      if (this.goal && v.meter > 0.35) this.stop();
    } else {
      v.meter = Math.max(0, v.meter - 0.3 * dt);
    }
    v.material.color.copy(CONE_CALM).lerp(CONE_ALERT, v.meter);
    v.material.opacity = 0.13 + 0.17 * v.meter;
  }

  dispose(): void {
    this.setVision(null);
    this.object.removeFromParent();
  }
}
