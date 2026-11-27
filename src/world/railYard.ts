import * as THREE from "three";
import { boxFromCenter } from "../engine/collision";
import { environment, finishWorld, Kit, M, type World, type WorldOptions } from "./kit";
import { boxcar, perimeter } from "./structures";

/**
 * Act 1: the Rail Yard. A fenced yard at night with freight wagons, crates
 * and barriers for cover. The player starts at the south gate (+Z) and works
 * north to the shed (-Z).
 *
 * In "memory" mode (Act 3's rewind) the same yard is shown without the
 * visor: pale light, no rain, the truth in plain view.
 */
export function buildRailYard(scene: THREE.Scene, opts: WorldOptions, mode: "night" | "memory" = "night"): World {
  const kit = new Kit(scene, opts);
  environment(scene, kit, mode === "memory" ? "memory" : "night-rain");
  const H = { w: 22, d: 34 };

  kit.ground(H.w * 2 + 40, H.d * 2 + 40, mode === "memory" ? M.dirt() : M.dirtWet());

  // Three tracks with gravel beds, rails and sleepers.
  const trackLength = H.d * 2 - 6;
  for (const tx of [-9, 0, 9]) {
    kit.box(tx, 0, 3.2, 0.08, trackLength, mode === "memory" ? M.gravel() : M.gravelWet(), { solid: false, shadow: false });
    kit.box(tx - 0.72, 0, 0.1, 0.22, trackLength, M.metal(), { solid: false, y: 0.08, shadow: false });
    kit.box(tx + 0.72, 0, 0.1, 0.22, trackLength, M.metal(), { solid: false, y: 0.08, shadow: false });
    const count = Math.floor(trackLength / 0.9);
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.1, 0.28), M.woodDark(), count);
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      m.makeTranslation(tx, 0.1, -trackLength / 2 + i * 0.9 + 0.45);
      sleepers.setMatrixAt(i, m);
    }
    sleepers.receiveShadow = opts.shadows;
    kit.root.add(sleepers);
  }

  const wagon = (x: number, z: number, color: number) => boxcar(kit, x, z, color);
  wagon(-9, -4, 0x5a2b22);
  wagon(-9, -16, 0x46484a);
  wagon(0, -10, 0x2f3f34);
  wagon(0, -22, 0x5a2b22);
  wagon(9, -2, 0x46484a);
  wagon(9, -14, 0x2f3f34);

  // The "weapons cache": an open-top wagon full of grain sacks.
  boxcar(kit, -9, 8, 0x4f5a3c, { open: true });
  for (let i = 0; i < 6; i++) {
    const sx = -9 + (i % 2 ? 0.6 : -0.6);
    const sz = 6 + Math.floor(i / 2) * 1.6;
    if (!kit.place("sacks", sx, sz, { y: 2.45, rotY: i * 1.3, scale: 1.1 }))
      kit.box(sx, sz, 0.9, 0.55, 1.2, M.linen(), { solid: false, y: 1.95 });
  }
  // Stencil on the side: the co-op's mark (a pale stripe).
  kit.box(-7.52, 8, 0.03, 0.4, 3, M.paper(), { y: 1.5, solid: false, shadow: false });

  // Cover between the gate and the wagons.
  kit.crate(-4.5, 18);
  kit.crate(-3.4, 18.2);
  kit.crate(4, 16, 2);
  kit.barrier(0, 21);
  kit.barrier(-14, 14, true);
  kit.barrier(14, 18, true);
  kit.crate(5, 8);
  kit.crate(-4, 6, 2);
  kit.barrier(4.5, 2);
  kit.barrier(-4.5, -2, true);
  kit.crate(15, 6);
  kit.crate(-15, 0, 2);
  kit.crate(4.5, -16);
  kit.crate(-4.5, -12);
  kit.barrier(-14.5, -10);
  kit.barrier(14.5, -22, true);

  // The shed at the north end, door facing south.
  const shed = { x: 0, z: -31.5, w: 10, d: 4, h: 3.6 };
  kit.wall(shed.x - shed.w / 2, shed.z - shed.d / 2, shed.x + shed.w / 2, shed.z - shed.d / 2, shed.h, M.plasterDark());
  kit.wall(shed.x - shed.w / 2, shed.z - shed.d / 2, shed.x - shed.w / 2, shed.z + shed.d / 2, shed.h, M.plasterDark());
  kit.wall(shed.x + shed.w / 2, shed.z - shed.d / 2, shed.x + shed.w / 2, shed.z + shed.d / 2, shed.h, M.plasterDark());
  kit.wall(shed.x - shed.w / 2, shed.z + shed.d / 2, shed.x + shed.w / 2, shed.z + shed.d / 2, shed.h, M.plasterDark(), [
    { at: 5, width: 2.4 },
  ]);
  kit.roofSlab(shed.x, shed.z, shed.w + 0.6, shed.d + 0.6, shed.h, 0.25);
  kit.patch(shed.x, shed.z, shed.w - 0.4, shed.d - 0.4, M.floorboards(), 0.02);
  // A radio set on a crate inside: the boy's radio.
  kit.box(2.5, -32, 0.9, 0.8, 0.7, M.crate());
  kit.box(2.5, -32, 0.5, 0.3, 0.3, M.metalDark(), { y: 0.8, solid: false });

  // Perimeter fence with the gate at the south.
  perimeter(kit, -H.w, -H.d, H.w, -H.d, "brick");
  perimeter(kit, -H.w, -H.d, -H.w, H.d, "brick");
  perimeter(kit, H.w, -H.d, H.w, H.d, "brick");
  perimeter(kit, -H.w, H.d, -3, H.d, "brick");
  perimeter(kit, 3, H.d, H.w, H.d, "brick");
  // The gate: iron railings (closed behind the squad).
  if (kit.props) {
    for (const gx of [-2, 0, 2]) kit.place("Prop_MetalFence_Simple", gx, H.d + 0.2, { scale: [1.04, 1, 1] });
    kit.colliders.push(boxFromCenter(0, H.d + 0.2, 6, 0.3, 3));
    kit.proxy(0, H.d + 0.2, 6, 3, 0.3);
  } else kit.box(0, H.d + 0.2, 6, 3, 0.2, M.metalDark());

  dressYard(kit, mode, H);

  kit.lamp(-4.5, 22, true);
  kit.lamp(5, -6, true);
  kit.lamp(-4.5, -26, true);
  kit.lamp(15, 20, false);
  kit.lamp(-15, -20, false);

  if (mode === "night") kit.rain(opts.lowSpec ? 500 : 1400);

  return finishWorld(kit, {
    start: { x: 0, z: 30, yaw: 0 },
    // Act 1, first fight: three "insurgents" behind cover north of the player.
    e1a: { x: 5, z: 6.8 },
    e1b: { x: -4, z: 4.8 },
    e1c: { x: 15, z: 4.9 },
    // Second fight, among the wagons.
    e2a: { x: -4.5, z: -13.3 },
    e2b: { x: 4.5, z: -17.3 },
    e2c: { x: -14.5, z: -11.2 },
    grain: { x: -7.2, z: 8, yaw: Math.PI / 2 },
    wagons: { x: 0, z: 1, yaw: 0 },
    shedApproach: { x: 5, z: -24, yaw: 0 },
    shedDoor: { x: 0, z: -29 },
    runnerEnd: { x: -9, z: -27.5 },
    radio: { x: 2.5, z: -30.8 },
  });
}

