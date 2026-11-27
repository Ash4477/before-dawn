import * as THREE from "three";
import { environment, finishWorld, Kit, M, type World, type WorldOptions } from "./kit";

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

  const wagon = (x: number, z: number, color: number) => {
    kit.box(x, z, 2.8, 2.7, 9, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }), { y: 0.35 });
    kit.box(x, z, 2.2, 0.35, 8, M.metalDark(), { solid: false });
  };
  wagon(-9, -4, 0x5a2b22);
  wagon(-9, -16, 0x46484a);
  wagon(0, -10, 0x2f3f34);
  wagon(0, -22, 0x5a2b22);
  wagon(9, -2, 0x46484a);
  wagon(9, -14, 0x2f3f34);

  // The "weapons cache": an open-top wagon full of grain sacks.
  kit.box(-9, 8, 2.8, 1.6, 7, M.olive(), { y: 0.35 });
  for (let i = 0; i < 6; i++) {
    kit.box(-9 + (i % 2 ? 0.55 : -0.55), 6 + Math.floor(i / 2) * 1.6, 0.9, 0.55, 1.2, M.linen(), { solid: false, y: 1.95 });
  }
  // Stencil on the side: the co-op's mark (a pale stripe).
  kit.box(-7.58, 8, 0.03, 0.4, 3, M.paper(), { y: 1.1, solid: false, shadow: false });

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
  kit.box(shed.x, shed.z, shed.w + 0.6, 0.25, shed.d + 0.6, M.roofDark(), { y: shed.h, solid: false });
  // A radio set on a crate inside: the boy's radio.
  kit.box(2.5, -32, 0.9, 0.8, 0.7, M.crate());
  kit.box(2.5, -32, 0.5, 0.3, 0.3, M.metalDark(), { y: 0.8, solid: false });

  // Perimeter fence with the gate at the south.
  const fenceH = 3;
  kit.box(0, -H.d, H.w * 2, fenceH, 0.3, M.metalDark());
  kit.box(-H.w, 0, 0.3, fenceH, H.d * 2, M.metalDark());
  kit.box(H.w, 0, 0.3, fenceH, H.d * 2, M.metalDark());
  kit.box(-12.5, H.d, H.w - 3, fenceH, 0.3, M.metalDark());
  kit.box(12.5, H.d, H.w - 3, fenceH, 0.3, M.metalDark());
  kit.box(0, H.d + 0.2, 6, fenceH, 0.2, M.metalDark());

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
