import * as THREE from "three";
import { flatMaterial } from "../core/humanoid";
import { boxFromCenter, type Box } from "../engine/collision";
import { Sky, SKIES } from "../render/sky";
import { surface } from "../render/textures";
import { photoSet } from "../render/photo";
import { Atmosphere, type Glow } from "../render/atmosphere";
import { Emitter, Splashes, type EmitterOptions } from "../render/particles";
import { buildHouse, type HouseOptions } from "./houses";
import { sandbagGeometry, sandbagWall } from "./structures";
import { kitSurface, placement, PropBatch, propLibrary, type PropModel } from "./props";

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
  /** Mist, lamp halos and sun shafts for the post-processing. */
  atmosphere?: Atmosphere;
  /** The sky dome: the engine renders it into the reflection map. */
  sky?: THREE.Mesh;
  /** Starts a fire (flames, embers, smoke, light) during the story. */
  fire?(x: number, y: number, z: number, scale?: number, light?: boolean): void;
  dispose(): void;
}

const PROXY = new THREE.MeshBasicMaterial();

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Tree models by kind (see scripts/build-env.mjs). */
const TREES = {
  leafy: ["tree_1", "tree_2", "tree_3", "tree_4", "tree_5", "birch_1", "birch_2"],
  pine: ["pine_1", "pine_2", "pine_3", "pine_4"],
  dead: ["dead_1", "dead_2", "dead_3"],
};
/** Simplified trees for scenery past the edge of the map. */
const FAR_TREES = {
  leafy: ["far_tree_1", "far_tree_2"],
  pine: ["far_pine_1", "far_pine_2"],
  dead: ["far_dead"],
};