/** Stacked sleepers, barrels and weeds inside; rubble, woods and wrecked houses outside. */
function dressYard(kit: Kit, mode: "night" | "memory", H: { w: number; d: number }): void {
  if (!kit.props) return;
  const prop = (name: string, x: number, z: number, rotY = 0, collide = true) =>
    kit.place(name, x, z, { rotY, collide: collide ? "auto" : false });
  // Sleepers and barrels along the walls, out of the fighting lanes.
  for (const [x, z, r] of [
    [-19.8, 24, 0.1],
    [-19.6, 26.2, 0],
    [19.8, -27, 0.05],
    [19.7, -24.6, -0.1],
  ] as const)
    prop("logs", x, z, Math.PI / 2 + r);
  prop("barrel", 20.4, 12.2);
  prop("barrel", 20.6, 11.1, 1);
  prop("barrel", -20.5, -4.1, 2);
  prop("gas_can", 3.6, -30.4, 0.3);
  prop("barrel", -3.9, -29.6);
  prop("sacks", -20.3, 30.2, 0.5);
  prop("propane", 20.3, 30.6);
  // Weeds pushing up along the walls and between the tracks.
  const inside = { x0: -H.w + 0.6, z0: -H.d + 0.6, x1: H.w - 0.6, z1: H.d - 0.6 };
  const lanes = [-9, 0, 9].map((tx) => ({ x0: tx - 1.7, z0: -H.d, x1: tx + 1.7, z1: H.d }));
  kit.scatter(["grass", "grass_short", "grass_short", "plant"], inside, 150, { avoid: lanes, seed: 31, scale: [0.6, 1.1] });
  kit.scatter(["rock_2", "rock_3"], inside, 10, { avoid: lanes, seed: 33, scale: [0.4, 0.7] });

  // Outside the walls: the edge of town to the east and west, woods to the north, fields to the south.
  const night = mode === "night";
  for (const [x, z, w, d] of [
    [-32, 18, 6, 10],
    [-31, 2, 8, 8],
    [-33, -16, 6, 8],
    [32, 22, 8, 8],
    [33, 6, 6, 10],
    [31, -12, 8, 10],
    [-30, 46, 8, 6],
    [26, 46, 10, 6],
  ] as const)
    kit.house(x, z, w, d, 3, M.plaster(), night && (x + z) % 3 === 0);
  kit.forest({ x0: -40, z0: -40, x1: 40, z1: 54 }, { x0: -70, z0: -72, x1: 70, z1: 82 }, 6, ["pine", "leafy", "dead"]);
  kit.scatter(["grass", "grass_short", "wheat"], { x0: -26, z0: 36, x1: 26, z1: 54 }, 140, {
    seed: 35,
    avoid: [{ x0: -4, z0: 34, x1: 4, z1: 60 }],
  });
  kit.scatter(["tree_1", "tree_3", "dead_1", "dead_2", "pine_1"], { x0: -27, z0: -40, x1: 27, z1: -36 }, 10, { seed: 37 });
}
