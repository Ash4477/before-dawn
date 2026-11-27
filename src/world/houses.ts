import * as THREE from "three";
import { boxFromCenter } from "../engine/collision";
import { flatMaterial } from "../core/humanoid";
import type { Kit } from "./kit";
import { placement } from "./props";

/**
 * Village houses assembled from the Medieval Village MegaKit: 2 m wall
 * pieces on a grid, timber corners, windows with shutters, a door, gable
 * ends and a tiled roof sized to the footprint. Houses are solid blocks for
 * gameplay (one collider), so only the outside is built.
 */

export type Side = "n" | "s" | "e" | "w";

export interface HouseOptions {
  /** Number of storeys (1 or 2). Picked from the position when left out. */
  floors?: 1 | 2;
  /** Which side the front door is on. Defaults to the side facing the map's centre line. */
  door?: Side;
  /** Warm light in some windows. */
  lit?: boolean;
  /** "village": brick ground floor, shutters, vines. "barracks": plain plaster, no frills. */
  style?: "village" | "barracks";
  /** Ground height (the town seen from the tower roof sits far below). */
  y?: number;
  /** Add a collider and camera blocker (default true). */
  solid?: boolean;
  /** Cast shadows (default true; off for far scenery). */
  shadow?: boolean;
  /** Allow chimney smoke (default true). */
  smoke?: boolean;
}

const STOREY = 3.12;
/** Roof models exist for these (width x depth) footprints; the ridge runs along depth. */
const ROOFS: Record<number, number[]> = { 4: [4, 6, 8], 6: [4, 6, 8, 10, 12], 8: [8, 10, 12] };

const nearest = (v: number, options: number[]) => options.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) - 1e-6 ? b : a));

