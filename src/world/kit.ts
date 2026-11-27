import * as THREE from "three";
import { flatMaterial } from "../core/humanoid";
import { boxFromCenter, type Box } from "../engine/collision";

/**
 * Shared building blocks for every location: boxes that collide, walls with
 * door gaps, houses, lamps, beds, trees, sky and fog presets, and rain.
 * Everything is placeholder geometry that a real model can replace later.
 */

export interface Point {
  x: number;
  z: number;
  yaw?: number;
}

export interface WorldOptions {
  shadows: boolean;
  /** Fewer particles and lights on phones. */
  lowSpec: boolean;
}

export interface World {
  root: THREE.Group;
  colliders: Box[];
  /** Meshes the camera and bullets collide with. */
  solids: THREE.Mesh[];
  /** Named spots: spawns, cover, patrol corners. */
  points: Record<string, Point>;
  update(dt: number, camera: THREE.Camera): void;
  /** Some worlds change over time (dawn); 0 = night, 1 = sunrise. */
  setDawn?(t: number): void;
  /** Turns a set of red alarm lights on or off. */
  setAlarm?(on: boolean): void;
  dispose(): void;
}

export const M = {
  dirt: () => flatMaterial(0x2b2a25, { roughness: 1 }),
  gravel: () => flatMaterial(0x3a3730, { roughness: 1 }),
  grass: () => flatMaterial(0x252f22, { roughness: 1 }),
  road: () => flatMaterial(0x34322d, { roughness: 1 }),
  plaster: () => flatMaterial(0x8a8070),
  plasterDark: () => flatMaterial(0x5f584d),
  stone: () => flatMaterial(0x6b665d),
  wood: () => flatMaterial(0x5a4632),
  woodDark: () => flatMaterial(0x3a2d21),
  roof: () => flatMaterial(0x5a3227),
  roofDark: () => flatMaterial(0x2f2b28),
  metal: () => flatMaterial(0x46484a, { roughness: 0.6, metalness: 0.4 }),
  metalDark: () => flatMaterial(0x2a2c2e, { roughness: 0.6, metalness: 0.4 }),
  concrete: () => flatMaterial(0x6d6c66, { roughness: 1 }),
  bunker: () => flatMaterial(0x4d5250, { roughness: 1 }),
  bunkerFloor: () => flatMaterial(0x33363a, { roughness: 1 }),
  canvas: () => flatMaterial(0x6f6a55),
  linen: () => flatMaterial(0xc9c3b2),
  crate: () => flatMaterial(0x6b5638, { roughness: 0.95 }),
  sandbag: () => flatMaterial(0x7a6e52),
  olive: () => flatMaterial(0x46503a),
  redCross: () => flatMaterial(0xb3261e),
  paper: () => flatMaterial(0xe6dfcc, { roughness: 1 }),
  screen: () => flatMaterial(0x0f2a1c, { emissive: 0x2ad17a, emissiveIntensity: 0.9 }),
  bulb: () => flatMaterial(0xffd9a0, { emissive: 0xffb15c, emissiveIntensity: 3 }),
  coldBulb: () => flatMaterial(0xdfefff, { emissive: 0xbfe0ff, emissiveIntensity: 2.4 }),
  redBulb: () => flatMaterial(0x400000, { emissive: 0xff2020, emissiveIntensity: 2.5 }),
  window: () => flatMaterial(0x1f1a12, { emissive: 0xffb050, emissiveIntensity: 0.9 }),
  windowDark: () => flatMaterial(0x15181a),
  foliage: () => flatMaterial(0x1f2b1d),
  trunk: () => flatMaterial(0x2e241a),
};

export class Kit {
  readonly root = new THREE.Group();
  readonly colliders: Box[] = [];
  readonly solids: THREE.Mesh[] = [];
  readonly alarmLights: THREE.PointLight[] = [];
  readonly alarmBulbs: THREE.Mesh[] = [];
  private updaters: ((dt: number, camera: THREE.Camera) => void)[] = [];
  private geos = new Map<string, THREE.BufferGeometry>();

