import * as THREE from "three";
import { boxFromCenter, type Box } from "../engine/collision";
import type { CheckpointZone } from "../game/checkpoints";

/**
 * Greybox of the Act 1 Rail Yard: a fenced yard at night with freight
 * wagons, crates and concrete barriers for cover, three checkpoints and
 * practice targets. Placeholder shapes only; swap in real models later.
 *
 * Layout (looking from above, the player starts at the south gate, +Z,
 * and works north toward the shed at -Z):
 *
 *   shed (north)
 *   wagon rows
 *   crates and barriers
 *   gate (south, start)
 */

export interface Level {
  root: THREE.Group;
  colliders: Box[];
  /** Meshes the camera and bullets collide with. */
  solids: THREE.Mesh[];
  targets: PracticeTarget[];
  checkpoints: CheckpointZone[];
  start: { x: number; z: number; yaw: number };
  update(dt: number, camera: THREE.Camera): void;
}

export interface PracticeTarget {
  mesh: THREE.Object3D;
  /** The meshes a shot can hit. */
  hitboxes: THREE.Mesh[];
  hit(): void;
  update(dt: number): void;
}

const YARD = { halfWidth: 22, halfDepth: 34 };

export function buildRailYard(scene: THREE.Scene, options: { shadows: boolean; rainDrops: number }): Level {
  const root = new THREE.Group();
  root.name = "rail-yard";
  scene.add(root);

  const colliders: Box[] = [];
  const solids: THREE.Mesh[] = [];

  // Night: blue-green fog, faint moonlight, warm work lamps.
  scene.background = new THREE.Color(0x0b1013);
  scene.fog = new THREE.Fog(0x0b1013, 12, 55);
  root.add(new THREE.HemisphereLight(0x5d6e7a, 0x1d1b15, 1.15));
  const moon = new THREE.DirectionalLight(0x9fb4c8, 1.1);
  moon.position.set(-18, 30, 12);
  moon.target.position.set(0, 0, 0);
  if (options.shadows) {
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const s = moon.shadow.camera;
    s.left = -36;
    s.right = 36;
    s.top = 36;
    s.bottom = -36;
    s.near = 1;
    s.far = 90;
    moon.shadow.bias = -0.0008;
  }
  root.add(moon, moon.target);

  const mat = {
    ground: new THREE.MeshStandardMaterial({ color: 0x2b2a25, roughness: 1, flatShading: true }),
    gravel: new THREE.MeshStandardMaterial({ color: 0x3a3730, roughness: 1, flatShading: true }),
    rail: new THREE.MeshStandardMaterial({ color: 0x4d4a47, roughness: 0.6, metalness: 0.5 }),
    sleeper: new THREE.MeshStandardMaterial({ color: 0x2e241b, roughness: 1 }),
    wagonRed: new THREE.MeshStandardMaterial({ color: 0x5a2b22, roughness: 0.9, flatShading: true }),
    wagonGreen: new THREE.MeshStandardMaterial({ color: 0x2f3f34, roughness: 0.9, flatShading: true }),
    wagonGrey: new THREE.MeshStandardMaterial({ color: 0x46484a, roughness: 0.9, flatShading: true }),
    crate: new THREE.MeshStandardMaterial({ color: 0x6b5638, roughness: 0.95, flatShading: true }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x6d6c66, roughness: 1, flatShading: true }),
    fence: new THREE.MeshStandardMaterial({ color: 0x3b3d3a, roughness: 0.8, metalness: 0.3 }),
    shed: new THREE.MeshStandardMaterial({ color: 0x3f3a33, roughness: 1, flatShading: true }),
    roof: new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.9, flatShading: true }),
    pole: new THREE.MeshStandardMaterial({ color: 0x252525, roughness: 0.7 }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb15c, emissiveIntensity: 3 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0x1d2a22, emissive: 0x6dffa8, emissiveIntensity: 1.2 }),
  };

  const addBox = (
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    opts: { solid?: boolean; y?: number; rotY?: number } = {},
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, (opts.y ?? 0) + h / 2, z);
    if (opts.rotY) mesh.rotation.y = opts.rotY;
    mesh.castShadow = options.shadows;
    mesh.receiveShadow = options.shadows;
    root.add(mesh);
    if (opts.solid !== false) {
      // Colliders are axis-aligned; rotated boxes use their swapped footprint.
      const quarter = opts.rotY ? Math.abs(Math.sin(opts.rotY)) > 0.7 : false;
      colliders.push(boxFromCenter(x, z, quarter ? d : w, quarter ? w : d, h + (opts.y ?? 0)));
      solids.push(mesh);
    }
    return mesh;
  };

  // Ground.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(YARD.halfWidth * 2 + 40, YARD.halfDepth * 2 + 40), mat.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = options.shadows;
  root.add(ground);
  solids.push(ground);

  // Three tracks running north–south, with gravel beds, rails and sleepers.
  const trackXs = [-9, 0, 9];
  const trackLength = YARD.halfDepth * 2 - 6;
  for (const tx of trackXs) {
    addBox(tx, 0, 3.2, 0.08, trackLength, mat.gravel, { solid: false });
    addBox(tx - 0.72, 0, 0.1, 0.22, trackLength, mat.rail, { solid: false, y: 0.08 });
    addBox(tx + 0.72, 0, 0.1, 0.22, trackLength, mat.rail, { solid: false, y: 0.08 });
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.1, 0.28), mat.sleeper, Math.floor(trackLength / 0.9));
    const m = new THREE.Matrix4();
    for (let i = 0; i < sleepers.count; i++) {
      m.makeTranslation(tx, 0.1, -trackLength / 2 + i * 0.9 + 0.45);
      sleepers.setMatrixAt(i, m);
    }
    sleepers.receiveShadow = options.shadows;
    root.add(sleepers);
  }

  // Freight wagons on the tracks, with gaps to move between rows.
  const wagon = (x: number, z: number, material: THREE.Material) => {
    addBox(x, z, 2.8, 2.7, 9, material, { y: 0.35 });
    // Wheels and underframe: visual only.
    addBox(x, z, 2.2, 0.35, 8, mat.fence, { solid: false });
  };
  wagon(-9, -4, mat.wagonRed);
  wagon(-9, -16, mat.wagonGrey);
  wagon(0, -10, mat.wagonGreen);
  wagon(0, -22, mat.wagonRed);
  wagon(9, -2, mat.wagonGrey);
  wagon(9, -14, mat.wagonGreen);
  // The "weapons cache" wagon from Act 1: an open-top car full of grain sacks.
  addBox(-9, 8, 2.8, 1.6, 7, mat.wagonGreen, { y: 0.35 });
  for (let i = 0; i < 6; i++) {
    addBox(-9 + (i % 2 ? 0.55 : -0.55), 6 + Math.floor(i / 2) * 1.6, 0.9, 0.55, 1.2, mat.crate, { solid: false, y: 1.95 });
  }

  // Cover between the gate and the wagons: crates and concrete barriers.
  const crate = (x: number, z: number, stack = 1) => {
    for (let i = 0; i < stack; i++) addBox(x, z, 1.1, 1.1, 1.1, mat.crate, { y: i * 1.1, rotY: 0 });
  };
  const barrier = (x: number, z: number, rotated = false) =>
    addBox(x, z, rotated ? 0.6 : 2.4, 1.05, rotated ? 2.4 : 0.6, mat.concrete);
  crate(-4.5, 18);
  crate(-3.4, 18.2);
  crate(4, 16, 2);
  barrier(0, 21);
  barrier(-14, 14, true);
  barrier(14, 18, true);
  crate(5, 8);
  crate(-4, 6, 2);
  barrier(4.5, 2);
  barrier(-4.5, -2, true);
  crate(15, 6);
  crate(-15, 0, 2);
  crate(4.5, -16);
  crate(-4.5, -12);
  barrier(-14.5, -10);
  barrier(14.5, -22, true);

  // The shed at the north end (Act 1's final target runs out of it).
  const shed = { x: 0, z: -31.5, w: 10, d: 4, h: 3.6 };
  addBox(shed.x, shed.z - shed.d / 2, shed.w, shed.h, 0.3, mat.shed); // back
  addBox(shed.x - shed.w / 2, shed.z, 0.3, shed.h, shed.d, mat.shed); // left
  addBox(shed.x + shed.w / 2, shed.z, 0.3, shed.h, shed.d, mat.shed); // right
  addBox(shed.x - 3.2, shed.z + shed.d / 2, 3.6, shed.h, 0.3, mat.shed); // front, left of door
  addBox(shed.x + 3.2, shed.z + shed.d / 2, 3.6, shed.h, 0.3, mat.shed); // front, right of door
  addBox(shed.x, shed.z, shed.w + 0.6, 0.25, shed.d + 0.6, mat.roof, { y: shed.h, solid: false });

  // Perimeter fence with a gap for the south gate.
  const fenceH = 3;
  addBox(0, -YARD.halfDepth, YARD.halfWidth * 2, fenceH, 0.3, mat.fence);
  addBox(-YARD.halfWidth, 0, 0.3, fenceH, YARD.halfDepth * 2, mat.fence);
  addBox(YARD.halfWidth, 0, 0.3, fenceH, YARD.halfDepth * 2, mat.fence);
  addBox(-12.5, YARD.halfDepth, YARD.halfWidth - 3, fenceH, 0.3, mat.fence);
  addBox(12.5, YARD.halfDepth, YARD.halfWidth - 3, fenceH, 0.3, mat.fence);
  // The gate itself is closed behind you once the mission starts.
  addBox(0, YARD.halfDepth + 0.2, 6, fenceH, 0.2, mat.fence);

  // Work lamps: a few real lights, the rest just glowing bulbs, to stay cheap on phones.
  const lamp = (x: number, z: number, withLight: boolean) => {
    addBox(x, z, 0.2, 6, 0.2, mat.pole);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5), mat.bulb);
    bulb.position.set(x, 6.05, z);
    root.add(bulb);
    if (withLight) {
      const light = new THREE.PointLight(0xffb36b, 30, 18, 1.6);
      light.position.set(x, 5.6, z);
      root.add(light);
    }
  };
  lamp(-4.5, 22, true);
  lamp(5, -6, true);
  lamp(-4.5, -26, true);
  lamp(15, 20, false);
  lamp(-15, -20, false);

  // Checkpoints, marked by small green beacons on the ground.
  const checkpoints: CheckpointZone[] = [
    { id: "yard-gate", order: 0, center: { x: 0, z: 29 }, halfSize: { x: 4, z: 3 }, respawn: { x: 0, y: 0, z: 30 }, yaw: 0 },
    { id: "yard-wagons", order: 1, center: { x: 0, z: 2 }, halfSize: { x: 3.5, z: 2.5 }, respawn: { x: 0, y: 0, z: 1 }, yaw: 0 },
    { id: "yard-shed", order: 2, center: { x: 5, z: -25 }, halfSize: { x: 2.5, z: 2.5 }, respawn: { x: 5, y: 0, z: -24 }, yaw: 0 },
  ];
  // The start checkpoint needs no marker: you begin standing in it.
  for (const cp of checkpoints.filter((c) => c.order > 0)) {
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.5, 6), mat.beacon);
    beacon.position.set(cp.center.x + cp.halfSize.x, 0.25, cp.center.z);
    root.add(beacon);
  }

  // Practice targets: plywood silhouettes outlined in red, the way Vigil draws enemies.
  const targets: PracticeTarget[] = [
    makeTarget(root, -4, 12, options.shadows),
    makeTarget(root, 6, 4, options.shadows),
    makeTarget(root, -5, -6, options.shadows),
    makeTarget(root, 4.5, -19, options.shadows),
    makeTarget(root, -1.5, -27, options.shadows),
  ];
  for (const t of targets) solids.push(...t.hitboxes);

  const rain = makeRain(root, options.rainDrops);

  return {
    root,
    colliders,
    solids,
    targets,
    checkpoints,
    start: { x: 0, z: 30, yaw: 0 },
    update(dt, camera) {
      for (const t of targets) t.update(dt);
      rain(dt, camera.position);
    },
  };
}

