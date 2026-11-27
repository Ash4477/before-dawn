import * as THREE from "three";
import { environment, finishWorld, Kit, M, scaleUv, type World, type WorldOptions } from "./kit";

/**
 * Act 4: the Dunmar radio tower. The radio room at its base (Old Pell's
 * transmitter), reached from the road at the south.
 */
export function buildRadioRoom(scene: THREE.Scene, opts: WorldOptions): World {
  const kit = new Kit(scene, opts);
  const setSky = environment(scene, kit, "village-night");
  setSky(0.25);

  kit.ground(60, 60, M.grassWet());
  kit.patch(0, 14, 5, 16, M.roadWet());
  // The tower's base: a stone room, door south, stair door in the north-east corner.
  kit.room(0, 0, 12, 10, 3.2, M.stone(), { s: [{ at: 6, width: 1.6 }], n: [{ at: 10.5, width: 1.2 }] });
  kit.box(0, 0, 12.6, 0.3, 10.6, M.roofDark(), { y: 3.2, solid: false });
  // Lattice tower above (visual).
  for (const [dx, dz] of [
    [-3, -3],
    [3, -3],
    [-3, 3],
    [3, 3],
  ] as const) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 26, 5), M.metalDark());
    leg.position.set(dx * (1 - 0.5), 3.2 + 13, dz * 0.5);
    leg.rotation.z = -dx * 0.08;
    leg.rotation.x = dz * 0.08;
    kit.root.add(leg);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), M.redBulb());
  beacon.position.set(0, 29.5, 0);
  kit.root.add(beacon);

  // The transmitter desk on the north wall.
  kit.box(-1.5, -4.1, 4, 0.9, 1.1, M.woodDark());
  kit.box(-2.5, -4.4, 1.4, 1.1, 0.5, M.metalDark(), { y: 0.9, solid: false });
  kit.box(-0.6, -4.4, 1.0, 0.6, 0.4, M.metal(), { y: 0.9, solid: false });
  kit.box(-2.5, -4.16, 0.9, 0.3, 0.04, M.screen(), { y: 1.5, solid: false, shadow: false });
  kit.box(-4.6, 2.5, 1.2, 1.8, 0.6, M.metal()); // shelves
  kit.table(3, 1, 1.4, 0.9);
  kit.ceilingLight(0, 0, 3.2, 0xffd8a0, 10, 10);
  kit.lamp(3.5, 9, true);
  kit.tree(-9, 8, 1.1);
  kit.tree(10, 6, 1.0);
  kit.tree(-8, -9, 1.2);
  kit.blocker(0, 22, 30, 0.5, 3);
  kit.blocker(-15, 0, 0.5, 44, 3);
  kit.blocker(15, 0, 0.5, 44, 3);
  kit.blocker(0, -15, 30, 0.5, 3);
  kit.rain(opts.lowSpec ? 300 : 700);

  return finishWorld(kit, {
    start: { x: 0, z: 14, yaw: 0 },
    door: { x: 0, z: 5 },
    inside: { x: 0, z: 3, yaw: 0 },
    pell: { x: -1.5, z: -3.1 },
    lena: { x: 2.2, z: -1.5 },
    transmitter: { x: -1.5, z: -3.3 },
    stairs: { x: 4.5, z: -4.6 },
  });
}

/** The tower roof at dawn, high over Dunmar. */
export function buildRoof(scene: THREE.Scene, opts: WorldOptions): World {
  const kit = new Kit(scene, opts);
  const setSky = environment(scene, kit, "rooftop-dawn");
  setSky(0.5);
  // The roof deck.
  kit.box(0, 0, 16, 0.4, 16, M.concrete(), { y: -0.4, solid: false });
  const deck = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(16, 16), 6, 6), M.concrete());
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = 0.001;
  deck.receiveShadow = opts.shadows;
  kit.root.add(deck);
  kit.solids.push(deck);
  // Parapet.
  kit.box(0, -8, 16, 1.1, 0.3, M.stone());
  kit.box(0, 8, 16, 1.1, 0.3, M.stone());
  kit.box(-8, 0, 0.3, 1.1, 16, M.stone());
  kit.box(8, 0, 0.3, 1.1, 16, M.stone());
  // Stair hut with its door facing east.
  kit.room(-5, -5, 4, 4, 2.6, M.stone(), { e: [{ at: 2, width: 1.2 }] });
  kit.box(-5, -5, 4.4, 0.2, 4.4, M.roofDark(), { y: 2.6, solid: false });
  // Antenna mast.
  kit.box(3, -3, 0.5, 9, 0.5, M.metalDark());
  kit.box(3, -3, 1.4, 0.2, 0.2, M.metal(), { y: 6, solid: false });
  kit.box(3, -3, 0.2, 0.2, 1.4, M.metal(), { y: 7, solid: false });

  // Dunmar far below: a ring of rooftops and fields in the dawn haze.
  const below = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(400, 400), 60, 60), M.grass());
  below.rotation.x = -Math.PI / 2;
  below.position.y = -28;
  kit.root.add(below);
  const rnd = mulberry(7);
  for (let i = 0; i < 60; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 18 + rnd() * 60;
    const w = 4 + rnd() * 5;
    const d = 4 + rnd() * 5;
    kit.box(Math.cos(a) * r, Math.sin(a) * r, w, 3, d, M.plaster(), { y: -28, solid: false, shadow: false });
    kit.roof(Math.cos(a) * r, Math.sin(a) * r, w + 0.5, d + 0.5, -25, M.roof());
  }
  // The sun just under the horizon.
  const sun = new THREE.Mesh(new THREE.SphereGeometry(12, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb070, fog: false }));
  sun.position.set(120, -8, -160);
  kit.root.add(sun);

  return finishWorld(
    kit,
    {
      start: { x: 2, z: 4, yaw: Math.PI * 0.85 },
      stairDoor: { x: -2.6, z: -5 },
      dace: { x: -1.5, z: -3.2 },
      soldierA: { x: -2.8, z: -1.5 },
      soldierB: { x: -0.2, z: -5.2 },
      theo: { x: 1.5, z: -1.5 },
      edge: { x: 5.5, z: 5.5 },
    },
    { setDawn: (t) => setSky(0.5 + t * 0.5) },
  );
}

/** Small deterministic random generator so the town looks the same each time. */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