  constructor(
    scene: THREE.Scene,
    readonly opts: WorldOptions,
  ) {
    scene.add(this.root);
  }

  private geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geos.get(key);
    if (!g) {
      g = make();
      this.geos.set(key, g);
    }
    return g;
  }

  /** A box resting on the ground (or at height y). Solid unless told otherwise. */
  box(
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    o: { solid?: boolean; y?: number; rotY?: number; shadow?: boolean; collideHeight?: number } = {},
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.geo(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)),
      material,
    );
    mesh.position.set(x, (o.y ?? 0) + h / 2, z);
    if (o.rotY) mesh.rotation.y = o.rotY;
    const shadow = o.shadow ?? true;
    mesh.castShadow = this.opts.shadows && shadow;
    mesh.receiveShadow = this.opts.shadows;
    this.root.add(mesh);
    if (o.solid !== false) {
      const quarter = o.rotY ? Math.abs(Math.sin(o.rotY)) > 0.7 : false;
      this.colliders.push(boxFromCenter(x, z, quarter ? d : w, quarter ? w : d, o.collideHeight ?? h + (o.y ?? 0)));
      this.solids.push(mesh);
    }
    return mesh;
  }

  /** An invisible wall (keeps the player inside the map). */
  blocker(x: number, z: number, w: number, d: number, h = 3): void {
    this.colliders.push(boxFromCenter(x, z, w, d, h));
  }

  ground(w: number, d: number, material: THREE.Material, x = 0, z = 0): THREE.Mesh {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    g.rotation.x = -Math.PI / 2;
    g.position.set(x, 0, z);
    g.receiveShadow = this.opts.shadows;
    this.root.add(g);
    this.solids.push(g);
    return g;
  }

  /** A flat patch drawn just above the ground (roads, floors, rugs). */
  patch(x: number, z: number, w: number, d: number, material: THREE.Material, y = 0.01): void {
    const p = new THREE.Mesh(
      this.geo(`p${w}|${d}`, () => new THREE.PlaneGeometry(w, d)),
      material,
    );
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, y, z);
    p.receiveShadow = this.opts.shadows;
    this.root.add(p);
  }

  /**
   * An axis-aligned wall from (x1,z1) to (x2,z2) with optional door gaps,
   * given as distances along the wall from the first point.
   */
  wall(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    h: number,
    material: THREE.Material,
    doors: { at: number; width: number }[] = [],
    thick = 0.3,
  ): void {
    const horizontal = Math.abs(z2 - z1) < 1e-6;
    const len = horizontal ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    const sx = Math.sign(x2 - x1) || 1;
    const sz = Math.sign(z2 - z1) || 1;
    const cuts = [...doors].sort((a, b) => a.at - b.at);
    let start = 0;
    const segment = (from: number, to: number) => {
      if (to - from < 0.05) return;
      const mid = (from + to) / 2;
      const segLen = to - from;
      if (horizontal) this.box(x1 + sx * mid, z1, segLen, h, thick, material);
      else this.box(x1, z1 + sz * mid, thick, h, segLen, material);
    };
    for (const door of cuts) {
      segment(start, door.at - door.width / 2);
      // Lintel above the door, visual only.
      const mid = door.at;
      if (horizontal) this.box(x1 + sx * mid, z1, door.width, h - 2.3, thick, material, { y: 2.3, solid: false });
      else this.box(x1, z1 + sz * mid, thick, h - 2.3, door.width, material, { y: 2.3, solid: false });
      start = door.at + door.width / 2;
    }
    segment(start, len);
  }

  /** A room outline with door gaps per side: n(orth = -z), s, e, w. */
  room(
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    material: THREE.Material,
    doors: Partial<Record<"n" | "s" | "e" | "w", { at: number; width: number }[]>> = {},
  ): void {
    const x0 = x - w / 2;
    const x1 = x + w / 2;
    const z0 = z - d / 2;
    const z1 = z + d / 2;
    this.wall(x0, z0, x1, z0, h, material, doors.n);
    this.wall(x0, z1, x1, z1, h, material, doors.s);
    this.wall(x0, z0, x0, z1, h, material, doors.w);
    this.wall(x1, z0, x1, z1, h, material, doors.e);
  }

  /** A pitched roof over an area (visual only). */
  roof(x: number, z: number, w: number, d: number, y: number, material: THREE.Material, pitch = 1.4): void {
    const geo = this.geo(`roof${w}|${d}|${pitch}`, () => {
      const g = new THREE.CylinderGeometry(0.0001, 1, 1, 4, 1);
      g.rotateY(Math.PI / 4);
      g.scale(w * 0.75, pitch, d * 0.75);
      g.translate(0, pitch / 2, 0);
      return g;
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = this.opts.shadows;
    this.root.add(mesh);
  }

  /** A solid village house with a pitched roof and lit or dark windows. */
  house(x: number, z: number, w: number, d: number, h: number, wallMat: THREE.Material, lit = false): void {
    this.box(x, z, w, h, d, wallMat);
    this.roof(x, z, w + 0.6, d + 0.6, h, M.roof());
    const win = lit ? M.window() : M.windowDark();
    // A window on each long side.
    this.box(x - w / 4, z + d / 2 + 0.02, 0.9, 0.8, 0.05, win, { y: 1.3, solid: false, shadow: false });
    this.box(x + w / 4, z - d / 2 - 0.02, 0.9, 0.8, 0.05, win, { y: 1.3, solid: false, shadow: false });
    this.box(x, z + d / 2 + 0.03, 1, 2, 0.05, M.woodDark(), { solid: false, shadow: false });
  }

  /** A lamp post. Only some get a real light, to stay cheap on phones. */
  lamp(x: number, z: number, light: boolean, color = 0xffb36b, height = 5.5): void {
    this.box(x, z, 0.18, height, 0.18, M.metalDark());
    this.box(x, z, 0.5, 0.18, 0.5, M.bulb(), { y: height, solid: false, shadow: false });
    if (light && !this.opts.lowSpec) {
      const l = new THREE.PointLight(color, 28, 16, 1.6);
      l.position.set(x, height - 0.4, z);
      this.root.add(l);
    } else if (light) {
      const l = new THREE.PointLight(color, 20, 13, 1.8);
      l.position.set(x, height - 0.4, z);
      this.root.add(l);
    }
  }

  /** A ceiling light for interiors. */
  ceilingLight(x: number, z: number, h: number, color = 0xcfe4ff, intensity = 14, range = 11): void {
    this.box(x, z, 1.2, 0.08, 0.3, M.coldBulb(), { y: h - 0.1, solid: false, shadow: false });
    const l = new THREE.PointLight(color, intensity, range, 1.7);
    l.position.set(x, h - 0.4, z);
    this.root.add(l);
  }

  /** A red light that only glows during an alarm. */
  alarmLight(x: number, z: number, h: number): void {
    const bulb = this.box(x, z, 0.3, 0.2, 0.3, M.redBulb(), { y: h - 0.25, solid: false, shadow: false });
    bulb.visible = false;
    this.alarmBulbs.push(bulb);
    const l = new THREE.PointLight(0xff2010, 0, 12, 1.6);
    l.position.set(x, h - 0.5, z);
    this.root.add(l);
    this.alarmLights.push(l);
  }

  bed(x: number, z: number, rotY = 0): void {
    const along = Math.abs(Math.sin(rotY)) > 0.7;
    this.box(x, z, along ? 2 : 0.9, 0.5, along ? 0.9 : 2, M.metal(), { collideHeight: 0.5 });
    this.box(x, z, along ? 1.9 : 0.85, 0.12, along ? 0.85 : 1.9, M.linen(), { y: 0.5, solid: false, shadow: false });
  }

  table(x: number, z: number, w = 1.6, d = 0.9): THREE.Mesh {
    this.box(x, z, w, 0.08, d, M.wood(), { y: 0.74, solid: false });
    this.blocker(x, z, w, d, 0.82);
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      this.box(x + dx * (w / 2 - 0.08), z + dz * (d / 2 - 0.08), 0.08, 0.74, 0.08, M.woodDark(), { solid: false });
    }
    return this.box(x, z, 0.4, 0.02, 0.3, M.paper(), { y: 0.82, solid: false, shadow: false });
  }

  tree(x: number, z: number, size = 1): void {
    this.box(x, z, 0.35 * size, 2 * size, 0.35 * size, M.trunk(), { collideHeight: 3 });
    const g = this.geo(`tree${size}`, () => new THREE.ConeGeometry(1.6 * size, 4 * size, 6));
    const leaves = new THREE.Mesh(g, M.foliage());
    leaves.position.set(x, 2 * size + 1.6 * size, z);
    leaves.castShadow = this.opts.shadows;
    this.root.add(leaves);
  }

  crate(x: number, z: number, stack = 1): void {
    for (let i = 0; i < stack; i++) this.box(x, z, 1.1, 1.1, 1.1, M.crate(), { y: i * 1.1 });
  }

  /** Low concrete barrier, good cover. */
  barrier(x: number, z: number, alongZ = false): void {
    this.box(x, z, alongZ ? 0.6 : 2.4, 1.05, alongZ ? 2.4 : 0.6, M.concrete());
  }

  sandbags(x: number, z: number, w: number, d: number): void {
    this.box(x, z, w, 1.1, d, M.sandbag());
  }

  /** A field-hospital red cross on a wall or roof. */
  redCross(x: number, z: number, y: number, facing: "n" | "s" | "up", size = 1.2): void {
    const thin = 0.04;
    const t = size / 3;
    if (facing === "up") {
      this.box(x, z, size, thin, t, M.redCross(), { y, solid: false, shadow: false });
      this.box(x, z, t, thin, size, M.redCross(), { y, solid: false, shadow: false });
    } else {
      const dz = facing === "s" ? thin : -thin;
      this.box(x, z + dz, size, t, thin, M.redCross(), { y: y - t / 2, solid: false, shadow: false });
      this.box(x, z + dz, t, size, thin, M.redCross(), { y: y - size / 2, solid: false, shadow: false });
    }
  }

  every(fn: (dt: number, camera: THREE.Camera) => void): void {
    this.updaters.push(fn);
  }

  /** Rain as falling line streaks that follow the camera, so it costs the same anywhere. */
  rain(count: number, outdoors: (camera: THREE.Camera) => boolean = () => true): void {
    if (count <= 0) return;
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
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x8fa3b0, transparent: true, opacity: 0.32 }));
    lines.frustumCulled = false;
    this.root.add(lines);
    this.every((dt, camera) => {
      lines.visible = outdoors(camera);
      if (!lines.visible) return;
      const around = camera.position;
      for (let i = 0; i < count; i++) {
        let y = offsets[i * 3 + 1]! - 16 * dt;
        if (y < 0) y += height;
        offsets[i * 3 + 1] = y;
        const x = around.x + offsets[i * 3]!;
        const z = around.z + offsets[i * 3 + 2]!;
        positions[i * 6] = x;
        positions[i * 6 + 1] = y;
        positions[i * 6 + 2] = z;
        positions[i * 6 + 3] = x + 0.05;
        positions[i * 6 + 4] = y + 0.45;
        positions[i * 6 + 5] = z;
      }
      geo.attributes.position!.needsUpdate = true;
    });
  }

  setAlarm(on: boolean): void {
    for (const b of this.alarmBulbs) b.visible = on;
    for (const l of this.alarmLights) l.intensity = on ? 18 : 0;
    if (on) {
      let t = 0;
      this.alarmPulse = (dt) => {
        t += dt;
        const k = 0.5 + 0.5 * Math.sin(t * 6);
        for (const l of this.alarmLights) l.intensity = 6 + 22 * k;
      };
    } else this.alarmPulse = null;
  }

  private alarmPulse: ((dt: number) => void) | null = null;

  update(dt: number, camera: THREE.Camera): void {
    for (const u of this.updaters) u(dt, camera);
    this.alarmPulse?.(dt);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh || (o as THREE.LineSegments).isLineSegments) {
        // Shared geometries from the kit cache are disposed once below.
        if (![...this.geos.values()].includes(mesh.geometry)) mesh.geometry?.dispose();
      }
      if ((o as THREE.Light).isLight) (o as THREE.Light).dispose?.();
    });
    for (const g of this.geos.values()) g.dispose();
    this.geos.clear();
  }
}

