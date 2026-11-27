import * as THREE from "three";
import { environment, finishWorld, Kit, M, type Rect, type World, type WorldOptions } from "./kit";
import { fieldGun, lorry, perimeter, sandbagWall } from "./structures";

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
  perimeter(kit, -26, -26, 26, -26, "concrete");
  perimeter(kit, -26, -26, -26, 26, "concrete");
  perimeter(kit, 26, -26, 26, 26, "concrete");
  perimeter(kit, -26, 26, -2, 26, "concrete");
  perimeter(kit, 2, 26, 26, 26, "concrete");
  kit.blocker(0, 26.4, 6, 0.4, 3);

  // Guard hut with the officer's desk (door on the east side).
  kit.room(-10, 2, 6, 5, 2.8, M.plasterDark(), { e: [{ at: 2.5, width: 1.4 }] });
  kit.roofSlab(-10, 2, 6.4, 5.4, 2.8, 0.2);
  kit.patch(-10, 2, 5.6, 4.6, M.floorboards(), 0.02);
  if (kit.place("chair", -10.8, 2, { rotY: Math.PI / 2 })) {
    kit.place("desk_lamp", -11.8, 2.5, { y: 0.82, rotY: 0.8 });
    kit.place("shelf", -12.6, -0.1, { rotY: Math.PI / 2, collide: "auto" });
  }
  kit.table(-11.6, 2, 1.0, 1.6);
  kit.ceilingLight(-10, 2, 2.8, 0xffe2b8, 8, 7);

  // Service entrance to the archive (door on the south side).
  kit.room(8, -10, 5, 4, 2.8, M.concrete(), { s: [{ at: 2.5, width: 1.4 }] });
  kit.roofSlab(8, -10, 5.4, 4.4, 2.8, 0.2);
  kit.patch(8, -10, 4.6, 3.6, M.concrete(), 0.02);
  kit.box(8, -11, 1.4, 0.1, 1.4, M.metalDark(), { y: 0.02, solid: false }); // the hatch

  // Cover in the yard.
  kit.crate(-3, 9);
  kit.crate(-1.9, 9.2);
  kit.barrier(4, 4);
  kit.sandbags(-4, -6, 3, 1);
  lorry(kit, 14, 6.6, 0);
  kit.crate(10.5, -4);
  kit.lamp(-6, 12, true);
  kit.lamp(6, -4, true);
  kit.lamp(-16, -12, false);
  kit.rain(opts.lowSpec ? 400 : 1000, (camera) => camera.position.x < ARCHIVE_OFFSET / 2);
  dressBase(kit, 26, [
    { x0: -4, z0: -8, x1: 4, z1: 30 }, // the drive
    { x0: -14, z0: -1, x1: -6, z1: 5 }, // the hut's door
    { x0: 5, z0: -13, x1: 11, z1: -5 }, // the service entrance
  ]);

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
  if (kit.props) {
    kit.place("chair", ox - 8.5, -5, { rotY: -Math.PI / 2 });
    kit.place("desk_lamp", ox - 10, -5.3, { y: 0.82, rotY: 0.5 });
    kit.place("bookshelf", ox - 6, -7.55, { collide: "auto" });
    kit.place("drawer", ox - 4, -7.5, { collide: "auto" });
  }
  kit.box(ox - 11.4, -7.4, 1.2, 1.9, 0.6, M.metal()); // filing cabinet
  kit.box(ox - 11, -2.2, 1.8, 1.0, 0.06, M.paper(), { y: 1.2, solid: false, shadow: false }); // notice board the clerk reads
  // Storeroom (east), full of crates to hide among.
  kit.room(ox + 7, 0, 8, 8, H, M.bunker(), { w: [{ at: 4, width: 1.6 }] });
  kit.crate(ox + 5, 2.5, 2);
  kit.crate(ox + 9, 2.5);
  kit.crate(ox + 9, -2.5, 2);
  if (kit.props) {
    kit.place("shelf", ox + 10.5, 0.2, { rotY: -Math.PI / 2, collide: "auto" });
    kit.place("barrel", ox + 4.0, -3.3, { collide: "auto" });
    kit.place("barrel", ox + 4.9, -3.4, { rotY: 1, collide: "auto" });
  }
  // Records room (east, behind the keypad door).
  kit.room(ox + 9, -17, 12, 10, H, M.bunker(), { w: [{ at: 8, width: 1.4 }] });
  kit.table(ox + 6, -19.5, 1.6, 0.9);
  kit.table(ox + 9.5, -13.6, 1.6, 0.9);
  if (kit.props) {
    kit.place("chair", ox + 6, -18.6, { rotY: Math.PI });
    kit.place("chair", ox + 9.5, -12.7, { rotY: Math.PI + 0.2 });
    kit.place("desk_lamp", ox + 6.5, -19.7, { y: 0.82, rotY: 2.4 });
    kit.place("shelf", ox + 3.6, -21.5, { rotY: Math.PI / 2, collide: "auto" });
    kit.place("bookshelf", ox + 8, -21.55, { collide: "auto" });
  }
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
  perimeter(kit, -36, -42, -36, 42, "concrete");
  perimeter(kit, 36, -42, 36, 42, "concrete");
  perimeter(kit, -36, 42, 36, 42, "concrete");
  perimeter(kit, -36, -42, -3, -42, "concrete");
  perimeter(kit, 3, -42, 36, -42, "concrete");
  kit.blocker(0, -44, 8, 0.5, 3);
  // Gate posts.
  kit.box(-3.2, -42, 0.6, 4, 0.6, M.concrete());
  kit.box(3.2, -42, 0.6, 4, 0.6, M.concrete());

  // The archive hatch building where Aren comes up.
  kit.room(0, 24, 5, 4, 2.8, M.concrete(), { n: [{ at: 2.5, width: 1.4 }] });
  kit.roofSlab(0, 24, 5.4, 4.4, 2.8, 0.2);

  // Barracks and stores: cover for sneaking.
  kit.house(-12, -20, 10, 6, 3, M.olive(), true, { style: "barracks" });
  kit.house(12, -22, 10, 6, 3, M.olive(), false, { style: "barracks" });
  kit.house(-14, 16, 8, 6, 3, M.olive(), false, { style: "barracks" });
  kit.house(14, 16, 8, 6, 3, M.olive(), true, { style: "barracks" });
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
  kit.roofSlab(cx, 0, 12.4, 14.4, 3, 0.2);
  kit.patch(cx, 0, 11.6, 13.6, M.concrete(), 0.02);
  // Three cells along the west wall with bars.
  for (const z of [-4.5, 0, 4.5]) {
    kit.wall(cx - 6, z - 2.2, cx - 2, z - 2.2, 3, M.concrete(), [], 0.25);
    for (let i = 0; i < 7; i++) kit.box(cx - 2, z - 1.8 + i * 0.6, 0.08, 2.6, 0.08, M.metalDark(), { collideHeight: 3 });
  }
  kit.wall(cx - 6, 6.7, cx - 2, 6.7, 3, M.concrete(), [], 0.25);
  kit.blocker(cx - 2, 0, 0.3, 13, 3);
  kit.box(cx - 1.85, 2.25, 0.3, 0.5, 0.4, M.metal(), { y: 1.0, solid: false }); // lock panel on the bars
  // A bench in each cell for the prisoners to sit on, and a bucket.
  for (const z of [-4.5, 0, 4.5]) {
    if (!kit.place("bench", cx - 3.4, z, { rotY: Math.PI / 2, scale: [1, 0.6, 1] })) break;
    kit.place("drum", cx - 5.4, z + 1.4, { scale: 0.5 });
  }
  kit.ceilingLight(cx + 1, 0, 3, 0xffe0b0, 9, 9);

  // Artillery battery (east): three guns behind sandbags.
  const guns: THREE.Object3D[] = [];
  for (const z of [-12, 0, 12]) {
    const gx = 27;
    guns.push(fieldGun(kit, gx, z));
    sandbagWall(kit, gx - 2.2, z, 0.8, 6, 1.2);
    sandbagWall(kit, gx, z + 3.4, 4, 0.8, 1.2);
    sandbagWall(kit, gx, z - 3.4, 4, 0.8, 1.2);
    // Shells stacked by each gun.
    kit.place("Prop_Crate", gx + 2.1, z + 1.6, { rotY: 0.2, scale: 0.7 });
  }
  dressBase(kit, 36, [
    { x0: -4, z0: -46, x1: 4, z1: 42 }, // the main road
    { x0: -32, z0: -3, x1: 32, z1: 2 }, // the cross road
    { x0: -23, z0: -7, x1: -20, z1: 7 }, // the cells' door
    { x0: 22, z0: -16, x1: 33, z1: 16 }, // the battery
    { x0: -3, z0: 19, x1: 3, z1: 30 }, // the hatch
  ]);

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

