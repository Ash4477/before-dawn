import type * as THREE from "three";
import { environment, finishWorld, Kit, M, type Rect, type World, type WorldOptions } from "./kit";

/**
 * Act 2: Dunmar village at night. A main street runs north from the south
 * entrance (+Z) past the square and its well to the "weapons depot" at the
 * north end, which is really a field hospital. Alleys on both sides let the
 * player sneak around patrols.
 */
export function buildDunmar(scene: THREE.Scene, opts: WorldOptions): World {
  const kit = new Kit(scene, opts);
  environment(scene, kit, "village-night");

  kit.ground(70, 90, M.grassWet());
  kit.patch(0, 4, 9, 64, M.roadWet());
  kit.patch(0, 0, 18, 14, M.roadWet(), 0.012);

  // Houses along the street.
  const houseW = (x: number, z: number, w: number, d: number, lit: boolean) => kit.house(x, z, w, d, 3, M.plaster(), lit);
  houseW(-9, 24, 8, 7, true);
  houseW(-9, 13, 8, 7, false);
  houseW(-12, 0, 6, 8, true);
  houseW(-9, -11, 8, 7, false);
  houseW(9, 24, 8, 7, false);
  houseW(9, 13, 8, 7, true);
  houseW(12, 0, 6, 8, false);
  houseW(9, -11, 8, 7, true);

  // The well in the square.
  if (kit.place("well", 0, 0, { rotY: Math.PI / 2, collide: { w: 1.7, d: 1.7, h: 1.2 }, solid: true })) {
    kit.place("Floor_UnevenBrick", 0, 0, { y: 0.015, scale: [2.4, 1, 2.4] });
  } else {
    kit.box(0, 0, 1.6, 0.9, 1.6, M.stone());
    kit.box(-0.7, 0, 0.12, 1.8, 0.12, M.woodDark(), { y: 0.9, solid: false });
    kit.box(0.7, 0, 0.12, 1.8, 0.12, M.woodDark(), { y: 0.9, solid: false });
    kit.box(0, 0, 1.6, 0.12, 0.3, M.woodDark(), { y: 2.6, solid: false });
  }

  // Low garden walls and crates in the alleys: cover for sneaking.
  kit.box(-15, 18, 0.4, 1.1, 5, M.stone());
  kit.box(15, 19, 0.4, 1.1, 5, M.stone());
  kit.crate(-16.5, 9);
  kit.crate(-16.5, 7.9);
  kit.crate(16.5, 6);
  kit.box(-15.5, -4, 3, 1.1, 0.4, M.stone());
  kit.box(15.5, -5, 3, 1.1, 0.4, M.stone());
  kit.crate(-6, -15.5);
  kit.crate(6.5, -15);
  // Two carts left in the street.
  if (kit.place("cart", -3.5, 9, { rotY: Math.PI / 2 + 0.15, collide: { w: 2.6, d: 0.9, h: 1.1 }, solid: true })) {
    kit.place("Prop_Wagon", 3.6, -5, { rotY: 0.08, collide: { w: 1.9, d: 3.6, h: 1.1 }, solid: true });
  } else {
    kit.box(-3.5, 9, 2.6, 1.0, 0.8, M.woodDark());
    kit.box(3.6, -6, 0.8, 1.0, 2.4, M.woodDark());
  }

  // Village edge: fences and trees.
  if (kit.props) {
    for (let z = -39; z <= 39; z += 2.06) {
      kit.place("Prop_WoodenFence_Single", -22, z, { rotY: Math.PI / 2 + Math.sin(z * 3.1) * 0.04 });
      kit.place("Prop_WoodenFence_Single", 22, z, { rotY: Math.PI / 2 + Math.cos(z * 2.3) * 0.04 });
    }
  } else {
    kit.box(-22, 0, 0.3, 1.6, 80, M.wood());
    kit.box(22, 0, 0.3, 1.6, 80, M.wood());
  }
  kit.blocker(-22, 0, 0.5, 80, 3);
  kit.blocker(22, 0, 0.5, 80, 3);
  kit.blocker(0, 40, 44, 0.5, 3);
  kit.blocker(0, -44, 44, 0.5, 3);
  for (const [x, z] of [
    [-19, 30],
    [19, 31],
    [-20, -20],
    [20, -24],
    [-14, -38],
    [-8, -41],
    [6, -40],
    [13, -37],
    [-18, 12],
    [19, -12],
  ] as const)
    kit.tree(x, z, 1.1);

  // The field hospital ("weapons depot"): x -8..8, z -31..-21.
  const hz = -26;
  kit.room(0, hz, 16, 10, 3.4, M.plasterDark(), {
    s: [{ at: 8, width: 2.4 }],
    n: [{ at: 3, width: 1.6 }],
  });
  kit.roofSlab(0, hz, 16.6, 10.6, 3.4, 0.25);
  kit.patch(0, hz, 15.6, 9.6, M.floorboards(), 0.02);
  if (kit.props) {
    // One long tiled roof, ridge running east-west, stretched a little to the 16 x 10 footprint.
    kit.place("Roof_RoundTiles_8x14", 0, hz, { y: 3.4, rotY: Math.PI / 2, scale: [1.25, 1, 16 / 14] });
    kit.place("Roof_Front_Brick8", 7.91, hz, { y: 3.4, rotY: Math.PI / 2, scale: [1.25, 1, 1] });
    kit.place("Roof_Front_Brick8", -7.91, hz, { y: 3.4, rotY: -Math.PI / 2, scale: [1.25, 1, 1] });
  } else kit.redCross(0, hz, 3.68, "up", 3);
  kit.redCross(4, -21, 3.0, "s", 1.0);
  // A canvas partition: Lena's corner at the east end.
  kit.wall(3, -31, 3, -21.6, 2.4, M.canvas(), [{ at: 4.6, width: 1.4 }], 0.1);
  // Beds.
  for (const z of [-29.5, -27.5, -25.5, -23.5]) kit.bed(-6.4, z, Math.PI / 2);
  kit.bed(-1.6, -29.6, Math.PI / 2);
  kit.bed(-1.6, -27.4, Math.PI / 2);
  kit.bed(6.4, -29.8, Math.PI / 2);
  // The table with the letters, just inside the door.
  kit.table(1.9, -22.8, 1.2, 0.8);
  if (kit.props) {
    kit.place("shelf", -7.55, -22.4, { rotY: Math.PI / 2, collide: "auto" });
    kit.place("drawer", -3.6, -30.55, { collide: "auto" });
    kit.place("first_aid", -3.3, -30.6, { y: 0.86, rotY: 0.3 });
    kit.place("chair", 2.9, -23.3, { rotY: -Math.PI / 2 - 0.3 });
    kit.place("stool", -4.6, -26.5, { rotY: 0.4 });
    kit.place("barrel", 7.4, -21.9, { collide: "auto" });
  }
  kit.ceilingLight(-3, -26, 3.4, 0xffd9a8, 9, 9);
  kit.ceilingLight(5.5, -27, 2.4, 0xffd9a8, 5, 6);

  dressVillage(kit);

  kit.lamp(-4.5, 18, true);
  kit.lamp(4.5, -2, true);
  kit.lamp(-4, -18, true);
  kit.lamp(16, 26, false);

  return finishWorld(kit, {
    start: { x: 0, z: 34, yaw: 0 },
    theoStart: { x: 1.5, z: 35 },
    squareEdge: { x: 0, z: 8 },
    well: { x: 0.9, z: 1.2 },
    womanHome: { x: -12, z: 4.6 },
    hospitalDoor: { x: 0, z: -19.5, yaw: 0 },
    inside: { x: 0, z: -23, yaw: 0 },
    letters: { x: 1.9, z: -22.8 },
    lenaSpot: { x: 5.2, z: -28 },
    child: { x: 6.4, z: -29.8 },
    curtain: { x: 3, z: -26.4 },
    backDoor: { x: -5, z: -31 },
    evacExit: { x: -5, z: -39 },
    outsideAfter: { x: 0, z: -15, yaw: Math.PI },
  });
}