function makeTarget(parent: THREE.Object3D, x: number, z: number, shadows: boolean): PracticeTarget {
  const plywood = new THREE.MeshStandardMaterial({ color: 0x5c4a36, roughness: 1, flatShading: true });
  const outline = new THREE.MeshBasicMaterial({ color: 0xff2a2a, side: THREE.BackSide, fog: false });

  const pivot = new THREE.Group();
  pivot.position.set(x, 0, z);
  const figure = new THREE.Group();
  pivot.add(figure);

  const hitboxes: THREE.Mesh[] = [];
  const part = (w: number, h: number, y: number) => {
    const geo = new THREE.BoxGeometry(w, h, 0.06);
    const mesh = new THREE.Mesh(geo, plywood);
    mesh.position.y = y;
    mesh.castShadow = shadows;
    const edge = new THREE.Mesh(geo, outline);
    edge.scale.set(1 + 0.12 / w, 1 + 0.12 / h, 2.2);
    mesh.add(edge);
    figure.add(mesh);
    hitboxes.push(mesh);
  };
  part(0.55, 0.75, 1.2); // torso
  part(0.3, 0.32, 1.75); // head
  part(0.45, 0.8, 0.45); // legs
  // A stand so the figure has something to fall back on.
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.5), plywood);
  stand.position.y = 0.03;
  pivot.add(stand);
  parent.add(pivot);

  let down = 0;
  let fall = 0;
  return {
    mesh: pivot,
    hitboxes,
    hit() {
      if (down > 0) return;
      down = 4;
    },
    update(dt) {
      if (down > 0) {
        down -= dt;
        fall = Math.min(1, fall + dt * 6);
      } else {
        fall = Math.max(0, fall - dt * 2);
      }
      figure.rotation.x = -fall * (Math.PI / 2 - 0.1);
      outline.color.setHex(fall > 0.5 ? 0x5a1010 : 0xff2a2a);
    },
  };
}

/** Rain as falling line streaks that follow the camera, so it costs the same anywhere. */
function makeRain(parent: THREE.Object3D, count: number): (dt: number, around: THREE.Vector3) => void {
  if (count <= 0) return () => undefined;
  const area = 24;
  const height = 14;
  const positions = new Float32Array(count * 6);
  const offsets = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    offsets[i * 3] = (Math.random() - 0.5) * area;
    offsets[i * 3 + 1] = Math.random() * height;
    offsets[i * 3 + 2] = (Math.random() - 0.5) * area;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({ color: 0x8fa3b0, transparent: true, opacity: 0.35 }),
  );
  lines.frustumCulled = false;
  parent.add(lines);

  const fallSpeed = 16;
  const streak = 0.45;
  return (dt, around) => {
    for (let i = 0; i < count; i++) {
      let y = offsets[i * 3 + 1]! - fallSpeed * dt;
      if (y < 0) y += height;
      offsets[i * 3 + 1] = y;
      const x = around.x + offsets[i * 3]!;
      const z = around.z + offsets[i * 3 + 2]!;
      positions.set([x, y, z, x + 0.05, y + streak, z], i * 6);
    }
    geo.attributes.position!.needsUpdate = true;
  };
}