/**
 * Camp clutter for a fenced base of half-size `r`: tents and stores along the
 * fence, weeds through the gravel, and woods outside. Keeps off `avoid`.
 */
function dressBase(kit: Kit, r: number, avoid: Rect[]): void {
  if (!kit.props) return;
  const near = (x: number, z: number, pad = 2.5) => avoid.some((a) => x > a.x0 - pad && x < a.x1 + pad && z > a.z0 - pad && z < a.z1 + pad);
  // Tents in a row inside the west and east fences, where there's room.
  for (let z = -r + 5; z < r - 4; z += 6.5) {
    for (const x of [-r + 3.2, r - 3.2]) {
      if (
        near(x, z, 3) ||
        kit.colliders.some((c) => x > c.minX - 2.5 && x < c.maxX + 2.5 && z > c.minZ - 3 && z < c.maxZ + 3 && c.height > 1.5)
      )
        continue;
      kit.place("tent", x, z, { rotY: x < 0 ? Math.PI / 2 : -Math.PI / 2, collide: "auto", solid: true });
    }
  }
  const stores: [string, number, number, number][] = [
    ["barrel", -r + 1.2, -r + 1.4, 0],
    ["barrel", -r + 2.1, -r + 1.2, 1],
    ["drum", -r + 1.3, -r + 2.4, 0],
    ["gas_can", -r + 2.6, -r + 2.2, 0.4],
    ["propane", r - 1.2, r - 1.3, 0],
    ["propane", r - 2.2, r - 1.2, 0],
    ["barrel", r - 1.2, -r + 1.3, 0],
    ["logs", r - 1.4, -r + 3.4, Math.PI / 2],
  ];
  for (const [name, x, z, rotY] of stores) if (!near(x, z, 0.5)) kit.place(name, x, z, { rotY, collide: "auto" });
  // A campfire with a ring of crates to sit on, away from the paths.
  const fire = [-r * 0.55, r * 0.3] as const;
  if (!near(fire[0], fire[1], 2)) {
    kit.place("campfire", fire[0], fire[1]);
    kit.place("Prop_Crate", fire[0] + 1.4, fire[1] + 0.3, { scale: 0.55, rotY: 0.4 });
    kit.place("Prop_Crate", fire[0] - 1.2, fire[1] + 0.8, { scale: 0.55, rotY: 1.1 });
    kit.place("logs", fire[0] + 0.2, fire[1] - 1.4, { rotY: 0.2, scale: 0.8 });
    const glow = new THREE.PointLight(0xff8a3a, kit.opts.lowSpec ? 6 : 10, 9, 1.6);
    glow.position.set(fire[0], 0.8, fire[1]);
    kit.root.add(glow);
    kit.every(() => {
      glow.intensity =
        (kit.opts.lowSpec ? 6 : 10) * (0.85 + Math.sin(performance.now() / 90) * 0.08 + Math.sin(performance.now() / 37) * 0.07);
    });
  }
  const inside = { x0: -r + 0.6, z0: -r + 0.6, x1: r - 0.6, z1: r - 0.6 };
  kit.scatter(["grass_short", "grass_short", "grass", "plant"], inside, 120, { avoid, seed: 41, scale: [0.6, 1.0] });
  kit.scatter(["rock_2", "rock_3"], inside, 8, { avoid, seed: 43, scale: [0.4, 0.7] });
  // Outside: cleared ground, then the woods.
  kit.scatter(["stump", "stump", "log_moss", "grass", "grass_short"], { x0: -r - 12, z0: -r - 12, x1: r + 12, z1: r + 12 }, 90, {
    avoid: [
      { x0: -r - 1, z0: -r - 1, x1: r + 1, z1: r + 1 },
      { x0: -4, z0: -r - 40, x1: 4, z1: -r },
    ],
    seed: 45,
  });
  kit.forest({ x0: -r - 13, z0: -r - 13, x1: r + 13, z1: r + 13 }, { x0: -r - 42, z0: -r - 45, x1: Math.min(r + 42, 70), z1: r + 42 }, 6, [
    "pine",
    "pine",
    "leafy",
  ]);
}