/** Barrels, hay and firewood by the houses; grass, bushes and rocks; woods past the fences. */
function dressVillage(kit: Kit): void {
  if (!kit.props) return;
  const small = (name: string, x: number, z: number, rotY = 0) => kit.place(name, x, z, { rotY, collide: "auto" });
  small("barrel", -4.7, 20.6);
  small("barrel", -4.8, 19.6, 1.2);
  small("hay", 4.8, 27.2);
  small("barrel", 4.8, 16.3, 0.4);
  small("sacks", -4.9, 15.5, 1.4);
  small("logs", -16.2, 13.2, 0.2);
  small("barrel", 15.4, 2.9);
  small("hay", -15.4, -1.9);
  small("barrel", -4.7, -8.4, 2.1);
  small("sacks", 4.8, -13.8, -0.4);
  small("barrel", 7.2, -19.8);
  small("barrel", -7.6, -19.6, 0.7);
  // A porch corner someone left in a hurry: rocking chair, side table, lantern, bucket.
  small("rocking_chair", -4.5, 22.6, Math.PI / 2 + 0.35);
  small("table_small", -4.7, 23.7, Math.PI / 2);
  kit.place("lantern_prop", -4.75, 23.6, { y: 0.53, rotY: 0.4 });
  small("bucket_prop", 4.6, 26.0, 0.8);
  small("crate_small", 15.2, 4.0, 0.3);
  kit.place("bench", -2.2, 3.2, { rotY: 0 });
  kit.place("bench", 2.4, -3.1, { rotY: Math.PI });

  const street: Rect = { x0: -5.2, z0: -21, x1: 5.2, z1: 44 };
  const square: Rect = { x0: -9.5, z0: -7.5, x1: 9.5, z1: 7.5 };
  const hospital: Rect = { x0: -9, z0: -33, x1: 9, z1: -18 };
  const back: Rect = { x0: -7, z0: -42, x1: -3, z1: -30 }; // the evacuation path out the back door
  const play: Rect = { x0: -21.5, z0: -43, x1: 21.5, z1: 39.5 };
  const avoid = [street, square, hospital, back];
  kit.scatter(["grass", "grass", "grass_short", "grass_short", "plant", "flowers"], play, 420, { avoid, seed: 11 });
  kit.scatter(["bush_1", "bush_2", "bush_berries"], play, 26, { avoid, seed: 5, scale: [0.8, 1.3] });
  kit.scatter(["rock_1", "rock_2", "rock_3", "rock_moss_1", "rock_moss_2"], play, 18, { avoid, seed: 3, scale: [0.6, 1.1] });
  kit.scatter(["stump", "log_moss"], { x0: -21, z0: -43, x1: 21, z1: -34 }, 4, { avoid, seed: 9 });
  // Fields and woods beyond the fences.
  kit.scatter(["grass", "grass_short", "wheat", "wheat"], { x0: -34, z0: -50, x1: -23, z1: 46 }, 160, { seed: 21 });
  kit.scatter(["grass", "grass_short", "wheat", "wheat"], { x0: 23, z0: -50, x1: 34, z1: 46 }, 160, { seed: 22 });
  kit.forest({ x0: -34, z0: -52, x1: 34, z1: 50 }, { x0: -64, z0: -82, x1: 64, z1: 80 });
}