/** Sky, fog and light presets. Returns a setter for dawn (0 = night, 1 = sunrise). */
export function environment(
  scene: THREE.Scene,
  kit: Kit,
  preset: "night-rain" | "village-night" | "interior" | "base-night" | "memory" | "rooftop-dawn",
): (t: number) => void {
  const presets = {
    "night-rain": { bg: 0x0b1013, fog: [12, 55], hemi: [0x5d6e7a, 0x1d1b15, 1.15], moon: [0x9fb4c8, 1.1] },
    "village-night": { bg: 0x0c1015, fog: [14, 60], hemi: [0x5a6878, 0x201c16, 1.1], moon: [0xa9bcd0, 1.0] },
    interior: { bg: 0x07090a, fog: [10, 40], hemi: [0x46505a, 0x15140f, 0.9], moon: [0x9fb4c8, 0.0] },
    "base-night": { bg: 0x0b0f14, fog: [16, 70], hemi: [0x56667a, 0x1d1b15, 1.1], moon: [0x9fb4c8, 1.0] },
    memory: { bg: 0x7d8288, fog: [8, 48], hemi: [0xc9c7c0, 0x5a554a, 1.6], moon: [0xfff2dc, 1.4] },
    "rooftop-dawn": { bg: 0x2a3550, fog: [30, 140], hemi: [0x8c9bb8, 0x2d2620, 1.3], moon: [0xffb27a, 1.4] },
  } as const;
  const p = presets[preset];
  const night = { bg: new THREE.Color(p.bg), hemiSky: new THREE.Color(p.hemi[0]), moon: new THREE.Color(p.moon[0]) };
  const dawn = { bg: new THREE.Color(0x8a6f70), hemiSky: new THREE.Color(0xc0a7a0), moon: new THREE.Color(0xffb27a) };

  scene.background = night.bg.clone();
  scene.fog = new THREE.Fog(p.bg, p.fog[0], p.fog[1]);
  const hemi = new THREE.HemisphereLight(p.hemi[0], p.hemi[1], p.hemi[2]);
  kit.root.add(hemi);
  const moon = new THREE.DirectionalLight(p.moon[0], p.moon[1]);
  moon.position.set(-18, 30, 12);
  if (kit.opts.shadows && p.moon[1] > 0) {
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const s = moon.shadow.camera;
    s.left = -40;
    s.right = 40;
    s.top = 40;
    s.bottom = -40;
    s.near = 1;
    s.far = 100;
    moon.shadow.bias = -0.0008;
  }
  kit.root.add(moon, moon.target);
  // Shadows follow the camera so they cover wherever the player is.
  kit.every((_dt, camera) => {
    moon.position.set(camera.position.x - 18, 30, camera.position.z + 12);
    moon.target.position.set(camera.position.x, 0, camera.position.z);
  });

  return (t: number) => {
    const bg = night.bg.clone().lerp(dawn.bg, t);
    scene.background = bg;
    (scene.fog as THREE.Fog).color.copy(bg);
    hemi.color.copy(night.hemiSky).lerp(dawn.hemiSky, t);
    hemi.intensity = p.hemi[2] + t * 0.5;
    moon.color.copy(night.moon).lerp(dawn.moon, t);
    moon.intensity = Math.max(p.moon[1], 0.4) + t * 0.8;
  };
}

/** Wraps a kit into the World shape every chapter uses. */
export function finishWorld(kit: Kit, points: Record<string, Point>, extra: Partial<World> = {}): World {
  return {
    root: kit.root,
    colliders: kit.colliders,
    solids: kit.solids,
    points,
    update: (dt, camera) => kit.update(dt, camera),
    setAlarm: (on) => kit.setAlarm(on),
    dispose: () => kit.dispose(),
    ...extra,
  };
}