/** A stable 0..1 value for a position, so dressing looks the same every visit. */
function hash2(x: number, z: number): number {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

/** Shared materials. Textured surfaces come from render/textures; small props stay flat-shaded. */
export const M = {
  dirt: () => surface("dirt", 0x4a4234),
  dirtWet: () => surface("dirt", 0x4a4234, { wet: true }),
  gravel: () => surface("gravel", 0x57534b),
  gravelWet: () => surface("gravel", 0x57534b, { wet: true }),
  grass: () => surface("grass", 0x343f2c),
  grassWet: () => surface("grass", 0x2e3828),
  road: () => (photoSet("cobbles") ? null : kitSurface("MI_Brick", 0xb0aaa0)) ?? surface("cobbles", 0x5c5850),
  roadWet: () =>
    (photoSet("cobbles") ? null : kitSurface("MI_Brick", 0xb0aaa0, { wet: true })) ?? surface("cobbles", 0x5c5850, { wet: true }),
  asphalt: () => surface("asphalt", 0x3c3b38),
  asphaltWet: () => surface("asphalt", 0x3c3b38, { wet: true }),
  // Photo-scanned surfaces first, then the MegaKit's, then procedural.
  plaster: () => (photoSet("plaster") ? null : kitSurface("MI_Plaster", 0xe0d8c8)) ?? surface("plaster", 0xa49882),
  plasterDark: () => (photoSet("plaster") ? null : kitSurface("MI_Plaster", 0x8a8478)) ?? surface("plaster", 0x6e665a),
  stone: () => (photoSet("stone") ? null : kitSurface("MI_UnevenBrick", 0xc8c4bc)) ?? surface("stone", 0x7d776c),
  brick: () => (photoSet("brick") ? null : kitSurface("MI_RedBrick", 0xc0b0a8)) ?? surface("brick", 0x7a4a38),
  wood: () => surface("wood", 0x6a5238),
  woodDark: () => surface("wood", 0x45372a),
  roof: () => (photoSet("roof") ? null : kitSurface("MI_RoundTiles")) ?? surface("roof", 0x6e3c2d),
  roofDark: () => surface("roof", 0x3c3734),
  metal: () => surface("metal", 0x5c5e60, { metalness: 0.45 }),
  metalDark: () => surface("metal", 0x36393c, { metalness: 0.45 }),
  concrete: () => surface("concrete", 0x807e77),
  bunker: () => surface("bunker", 0x5e6562),
  bunkerFloor: () => surface("tiles", 0x3f4346),
  canvas: () => surface("fabric", 0x7d7760),
  linen: () => surface("fabric", 0xd8d2c0),
  crate: () => surface("wood", 0x7c6442),
  sandbag: () => surface("burlap", 0x8a7c5c),
  olive: () => surface("metal", 0x515c42, { metalness: 0.25 }),
  redCross: () => flatMaterial(0xb3261e),
  paper: () => flatMaterial(0xe6dfcc, { roughness: 1 }),
  screen: () => flatMaterial(0x0f2a1c, { emissive: 0x2ad17a, emissiveIntensity: 1.6 }),
  bulb: () => flatMaterial(0xffd9a0, { emissive: 0xffb15c, emissiveIntensity: 6 }),
  coldBulb: () => flatMaterial(0xdfefff, { emissive: 0xbfe0ff, emissiveIntensity: 2.2 }),
  redBulb: () => flatMaterial(0x400000, { emissive: 0xff2020, emissiveIntensity: 5 }),
  window: () => flatMaterial(0x1f1a12, { emissive: 0xffa040, emissiveIntensity: 1.8 }),
  windowDark: () => flatMaterial(0x15181a, { roughness: 0.2, metalness: 0.3 }),
  foliage: () => flatMaterial(0x1f2b1d),
  trunk: () => surface("wood", 0x3a2d20),
  ceiling: () => surface("wood", 0x3b3026),
  floorboards: () => surface("wood", 0x4a3a2a),
};

export class Kit {
  readonly root = new THREE.Group();
  readonly colliders: Box[] = [];
  readonly solids: THREE.Mesh[] = [];
  readonly alarmLights: THREE.PointLight[] = [];
  private alarmGlows: Glow[] = [];
  /** The air of this world: environment() sets the mist, lamps add halos. */
  readonly atmosphere = new Atmosphere();
  /** Set by environment(). */
  skyMesh: THREE.Mesh | null = null;
  readonly alarmBulbs: THREE.Mesh[] = [];
  private updaters: ((dt: number, camera: THREE.Camera) => void)[] = [];
  private geos = new Map<string, THREE.BufferGeometry>();
  /** Environment models to instance when the world is finished (null: no models, box world). */
  readonly props: PropBatch | null = (() => {
    const lib = propLibrary();
    return lib ? new PropBatch(lib) : null;
  })();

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
      this.geo(`b${w}|${h}|${d}`, () => worldUvBox(w, h, d)),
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

  /**
   * Places an environment model. `collide` adds a collider: "auto" uses the
   * model's footprint, or give one. `solid` also adds an invisible box the
   * camera and bullets stop at. Returns the model, or undefined without models.
   */
  place(
    name: string,
    x: number,
    z: number,
    o: {
      rotY?: number;
      y?: number;
      scale?: number | [number, number, number];
      collide?: "auto" | { w: number; d: number; h: number } | false;
      solid?: boolean;
      /** Cast shadows (default true). */
      shadow?: boolean;
      /** Group copies by map area (metres) so off-screen ones are culled. */
      chunk?: number;
    } = {},
  ): PropModel | undefined {
    if (!this.props) return undefined;
    const model = this.props.add(name, placement(x, o.y ?? 0, z, o.rotY ?? 0, o.scale ?? 1), { shadow: o.shadow, chunk: o.chunk });
    if (!model || !o.collide) return model;
    let w: number, d: number, h: number;
    if (o.collide === "auto") {
      const s = typeof o.scale === "number" ? [o.scale, o.scale, o.scale] : (o.scale ?? [1, 1, 1]);
      const b = model.bounds;
      const bw = (b.max.x - b.min.x) * s[0]!;
      const bd = (b.max.z - b.min.z) * s[2]!;
      const c = Math.abs(Math.cos(o.rotY ?? 0));
      const sn = Math.abs(Math.sin(o.rotY ?? 0));
      w = bw * c + bd * sn;
      d = bw * sn + bd * c;
      h = b.max.y * s[1]! + (o.y ?? 0);
      // Centre of the rotated footprint.
      const cx = ((b.min.x + b.max.x) / 2) * s[0]!;
      const cz = ((b.min.z + b.max.z) / 2) * s[2]!;
      const r = o.rotY ?? 0;
      x += cx * Math.cos(r) + cz * Math.sin(r);
      z += -cx * Math.sin(r) + cz * Math.cos(r);
    } else ({ w, d, h } = o.collide);
    this.colliders.push(boxFromCenter(x, z, w, d, h));
    if (o.solid) this.proxy(x, z, w, h, d);
    return model;
  }

  /** An invisible box the camera and bullets collide with (stands in for a detailed model). */
  proxy(x: number, z: number, w: number, h: number, d: number, y = 0): void {
    const mesh = new THREE.Mesh(
      this.geo(`b${w}|${h}|${d}`, () => worldUvBox(w, h, d)),
      PROXY,
    );
    mesh.position.set(x, y + h / 2, z);
    mesh.visible = false;
    mesh.updateMatrixWorld();
    this.root.add(mesh);
    this.solids.push(mesh);
  }

  /** Turns every placed model into instanced meshes. Called once by finishWorld. */
  flushProps(): void {
    if (this.bags.length) {
      const bags = new THREE.InstancedMesh(sandbagGeometry(), M.sandbag(), this.bags.length);
      this.bags.forEach((m, i) => bags.setMatrixAt(i, m));
      bags.computeBoundingSphere();
      bags.castShadow = bags.receiveShadow = this.opts.shadows;
      bags.userData.ownGeometry = true;
      this.root.add(bags);
      this.bags = [];
    }
    this.props?.flush(this.root, { shadows: this.opts.shadows, noShadow: (n) => /^(grass|plant|flowers|wheat)/.test(n) });
  }

  /** A flat roof: dark roofing on top, a planked ceiling underneath (what you see from inside). */
  roofSlab(x: number, z: number, w: number, d: number, y: number, thick = 0.2): void {
    this.box(x, z, w, thick, d, M.roofDark(), { y, solid: false });
    const c = new THREE.Mesh(
      this.geo(`ceil${w}|${d}`, () => scaleUv(new THREE.PlaneGeometry(w, d), w / 2, d / 2)),
      M.ceiling(),
    );
    c.rotation.x = Math.PI / 2;
    c.position.set(x, y - 0.005, z);
    this.root.add(c);
  }

  /** An invisible wall (keeps the player inside the map). */
  blocker(x: number, z: number, w: number, d: number, h = 3): void {
    this.colliders.push(boxFromCenter(x, z, w, d, h));
  }

  ground(w: number, d: number, material: THREE.Material, x = 0, z = 0): THREE.Mesh {
    const g = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(w, d), w / 4, d / 4), material);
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
      this.geo(`p${w}|${d}`, () => scaleUv(new THREE.PlaneGeometry(w, d), w / 2, d / 2)),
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
  house(x: number, z: number, w: number, d: number, h: number, wallMat: THREE.Material, lit = false, o: HouseOptions = {}): void {
    if (this.props) {
      buildHouse(this, x, z, w, d, { lit, ...o });
      return;
    }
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
    this.box(x, z, 0.7, 0.12, 0.7, M.metalDark(), { y: height + 0.18, solid: false, shadow: false });
    this.box(x, z, 0.5, 0.12, 0.5, M.bulb(), { y: height + 0.06, solid: false, shadow: false });
    // A faint cone of light through the rain and haze.
    const cone = new THREE.Mesh(
      this.geo(`cone${height}`, () => {
        const g = new THREE.CylinderGeometry(0.25, 2.6, height, 20, 1, true);
        g.translate(0, height / 2, 0);
        return g;
      }),
      lightConeMaterial(color),
    );
    cone.position.set(x, 0, z);
    cone.renderOrder = 2;
    this.root.add(cone);
    this.atmosphere.addGlow(new THREE.Vector3(x, height - 0.25, z), color, light ? 1 : 0.6);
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
    this.atmosphere.addGlow(new THREE.Vector3(x, h - 0.2, z), color, 0.3);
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
    this.alarmGlows.push(this.atmosphere.addGlow(new THREE.Vector3(x, h - 0.4, z), 0xff2010, 0));
  }

  bed(x: number, z: number, rotY = 0): void {
    const along = Math.abs(Math.sin(rotY)) > 0.7;
    if (this.props) {
      this.place("bed", x, z, { rotY });
      this.colliders.push(boxFromCenter(x, z, along ? 2 : 0.9, along ? 0.9 : 2, 0.5));
      this.proxy(x, z, along ? 2 : 0.9, 0.5, along ? 0.9 : 2);
      return;
    }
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

  tree(x: number, z: number, size = 1, kind: "leafy" | "pine" | "dead" | "any" = "any"): void {
    if (this.props) {
      const r = hash2(x, z);
      const pool = kind === "any" ? (r < 0.5 ? TREES.leafy : r < 0.85 ? TREES.pine : TREES.dead) : TREES[kind];
      const name = pool[Math.floor(hash2(z, x) * pool.length)]!;
      this.place(name, x, z, { rotY: r * Math.PI * 2, scale: size * (0.85 + hash2(x + 1, z) * 0.3) });
      this.colliders.push(boxFromCenter(x, z, 0.6, 0.6, 4));
      return;
    }
    this.box(x, z, 0.35 * size, 2 * size, 0.35 * size, M.trunk(), { collideHeight: 3 });
    const g = this.geo(`tree${size}`, () => new THREE.ConeGeometry(1.6 * size, 4 * size, 6));
    const leaves = new THREE.Mesh(g, M.foliage());
    leaves.position.set(x, 2 * size + 1.6 * size, z);
    leaves.castShadow = this.opts.shadows;
    this.root.add(leaves);
  }

  /**
   * A band of trees between two rectangles (inner keeps clear, outer is the
   * edge): scenery past the map's walls. No colliders, no shadows.
   */
  forest(inner: Rect, outer: Rect, spacing = 6, kinds: (keyof typeof FAR_TREES)[] = ["pine", "leafy"]): void {
    if (!this.props) return;
    const step = this.opts.lowSpec ? spacing * 1.4 : spacing;
    for (let x = outer.x0; x <= outer.x1; x += step) {
      for (let z = outer.z0; z <= outer.z1; z += step) {
        const jx = x + (hash2(x, z) - 0.5) * step * 0.9;
        const jz = z + (hash2(z, x) - 0.5) * step * 0.9;
        if (jx > inner.x0 && jx < inner.x1 && jz > inner.z0 && jz < inner.z1) continue;
        const pool = FAR_TREES[kinds[Math.floor(hash2(jx + 3, jz) * kinds.length)]!];
        const name = pool[Math.floor(hash2(jx, jz + 7) * pool.length)]!;
        this.place(name, jx, jz, { rotY: hash2(jz, jx) * 6.28, scale: 0.9 + hash2(jx - 5, jz) * 0.5, shadow: false, chunk: 64 });
      }
    }
  }

  /**
   * Sprinkles small models (grass, rocks, bushes) over an area, keeping off
   * colliders and any rectangles in `avoid`. Only "big" kinds collide.
   */
  scatter(
    names: string[],
    area: Rect,
    count: number,
    o: { avoid?: Rect[]; scale?: [number, number]; collide?: boolean; seed?: number } = {},
  ): void {
    if (!this.props) return;
    const n = this.opts.lowSpec ? Math.ceil(count * 0.5) : count;
    const avoid = o.avoid ?? [];
    let seed = o.seed ?? 1;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const blocked = (x: number, z: number) =>
      avoid.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) ||
      this.colliders.some((c) => x > c.minX - 0.6 && x < c.maxX + 0.6 && z > c.minZ - 0.6 && z < c.maxZ + 0.6 && c.height > 0.5);
    for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) {
      const x = area.x0 + rnd() * (area.x1 - area.x0);
      const z = area.z0 + rnd() * (area.z1 - area.z0);
      if (blocked(x, z)) continue;
      const [a, b] = o.scale ?? [0.8, 1.25];
      this.place(names[Math.floor(rnd() * names.length)]!, x, z, {
        rotY: rnd() * 6.28,
        scale: a + rnd() * (b - a),
        collide: o.collide ? "auto" : false,
      });
      i++;
    }
  }

  crate(x: number, z: number, stack = 1): void {
    if (this.props) {
      for (let i = 0; i < stack; i++) this.place("Prop_Crate", x, z, { y: i * 1.1, rotY: (hash2(x, z + i) - 0.5) * 0.3, scale: 1.03 });
      this.colliders.push(boxFromCenter(x, z, 1.1, 1.1, stack * 1.1));
      this.proxy(x, z, 1.1, stack * 1.1, 1.1);
      return;
    }
    for (let i = 0; i < stack; i++) this.box(x, z, 1.1, 1.1, 1.1, M.crate(), { y: i * 1.1 });
  }

  /** Low concrete barrier, good cover. */
  barrier(x: number, z: number, alongZ = false): void {
    this.box(x, z, alongZ ? 0.6 : 2.4, 1.05, alongZ ? 2.4 : 0.6, M.concrete());
  }

  sandbags(x: number, z: number, w: number, d: number): void {
    sandbagWall(this, x, z, w, d);
  }

  private bags: THREE.Matrix4[] = [];
  /** One sandbag, drawn with all the others in a single instanced mesh. */
  addSandbag(m: THREE.Matrix4): void {
    this.bags.push(m);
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
  /** A column of smoke (chimneys, fires). */
  smoke(x: number, y: number, z: number, o: Partial<EmitterOptions> = {}): Emitter {
    const e = new Emitter("smoke", new THREE.Vector3(x, y, z), o, this.opts.lowSpec);
    this.root.add(e.points);
    this.every((dt) => e.update(dt));
    return e;
  }

  /**
   * An open fire: flames, embers, smoke, a flickering light and a halo in the
   * air. `scale` 1 is a campfire.
   */
  fire(x: number, y: number, z: number, scale = 1, castLight = true): void {
    const at = new THREE.Vector3(x, y, z);
    const parts = [
      new Emitter(
        "flame",
        at,
        { size: [0.5 * Math.sqrt(scale), 0.1], rise: 1.3 * Math.sqrt(scale), source: 0.3 * scale, count: Math.round(46 * scale) },
        this.opts.lowSpec,
      ),
      new Emitter("embers", at, { spread: 1.4 * scale }, this.opts.lowSpec),
      new Emitter(
        "smoke",
        at.clone().add(new THREE.Vector3(0, 0.6 * scale, 0)),
        { size: [0.6 * scale, 3.5 * scale], color: 0x5a4438, opacity: 0.32, rise: 0.9 * Math.sqrt(scale) },
        this.opts.lowSpec,
      ),
    ];
    for (const p of parts) this.root.add(p.points);
    // Each point light costs every lit material, so big fires share a few.
    const light = new THREE.PointLight(0xff8a3a, (this.opts.lowSpec ? 6 : 10) * scale, 9 * scale, 1.6);
    light.position.set(x, y + 0.8 * scale, z);
    if (castLight) this.root.add(light);
    const glow = this.atmosphere.addGlow(new THREE.Vector3(x, y + 0.7 * scale, z), 0xff8a3a, 0.7 * scale);
    let t = Math.random() * 10;
    this.every((dt) => {
      t += dt;
      for (const p of parts) p.update(dt);
      const flicker = 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 27) * 0.07;
      light.intensity = (this.opts.lowSpec ? 6 : 10) * scale * flicker;
      glow.strength = 0.7 * scale * flicker;
    });
  }

  rain(count: number, outdoors: (camera: THREE.Camera) => boolean = () => true): void {
    if (count <= 0) return;
    // Drops landing around the player.
    const splashes = new Splashes(this.opts.lowSpec ? 120 : 320);
    this.root.add(splashes.points);
    this.every((dt, camera) => {
      splashes.points.visible = outdoors(camera);
      if (splashes.points.visible) splashes.update(dt, camera);
    });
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
    for (const g of this.alarmGlows) g.strength = on ? 0.8 : 0;
    if (on) {
      let t = 0;
      this.alarmPulse = (dt) => {
        t += dt;
        const k = 0.5 + 0.5 * Math.sin(t * 6);
        for (const l of this.alarmLights) l.intensity = 6 + 22 * k;
        for (const g of this.alarmGlows) g.strength = 0.25 + 0.8 * k;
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
      // Instanced models share the environment library's geometry: free only their instance data.
      if ((o as THREE.InstancedMesh).isInstancedMesh) {
        if (o.userData.ownGeometry) (o as THREE.InstancedMesh).geometry.dispose();
        (o as THREE.InstancedMesh).dispose();
        return;
      }
      if (mesh.isMesh || (o as THREE.LineSegments).isLineSegments) {
        // Shared geometries from the kit cache are disposed once below.
        if (![...this.geos.values()].includes(mesh.geometry)) mesh.geometry?.dispose();
      }
      if ((o as THREE.Light).isLight) (o as THREE.Light).dispose?.();
      if ((o as THREE.Points).isPoints) {
        (o as THREE.Points).geometry.dispose();
        ((o as THREE.Points).material as THREE.Material).dispose();
      }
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
    // mist: [density, base height, falloff, patchiness, lamp scatter, brightness vs. the horizon colour]
    "night-rain": {
      sky: SKIES.rain,
      fog: [10, 58],
      hemi: [0x5d6e7a, 0x1d1b15, 0.95],
      moon: [0x9fb4c8, 0.9],
      env: 0.35,
      mist: [0.032, 0, 2.2, 0.7, 1.0, 1.7],
    },
    "village-night": {
      sky: SKIES.rain,
      fog: [12, 62],
      hemi: [0x5a6878, 0x201c16, 0.9],
      moon: [0xa9bcd0, 0.85],
      env: 0.35,
      mist: [0.032, 0, 2.6, 0.7, 1.0, 1.7],
    },
    interior: {
      sky: SKIES.night,
      fog: [10, 40],
      hemi: [0x46505a, 0x15140f, 0.8],
      moon: [0x9fb4c8, 0.0],
      env: 0.25,
      mist: [0.012, 0, 3, 0.3, 0.6, 1.4],
    },
    "base-night": {
      sky: SKIES.night,
      fog: [16, 80],
      hemi: [0x56667a, 0x1d1b15, 0.95],
      moon: [0x9fb4c8, 0.9],
      env: 0.3,
      mist: [0.02, 0, 2.2, 0.65, 0.9, 1.4],
    },
    memory: {
      sky: SKIES.memory,
      fog: [12, 70],
      hemi: [0xb9b7b0, 0x4a463c, 0.9],
      moon: [0xfff2dc, 1.1],
      env: 0.45,
      mist: [0.018, 0, 4, 0.5, 0.3, 0.95],
    },
    "rooftop-dawn": {
      sky: SKIES.night,
      fog: [40, 220],
      hemi: [0x8c9bb8, 0x2d2620, 1.1],
      moon: [0xffb27a, 1.4],
      env: 0.5,
      mist: [0.06, -28, 7, 0.6, 0.6, 1.5],
    },
  } as const;
  const p = presets[preset];
  const sky = new Sky(p.sky);
  kit.root.add(sky.mesh);
  kit.skyMesh = sky.mesh;
  scene.background = null;
  // Reflections and ambient light come from this sky (see Engine.refreshReflections), which is dark: scale it up.
  // The boost is for dark night skies; a bright sky (day, sunrise) needs little.
  const darkSky = preset !== "memory";
  const envGain = (t: number) => (darkSky ? 5.5 + (1.2 - 5.5) * t : 1.2);
  const hemiGain = (t: number) => (darkSky ? 1.5 + (1.0 - 1.5) * t : 1.0);
  scene.environmentIntensity = p.env * envGain(0);
  scene.fog = new THREE.Fog(sky.horizon.getHex(), p.fog[0], p.fog[1]);
  const air = kit.atmosphere.mist;
  [air.density, air.base, air.falloff, air.patchiness, air.scatter] = p.mist;
  air.color.copy(sky.horizon).multiplyScalar(p.mist[5]);

  const hemiNight = new THREE.Color(p.hemi[0]);
  const hemiDawn = new THREE.Color(0xc0a7a0);
  const moonNight = new THREE.Color(p.moon[0]);
  const moonDawn = new THREE.Color(0xffb27a);
  const hemi = new THREE.HemisphereLight(p.hemi[0], p.hemi[1], p.hemi[2] * hemiGain(0));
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
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.02;
    moon.shadow.radius = 2.5; // softer edges
  }
  kit.root.add(moon, moon.target);
  // The sky follows the camera; shadows follow it too, so they cover wherever the player is.
  kit.every((dt, camera) => {
    sky.update(dt, camera);
    moon.position.set(camera.position.x - 18, 30, camera.position.z + 12);
    moon.target.position.set(camera.position.x, 0, camera.position.z);
  });

  return (t: number) => {
    sky.setDawn(t);
    (scene.fog as THREE.Fog).color.copy(sky.horizon);
    hemi.color.copy(hemiNight).lerp(hemiDawn, t);
    hemi.intensity = (p.hemi[2] + t * 0.5) * hemiGain(t);
    moon.color.copy(moonNight).lerp(moonDawn, t);
    moon.intensity = Math.max(p.moon[1], 0.4) + t * 0.8;
    scene.environmentIntensity = (p.env + t * 0.4) * envGain(t);
    // Morning: the mist warms and thins a little, and the sun breaks through in shafts.
    air.color.copy(sky.horizon).multiplyScalar(p.mist[5] * (1 - t * 0.6));
    air.density = p.mist[0] * (1 - t * 0.35);
    kit.atmosphere.sunDir.set(0.6, -0.15 + t * 0.25, -0.8).normalize();
    kit.atmosphere.sunColor.set(0xffb070).multiplyScalar(0.5);
    kit.atmosphere.sunAmount = Math.max(0, (t - 0.25) / 0.75);
  };
}