/** Small deterministic hash so a house at the same spot always looks the same. */
function rng(x: number, z: number): () => number {
  let s = Math.floor(x * 73856093) ^ Math.floor(z * 19349663) ^ 0x5bd1e995;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let glowLit: THREE.Material | null = null;
let glowDark: THREE.Material | null = null;

/**
 * Builds a house centred at (x, z) with roughly the footprint w x d (snapped
 * to the 2 m grid). Returns the footprint actually used, in world axes.
 */
export function buildHouse(
  kit: Kit,
  x: number,
  z: number,
  w: number,
  d: number,
  o: HouseOptions = {},
): { w: number; d: number; h: number } {
  const rand = rng(x, z);
  const style = o.style ?? "village";
  // Local frame: width along local x (gables face local ±z). Turn the house if the footprint is wider than deep.
  const turned = w > d;
  const W = nearest(Math.min(w, d), [4, 6, 8]);
  const D = nearest(Math.max(w, d), ROOFS[W]!);
  const rotY = turned ? Math.PI / 2 : 0;
  const floors = o.floors ?? (style === "barracks" ? 1 : rand() < 0.55 ? 2 : 1);
  const top = floors * STOREY;

  // Which local side the door is on.
  const worldDoor: Side = o.door ?? (Math.abs(x) >= Math.abs(z) ? (x > 0 ? "w" : "e") : z > 0 ? "n" : "s");
  const toLocal: Record<Side, Side> = turned ? { n: "e", s: "w", e: "s", w: "n" } : { n: "n", s: "s", e: "e", w: "w" };
  const doorSide = toLocal[worldDoor];

  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  /** Places a model at local (lx, y, lz) with a local turn. */
  const base = o.y ?? 0;
  const put = (name: string, lx: number, y: number, lz: number, r = 0, scale?: number | [number, number, number]) =>
    kit.place(name, x + lx * cos + lz * sin, z - lx * sin + lz * cos, { y: base + y, rotY: rotY + r, scale, shadow: o.shadow });

  glowLit ??= flatMaterial(0x2a1a08, { emissive: 0xffa24a, emissiveIntensity: 2.2 });
  glowDark ??= flatMaterial(0x0b0c0d, { roughness: 1 });

  const lit: THREE.Matrix4[] = [];
  const dark: THREE.Matrix4[] = [];
  const brickBase = style === "village" && rand() < 0.6;
  const plaster = (kind: "Straight" | "Door" | "WindowWide" | "WindowThin" | "WindowRound", brick: boolean) => {
    const mat = brick ? "UnevenBrick" : "Plaster";
    switch (kind) {
      case "Straight":
        return brick ? "Wall_UnevenBrick_Straight" : "Wall_Plaster_Straight";
      case "Door":
        return `Wall_${mat}_Door_${rand() < 0.5 ? "Flat" : "Round"}`;
      case "WindowWide":
        return `Wall_${mat}_Window_Wide_Flat`;
      case "WindowRound":
        return `Wall_${mat}_Window_Wide_Round`;
      case "WindowThin":
        return `Wall_${mat}_Window_Thin_Round`;
    }
  };
  const windowFor: Record<string, string> = {
    Window_Wide_Flat: "Window_Wide_Flat1",
    Window_Wide_Round: "Window_Wide_Round1",
    Window_Thin_Round: "Window_Thin_Round1",
  };
  const shutterFor: Record<string, string[]> = {
    Window_Wide_Flat: ["WindowShutters_Wide_Flat_Closed", "WindowShutters_Wide_Flat_Open"],
    Window_Wide_Round: ["WindowShutters_Wide_Round_Closed"],
    Window_Thin_Round: ["WindowShutters_Thin_Round_Closed", "WindowShutters_Thin_Round_Open"],
  };

  // Sides: outward direction and the pieces' run along the side.
  const sides: { side: Side; count: number; r: number; at: (i: number) => [number, number] }[] = [
    { side: "s", count: W / 2, r: 0, at: (i) => [-W / 2 + 1 + i * 2, D / 2] },
    { side: "n", count: W / 2, r: Math.PI, at: (i) => [W / 2 - 1 - i * 2, -D / 2] },
    { side: "e", count: D / 2, r: Math.PI / 2, at: (i) => [W / 2, D / 2 - 1 - i * 2] },
    { side: "w", count: D / 2, r: -Math.PI / 2, at: (i) => [-W / 2, -D / 2 + 1 + i * 2] },
  ];
  const inset = 0.09; // wall pieces' outer face sits 0.09 m in front of their origin
  const windowKinds =
    style === "barracks" ? (["WindowWide"] as const) : (["WindowWide", "WindowWide", "WindowRound", "WindowThin"] as const);
  const houseWindow = windowKinds[Math.floor(rand() * windowKinds.length)]!;

  for (let f = 0; f < floors; f++) {
    const y = f * STOREY;
    const brick = brickBase && f === 0;
    for (const s of sides) {
      const doorAt = f === 0 && s.side === doorSide ? Math.floor((s.count - 1) / 2 + (rand() < 0.5 ? 0 : 0.5)) : -1;
      for (let i = 0; i < s.count; i++) {
        const [px, pz] = s.at(i);
        // Pull the piece in so its outer face lies on the footprint edge.
        const ox = s.side === "e" ? -inset : s.side === "w" ? inset : 0;
        const oz = s.side === "s" ? -inset : s.side === "n" ? inset : 0;
        const lx = px + ox;
        const lz = pz + oz;
        let kind: "Straight" | "Door" | "WindowWide" | "WindowThin" | "WindowRound";
        if (i === doorAt) kind = "Door";
        else {
          const end = i === 0 || i === s.count - 1;
          const chance = f > 0 ? 0.7 : end ? 0.3 : 0.55;
          kind = rand() < chance ? houseWindow : "Straight";
        }
        let name = plaster(kind, brick);
        if (kind === "Straight" && !brick && f > 0 && style === "village" && rand() < 0.5) name = "Wall_Plaster_WoodGrid";
        if (kind === "Straight" && brick && rand() < 0.3) name = "Wall_Plaster_Straight_Base";
        put(name, lx, y, lz, s.r);

        if (kind === "Door") {
          // The door leaf hangs from its left hinge, set back into the opening.
          const back = 0.12;
          const hx = -0.53;
          const dx = hx * Math.cos(s.r) + -back * Math.sin(s.r);
          const dz = -hx * Math.sin(s.r) + -back * Math.cos(s.r);
          put(name.endsWith("Round") ? "Door_1_Round" : rand() < 0.5 ? "Door_1_Flat" : "Door_4_Flat", lx + dx, y, lz + dz, s.r);
        } else if (kind !== "Straight") {
          const key = name.replace(/^Wall_(Plaster|UnevenBrick)_/, "");
          put(windowFor[key]!, lx, y, lz, s.r);
          const shutters = shutterFor[key]!;
          if (style === "village" && rand() < 0.6) put(shutters[Math.floor(rand() * shutters.length)]!, lx, y, lz, s.r);
          // Behind the glass: warm light or darkness (the houses are hollow).
          const back = 0.2;
          const gx = lx - back * Math.sin(s.r);
          const gz = lz - back * Math.cos(s.r);
          (o.lit && rand() < 0.55 ? lit : dark).push(
            placement(x + gx * cos + gz * sin, base + y + 1.72, z - gx * sin + gz * cos, rotY + s.r),
          );
        }
      }
    }
    // Timber corner posts.
    for (const [cx, cz] of [
      [-W / 2, -D / 2],
      [W / 2, -D / 2],
      [-W / 2, D / 2],
      [W / 2, D / 2],
    ] as const) {
      put("Corner_Exterior_Wood", cx, y, cz, 0, [1, STOREY / 3, 1]);
    }
  }

  // Roof, gable ends and a chimney.
  put(`Roof_RoundTiles_${W}x${D}`, 0, top, 0);
  put(`Roof_Front_Brick${W}`, 0, top, D / 2 - inset, 0);
  put(`Roof_Front_Brick${W}`, 0, top, -D / 2 + inset, Math.PI);
  if (style === "village" && rand() < 0.75) {
    const cz = (rand() - 0.5) * (D - 3);
    const chimney = put(rand() < 0.5 ? "Prop_Chimney" : "Prop_Chimney2", W / 4, top + 0.6, cz);
    // Some hearths are still burning.
    if (chimney && o.smoke !== false && rand() < 0.5) {
      const lx = W / 4;
      kit.smoke(x + lx * cos + cz * sin, base + top + 0.6 + chimney.bounds.max.y, z - lx * sin + cz * cos, { count: 26, opacity: 0.3 });
    }
  }
  // Ivy on some village walls.
  if (style === "village" && rand() < 0.5) {
    const s = sides[Math.floor(rand() * 4)]!;
    const [px, pz] = s.at(Math.floor(rand() * s.count));
    const out = 0.05;
    put(rand() < 0.5 ? "Prop_Vine1" : "Prop_Vine2", px + out * Math.sin(s.r), top - 0.1, pz + out * Math.cos(s.r), s.r);
  }

  for (const [list, mat] of [
    [lit, glowLit],
    [dark, glowDark],
  ] as const) {
    if (!list.length) continue;
    const panes = new THREE.InstancedMesh(PANE, mat, list.length);
    list.forEach((m, i) => panes.setMatrixAt(i, m));
    panes.computeBoundingSphere();
    kit.root.add(panes);
  }

  // One collider and camera blocker for the whole house.
  const ww = turned ? D : W;
  const dd = turned ? W : D;
  if (o.solid !== false) {
    kit.colliders.push(boxFromCenter(x, z, ww, dd, top + 3));
    kit.proxy(x, z, ww, top + 2, dd);
  }
  return { w: ww, d: dd, h: top };
}

const PANE = new THREE.PlaneGeometry(1.5, 1.5);
