import type * as THREE from "three";
import { environment, finishWorld, Kit, M, type World, type WorldOptions } from "./kit";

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
  kit.box(0, 0, 1.6, 0.9, 1.6, M.stone());
  kit.box(-0.7, 0, 0.12, 1.8, 0.12, M.woodDark(), { y: 0.9, solid: false });
  kit.box(0.7, 0, 0.12, 1.8, 0.12, M.woodDark(), { y: 0.9, solid: false });
  kit.box(0, 0, 1.6, 0.12, 0.3, M.woodDark(), { y: 2.6, solid: false });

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
  kit.box(-3.5, 9, 2.6, 1.0, 0.8, M.woodDark()); // a cart
  kit.box(3.6, -6, 0.8, 1.0, 2.4, M.woodDark());

  // Village edge: fences and trees.
  kit.box(-22, 0, 0.3, 1.6, 80, M.wood());
  kit.box(22, 0, 0.3, 1.6, 80, M.wood());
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
  kit.box(0, hz, 16.6, 0.25, 10.6, M.roofDark(), { y: 3.4, solid: false });
  kit.redCross(0, hz, 3.68, "up", 3);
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
  kit.ceilingLight(-3, -26, 3.4, 0xffd9a8, 9, 9);
  kit.ceilingLight(5.5, -27, 2.4, 0xffd9a8, 5, 6);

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
