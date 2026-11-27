import * as THREE from "three";
import { environment, finishWorld, Kit, M, type World, type WorldOptions } from "./kit";

/** Interior areas are built off to the side of the map and reached by teleport. */
export const ARCHIVE_OFFSET = 100;

/**
 * Act 3: Forward Base Kestrel and the Command Archive beneath it.
 * Outside (around the origin): the fenced service yard, a guard hut with an
 * officer's desk, and the archive's service entrance. Inside (x + 100): the
 * bunker's corridor, the office, a storeroom and the records room.
 */
export function buildArchive(scene: THREE.Scene, opts: WorldOptions): World {
  const kit = new Kit(scene, opts);
  environment(scene, kit, "base-night");

  // ---------- Outside ----------
  kit.ground(70, 70, M.gravelWet());
  kit.patch(0, 6, 8, 30, M.asphaltWet());
  kit.box(0, -26, 52, 3, 0.3, M.metalDark());
  kit.box(-26, 0, 0.3, 3, 52, M.metalDark());
  kit.box(26, 0, 0.3, 3, 52, M.metalDark());
  kit.box(-14, 26, 24, 3, 0.3, M.metalDark());
  kit.box(14, 26, 24, 3, 0.3, M.metalDark());
  kit.blocker(0, 26.4, 6, 0.4, 3);

  // Guard hut with the officer's desk (door on the east side).
  kit.room(-10, 2, 6, 5, 2.8, M.plasterDark(), { e: [{ at: 2.5, width: 1.4 }] });
  kit.box(-10, 2, 6.4, 0.2, 5.4, M.roofDark(), { y: 2.8, solid: false });
  kit.table(-11.6, 2, 1.0, 1.6);
  kit.ceilingLight(-10, 2, 2.8, 0xffe2b8, 8, 7);

  // Service entrance to the archive (door on the south side).
  kit.room(8, -10, 5, 4, 2.8, M.concrete(), { s: [{ at: 2.5, width: 1.4 }] });
  kit.box(8, -10, 5.4, 0.2, 4.4, M.roofDark(), { y: 2.8, solid: false });
  kit.box(8, -11, 1.4, 0.1, 1.4, M.metalDark(), { y: 0.02, solid: false }); // the hatch

  // Cover in the yard.
  kit.crate(-3, 9);
  kit.crate(-1.9, 9.2);
  kit.barrier(4, 4);
  kit.sandbags(-4, -6, 3, 1);
  kit.box(14, 6, 6, 2.6, 3, M.olive()); // a parked truck
  kit.box(14, 8.1, 2.6, 1.8, 1.2, M.olive());
  kit.crate(10.5, -4);
  kit.lamp(-6, 12, true);
  kit.lamp(6, -4, true);
  kit.lamp(-16, -12, false);
  kit.rain(opts.lowSpec ? 400 : 1000, (camera) => camera.position.x < ARCHIVE_OFFSET / 2);

  // ---------- Inside: the Command Archive ----------
  const ox = ARCHIVE_OFFSET;
  const H = 3;
  kit.box(ox, -6, 40, 0.1, 50, M.bunkerFloor(), { solid: false, shadow: false });
  // Entrance room and corridor running north.
  kit.room(ox, 14, 8, 6, H, M.bunker(), { n: [{ at: 4, width: 6 }] });
  kit.wall(ox - 3, 11, ox - 3, -24, H, M.bunker(), [
    { at: 16, width: 1.6 }, // office door at z = -5
  ]);
  kit.wall(ox + 3, 11, ox + 3, -24, H, M.bunker(), [
    { at: 11, width: 1.6 }, // storeroom door at z = 0
    { at: 25, width: 1.4 }, // records door at z = -14
  ]);
  kit.wall(ox - 3, -24, ox + 3, -24, H, M.bunker());
  // Office (west).
  kit.room(ox - 7.5, -5, 9, 6, H, M.bunker(), { e: [{ at: 3, width: 1.6 }] });
  kit.table(ox - 9.5, -5, 1.6, 0.9);
  kit.box(ox - 11.4, -7.4, 1.2, 1.9, 0.6, M.metal()); // filing cabinet
  kit.box(ox - 11, -2.2, 1.8, 1.0, 0.06, M.paper(), { y: 1.2, solid: false, shadow: false }); // notice board the clerk reads
  // Storeroom (east), full of crates to hide among.
  kit.room(ox + 7, 0, 8, 8, H, M.bunker(), { w: [{ at: 4, width: 1.6 }] });
  kit.crate(ox + 5, 2.5, 2);
  kit.crate(ox + 9, 2.5);
  kit.crate(ox + 9, -2.5, 2);
  // Records room (east, behind the keypad door).
  kit.room(ox + 9, -17, 12, 10, H, M.bunker(), { w: [{ at: 8, width: 1.4 }] });
  kit.table(ox + 6, -19.5, 1.6, 0.9);
  kit.table(ox + 9.5, -13.6, 1.6, 0.9);
  kit.box(ox + 14.4, -15, 0.6, 1.9, 1.2, M.metal()); // cabinet (the brother's file)
  kit.box(ox + 14.4, -18.5, 0.6, 1.9, 1.2, M.metal());
  // The Vigil terminal: a desk with a green screen.
  kit.box(ox + 11.5, -21.4, 1.8, 0.8, 0.8, M.metalDark());
  kit.box(ox + 11.5, -21.6, 1.0, 0.7, 0.08, M.screen(), { y: 0.95, solid: false, shadow: false });
  // Alcoves in the corridor: shelving to duck behind.
  kit.box(ox - 2.3, 4, 1.2, 1.6, 2.2, M.metal());
  kit.box(ox + 2.3, -8, 1.2, 1.6, 2.2, M.metal());
  kit.box(ox - 2.3, -18, 1.2, 1.6, 2.2, M.metal());
  // Lighting.
  for (const z of [12, 3, -6, -15]) kit.ceilingLight(ox, z, H, 0xcfe4ff, 9, 9);
  kit.ceilingLight(ox - 7.5, -5, H, 0xffe0b0, 8, 8);
  kit.ceilingLight(ox + 9, -17, H, 0xcfe4ff, 10, 10);
  kit.ceilingLight(ox + 7, 0, H, 0xcfe4ff, 5, 7);
  for (const z of [8, -4, -16]) kit.alarmLight(ox, z, H);
  kit.alarmLight(ox + 9, -17, H);
  // A ceiling over the bunker so the camera never sees the sky inside.
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(40, 50), M.bunker());
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(ox, H + 0.01, -6);
  kit.root.add(ceiling);

  return finishWorld(kit, {
    start: { x: 0, z: 22, yaw: 0 },
    lena: { x: 9, z: 19 },
    desk: { x: -11.6, z: 2 },
    hutDoor: { x: -7, z: 2 },
    serviceDoor: { x: 8, z: -7.6 },
    hatch: { x: 8, z: -11 },
    insideStart: { x: ox, z: 14, yaw: 0 },
    officeDoor: { x: ox - 3, z: -5 },
    officeDesk: { x: ox - 9.5, z: -5 },
    clerk: { x: ox - 11, z: -2.9 },
    keypad: { x: ox + 3, z: -14 },
    recordsIn: { x: ox + 5, z: -14, yaw: -Math.PI / 2 },
    recordsOut: { x: ox + 5.5, z: -14.5, yaw: Math.PI / 2 },
    fileVote: { x: ox + 6, z: -19.5 },
    fileMines: { x: ox + 9.5, z: -13.6 },
    fileMirror: { x: ox + 14, z: -18.5 },
    terminal: { x: ox + 11.5, z: -21 },
    brotherFile: { x: ox + 14, z: -15 },
    exit: { x: ox, z: 15.5 },
    outsideHatch: { x: 8, z: -8, yaw: Math.PI },
  });
}