/** Wraps a kit into the World shape every chapter uses. */
export function finishWorld(kit: Kit, points: Record<string, Point>, extra: Partial<World> = {}): World {
  kit.flushProps();
  return {
    root: kit.root,
    colliders: kit.colliders,
    solids: kit.solids,
    points,
    update: (dt, camera) => kit.update(dt, camera),
    setAlarm: (on) => kit.setAlarm(on),
    atmosphere: kit.atmosphere,
    sky: kit.skyMesh ?? undefined,
    fire: (x, y, z, scale, light) => kit.fire(x, y, z, scale, light),
    dispose: () => kit.dispose(),
    ...extra,
  };
}

/** A box whose UVs are in metres / 2, so textures keep their scale on any size of box. */
export function worldUvBox(w: number, h: number, d: number, metresPerTile = 2): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // Face order: +x, -x, +y, -y, +z, -z; four vertices each.
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f]!;
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, (uv.getX(idx) * su) / metresPerTile, (uv.getY(idx) * sv) / metresPerTile);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export function scaleUv<T extends THREE.BufferGeometry>(g: T, su: number, sv: number): T {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  uv.needsUpdate = true;
  return g;
}

const coneMats = new Map<number, THREE.Material>();
function lightConeMaterial(color: number): THREE.Material {
  let m = coneMats.get(color);
  if (!m) {
    m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vView;
        void main() { vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying float vY; varying vec3 vN; varying vec3 vView;
        void main() { float rim = pow(1.0 - abs(dot(vN, vView)), 1.5); float a = vY * vY * 0.11 * (1.0 - rim * 0.6); gl_FragColor = vec4(uColor * a, a); }`,
    });
    coneMats.set(color, m);
  }
  return m;
}