/**
 * Act 4: Forward Base Kestrel at night, turning to dawn. Cells to the west,
 * the artillery battery to the east, the north gate to the tower road.
 */
export function buildKestrel(scene: THREE.Scene, opts: WorldOptions): World {
  const kit = new Kit(scene, opts);
  const setSky = environment(scene, kit, "base-night");

  kit.ground(100, 100, M.gravel());
  kit.patch(0, 0, 8, 80, M.asphalt());
  kit.patch(0, -2, 60, 8, M.asphalt(), 0.012);
  // Perimeter.
  kit.box(-36, 0, 0.3, 3, 84, M.metalDark());
  kit.box(36, 0, 0.3, 3, 84, M.metalDark());
  kit.box(0, 42, 72, 3, 0.3, M.metalDark());
  kit.box(-19.5, -42, 33, 3, 0.3, M.metalDark());
  kit.box(19.5, -42, 33, 3, 0.3, M.metalDark());
  kit.blocker(0, -44, 8, 0.5, 3);
  // Gate posts.
  kit.box(-3.2, -42, 0.6, 4, 0.6, M.concrete());
  kit.box(3.2, -42, 0.6, 4, 0.6, M.concrete());

  // The archive hatch building where Aren comes up.
  kit.room(0, 24, 5, 4, 2.8, M.concrete(), { n: [{ at: 2.5, width: 1.4 }] });
  kit.box(0, 24, 5.4, 0.2, 4.4, M.roofDark(), { y: 2.8, solid: false });

  // Barracks and stores: cover for sneaking.
  kit.house(-12, -20, 10, 6, 3, M.olive(), true);
  kit.house(12, -22, 10, 6, 3, M.olive(), false);
  kit.house(-14, 16, 8, 6, 3, M.olive(), false);
  kit.house(14, 16, 8, 6, 3, M.olive(), true);
  kit.crate(-6, 6);
  kit.crate(-6, 7.1, 2);
  kit.crate(7, -8);
  kit.barrier(-5, -10);
  kit.barrier(5, 10);
  kit.barrier(17, 4, true);
  kit.barrier(-17, -4, true);
  kit.sandbags(-9, -32, 4, 1);
  kit.sandbags(9, -32, 4, 1);

  // Cell block (west), door on its east wall at z = 0.
  const cx = -28;
  kit.room(cx, 0, 12, 14, 3, M.concrete(), { e: [{ at: 7, width: 1.6 }] });
  kit.box(cx, 0, 12.4, 0.2, 14.4, M.roofDark(), { y: 3, solid: false });
  // Three cells along the west wall with bars.
  for (const z of [-4.5, 0, 4.5]) {
    kit.wall(cx - 6, z - 2.2, cx - 2, z - 2.2, 3, M.concrete(), [], 0.25);
    for (let i = 0; i < 7; i++) kit.box(cx - 2, z - 1.8 + i * 0.6, 0.08, 2.6, 0.08, M.metalDark(), { collideHeight: 3 });
  }
  kit.wall(cx - 6, 6.7, cx - 2, 6.7, 3, M.concrete(), [], 0.25);
  kit.blocker(cx - 2, 0, 0.3, 13, 3);
  kit.box(cx - 1.85, 2.25, 0.3, 0.5, 0.4, M.metal(), { y: 1.0, solid: false }); // lock panel on the bars
  kit.ceilingLight(cx + 1, 0, 3, 0xffe0b0, 9, 9);

  // Artillery battery (east): three guns behind sandbags.
  const guns: THREE.Object3D[] = [];
  for (const z of [-12, 0, 12]) {
    const gx = 27;
    kit.box(gx, z, 2.4, 1.0, 3, M.olive());
    kit.box(gx - 2.2, z, 0.8, 1.2, 6, M.sandbag());
    kit.box(gx, z + 3.4, 4, 1.2, 0.8, M.sandbag());
    kit.box(gx, z - 3.4, 4, 1.2, 0.8, M.sandbag());
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 5, 8), M.metalDark());
    barrel.rotation.x = Math.PI / 2 - 0.5;
    barrel.position.set(gx, 2.1, z - 1.8);
    barrel.castShadow = opts.shadows;
    kit.root.add(barrel);
    guns.push(barrel);
  }
  // Floodlights.
  kit.lamp(-20, 8, true, 0xdfefff, 7);
  kit.lamp(20, -6, true, 0xdfefff, 7);
  kit.lamp(0, -34, true, 0xffc890, 6);
  kit.lamp(6, 18, false);
  for (const [x, z] of [
    [-10, 0],
    [10, 0],
    [0, -30],
  ] as const)
    kit.alarmLight(x, z, 4);

  return finishWorld(
    kit,
    {
      start: { x: 0, z: 17.5, yaw: 0 },
      cellsDoor: { x: -22, z: 0 },
      cellLock: { x: -29.2, z: 2.25 },
      prisonerA: { x: -31, z: -4.5 },
      prisonerB: { x: -31, z: 0 },
      prisonerC: { x: -31, z: 4.5 },
      gunA: { x: 24.8, z: -12 },
      gunB: { x: 24.8, z: 0 },
      gunC: { x: 24.8, z: 12 },
      gate: { x: 0, z: -39 },
      gateOut: { x: 0, z: -46 },
      orderly: { x: -18, z: 6 },
    },
    {
      setDawn: (t) => {
        setSky(t);
        // The guns point lower as the strike time approaches.
        for (const g of guns) g.rotation.x = Math.PI / 2 - 0.5 - t * 0.2;
      },
    },
  );
}
