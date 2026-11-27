import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { boxFromCenter } from "../engine/collision";
import { surface } from "../render/textures";
import { M, type Kit } from "./kit";

/**
 * Larger set pieces built from simple shapes: freight wagons, a lorry,
 * field guns, sandbag walls, perimeter walls and lattice masts. Each piece
 * merges its parts into one mesh per material to keep draw calls low.
 */

/** Collects transformed shapes per material, then adds one merged mesh for each. */
class Builder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  constructor(private readonly origin: THREE.Matrix4 = new THREE.Matrix4()) {}

  add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    this.q.setFromEuler(this.e.set(rx, ry, rz));
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1)).premultiply(this.origin);
    const g = geo.clone().applyMatrix4(this.m);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0): void {
    this.add(uvBox(w, h, d), mat, x, y + h / 2, z, 0, ry, 0);
  }

  /** A thin beam between two points. */
  beam(a: THREE.Vector3, b: THREE.Vector3, t: number, mat: THREE.Material): void {
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(t, len, t);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a).normalize();
    this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.m.compose(mid, this.q, new THREE.Vector3(1, 1, 1)).premultiply(this.origin);
    g.applyMatrix4(this.m);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }

  build(parent: THREE.Object3D, shadows: boolean): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [mat, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      parent.add(mesh);
      out.push(mesh);
    }
    for (const list of this.parts.values()) for (const g of list) g.dispose();
    this.parts.clear();
    return out;
  }
}

/** A box with world-scale UVs (one texture tile per 2 m) on every face. */
function uvBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // Faces: +x, -x, +y, -y, +z, -z (4 vertices each).
  const size = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * size[f]![0]!) / 2, (uv.getY(k) * size[f]![1]!) / 2);
    }
  }
  return g;
}

const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14).rotateZ(Math.PI / 2);
const bigWheel = new THREE.CylinderGeometry(0.6, 0.6, 0.12, 16).rotateZ(Math.PI / 2);
const tyre = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 14).rotateZ(Math.PI / 2);
const steel = () => surface("metal", 0x2c2e30, { metalness: 0.5 });
const rust = () => surface("metal", 0x4a3426, { metalness: 0.3 });

/** A freight wagon on two bogies, 9 m long along z. Solid, like the box it replaces. */
export function boxcar(kit: Kit, x: number, z: number, color: number, o: { open?: boolean } = {}): void {
  const b = new Builder(new THREE.Matrix4().makeTranslation(x, 0, z));
  const len = o.open ? 7 : 9;
  const bodyH = o.open ? 1.6 : 2.4;
  const planks = surface("wood", color);
  // Running gear: two bogies with four wheels each, a frame and buffers.
  for (const bz of [-len / 2 + 1.6, len / 2 - 1.6]) {
    b.box(2.0, 0.3, 2.2, steel(), 0, 0.42, bz);
    for (const wz of [-0.7, 0.7]) for (const wx of [-0.75, 0.75]) b.add(wheel, steel(), wx, 0.42, bz + wz);
  }
  b.box(2.5, 0.28, len, steel(), 0, 0.72, 0);
  for (const end of [-1, 1])
    for (const bx of [-0.8, 0.8])
      b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.4, 8).rotateX(Math.PI / 2), steel(), bx, 0.85, end * (len / 2 + 0.2));
  // Body: planked sides with steel ribs.
  b.box(2.8, bodyH, len - 0.2, planks, 0, 1.0, 0);
  const ribs = Math.round(len / 1.1);
  for (let i = 0; i <= ribs; i++) {
    const rz = -len / 2 + 0.1 + (i * (len - 0.2)) / ribs;
    b.box(2.9, bodyH, 0.1, rust(), 0, 1.0, rz);
  }
  b.box(2.92, 0.12, len - 0.1, rust(), 0, 1.0 + bodyH - 0.12, 0);
  if (!o.open) {
    // Roof and sliding doors.
    b.box(3.0, 0.14, len + 0.1, M.metalDark(), 0, 1.0 + bodyH, 0);
    b.box(1.8, 0.12, len + 0.1, M.metalDark(), 0, 1.0 + bodyH + 0.12, 0);
    for (const side of [-1, 1]) {
      b.box(0.08, 2.1, 2.0, surface("wood", new THREE.Color(color).multiplyScalar(0.7).getHex()), side * 1.43, 1.1, 0.4);
      b.box(0.1, 0.08, 4.4, steel(), side * 1.45, 3.25, 0.4);
    }
  }
  b.build(kit.root, kit.opts.shadows);
  const h = 1.0 + bodyH + (o.open ? 0 : 0.3);
  kit.colliders.push(boxFromCenter(x, z, 2.8, len, h));
  kit.proxy(x, z, 2.8, h, len);
}

/** A canvas-backed army lorry, `len` long along x, cab at +x (turned by `rotY`). */
export function lorry(kit: Kit, x: number, z: number, rotY = 0, color = 0x4d553e): void {
  const b = new Builder(new THREE.Matrix4().makeRotationY(rotY).premultiply(new THREE.Matrix4().makeTranslation(x, 0, z)));
  const paint = surface("metal", color, { metalness: 0.25 });
  const canvas = surface("fabric", 0x5d5b45);
  b.box(6.0, 0.3, 1.6, steel(), 0, 0.6, 0);
  for (const wx of [-2.0, -1.0, 2.0]) for (const wz of [-1.0, 1.0]) b.add(tyre.clone().rotateY(Math.PI / 2), M.metalDark(), wx, 0.48, wz);
  // Cab and bonnet.
  b.box(1.5, 1.4, 2.2, paint, 1.9, 0.9, 0);
  b.box(1.2, 0.9, 1.8, paint, 3.0, 0.9, 0);
  b.box(0.05, 0.55, 1.7, M.windowDark(), 2.66, 1.65, 0);
  for (const s of [-1, 1]) b.box(1.0, 0.1, 0.5, paint, 2.95, 1.0, s * 1.05);
  // Bed with a canvas tilt.
  b.box(3.6, 0.6, 2.3, paint, -1.0, 0.9, 0);
  b.box(3.5, 1.5, 2.25, canvas, -1.0, 1.5, 0);
  b.add(new THREE.CylinderGeometry(1.13, 1.13, 3.5, 14, 1, false, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2), canvas, -1.0, 3.0, 0);
  b.build(kit.root, kit.opts.shadows);
  const along = Math.abs(Math.cos(rotY)) > 0.7;
  kit.colliders.push(boxFromCenter(x, z, along ? 6.4 : 2.5, along ? 2.5 : 6.4, 3));
  kit.proxy(x, z, along ? 6.4 : 2.5, 3, along ? 2.5 : 6.4);
}

/**
 * A field gun facing north (-z). Returns the barrel's pivot: its rotation.x
 * sets the elevation, as the old box guns did.
 */
export function fieldGun(kit: Kit, x: number, z: number): THREE.Object3D {
  const olive = M.olive();
  const b = new Builder(new THREE.Matrix4().makeTranslation(x, 0, z));
  for (const s of [-1, 1]) {
    b.add(bigWheel, M.metalDark(), s * 0.95, 0.6, 0.2);
    // Trail legs splayed back.
    b.add(new THREE.BoxGeometry(0.16, 0.16, 2.6), olive, s * 0.45, 0.35, 1.5, 0.12, s * 0.22, 0);
  }
  b.add(new THREE.CylinderGeometry(0.07, 0.07, 2.0, 8).rotateZ(Math.PI / 2), steel(), 0, 0.6, 0.2);
  b.box(1.6, 0.35, 0.9, olive, 0, 0.75, 0.1);
  // Shield.
  b.add(new THREE.BoxGeometry(2.0, 1.2, 0.06), olive, 0, 1.55, -0.35, -0.12, 0, 0);
  b.build(kit.root, kit.opts.shadows);

  const mount = new THREE.Group();
  mount.position.set(x, 1.2, z + 0.1);
  mount.rotation.y = Math.PI; // the pivot's +z points north
  const pivot = new THREE.Group();
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 3.4, 10).translate(0, 1.2, 0), M.metalDark());
  const breech = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.9, 0.42).translate(0, -0.2, 0), olive);
  barrel.castShadow = breech.castShadow = kit.opts.shadows;
  pivot.add(barrel, breech);
  pivot.rotation.x = Math.PI / 2 - 0.5;
  mount.add(pivot);
  kit.root.add(mount);
  kit.colliders.push(boxFromCenter(x, z + 0.6, 2.4, 3.0, 1.6));
  kit.proxy(x, z + 0.6, 2.4, 1.6, 3.0);
  return pivot;
}

/** A wall of stacked sandbags (replaces the burlap box). Solid. */
export function sandbagWall(kit: Kit, x: number, z: number, w: number, d: number, h = 1.1): void {
  const along = w >= d;
  const len = along ? w : d;
  const thick = along ? d : w;
  const rows = Math.max(1, Math.round(h / 0.22));
  const perRow = Math.max(1, Math.round(len / 0.62));
  const cols = Math.max(1, Math.round(thick / 0.42));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(1, 1, 1);
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? 0.31 : 0;
    for (let i = 0; i < perRow; i++) {
      for (let c = 0; c < cols; c++) {
        const t = -len / 2 + 0.31 + i * (len / perRow) + offset * (i === perRow - 1 ? 0 : 1);
        const u = -thick / 2 + 0.21 + c * (thick / cols);
        const wob = Math.sin((x + t) * 12.9 + r * 7.3 + c) * 0.08;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (along ? 0 : Math.PI / 2) + wob);
        const px = along ? x + t : x + u;
        const pz = along ? z + u : z + t;
        m.compose(new THREE.Vector3(px, 0.11 + r * 0.215, pz), q, s);
        kit.addSandbag(m.clone());
      }
    }
  }
  kit.colliders.push(boxFromCenter(x, z, w, d, h));
  kit.proxy(x, z, w, h, d);
}

/** The shape of one sandbag: a squashed, rounded block. */
export function sandbagGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.6, 0.22, 0.4, 4, 2, 3);
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Round the edges: pull corners in.
    const ex = Math.abs(v.x) / 0.3;
    const ez = Math.abs(v.z) / 0.2;
    v.y *= 1 - 0.35 * Math.max(ex, ez) ** 4;
    v.x *= 1 - 0.08 * ez ** 2;
    v.z *= 1 - 0.1 * ex ** 2;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * A perimeter wall from (x1,z1) to (x2,z2): brick or concrete panels between
 * posts, with barbed wire on top for the military kind. Solid.
 */
export function perimeter(kit: Kit, x1: number, z1: number, x2: number, z2: number, kind: "brick" | "concrete", h = 3): void {
  const b = new Builder();
  const len = Math.hypot(x2 - x1, z2 - z1);
  const ry = Math.atan2(x2 - x1, z2 - z1);
  const wallMat = kind === "brick" ? M.brick() : M.concrete();
  const postMat = kind === "brick" ? M.brick() : M.bunker();
  const cx = (x1 + x2) / 2;
  const cz = (z1 + z2) / 2;
  const wallH = kind === "brick" ? h - 0.4 : h - 0.5;
  b.add(uvBox(0.25, wallH, len), wallMat, cx, wallH / 2, cz, 0, ry, 0);
  const posts = Math.max(1, Math.round(len / 4));
  const dx = (x2 - x1) / posts;
  const dz = (z2 - z1) / posts;
  for (let i = 0; i <= posts; i++) {
    const px = x1 + dx * i;
    const pz = z1 + dz * i;
    b.add(uvBox(0.5, wallH + 0.2, 0.5), postMat, px, (wallH + 0.2) / 2, pz, 0, ry, 0);
    if (kind === "concrete") {
      // Angled wire supports and three strands.
      b.beam(new THREE.Vector3(px, wallH, pz), new THREE.Vector3(px, h + 0.2, pz), 0.06, M.metalDark());
    } else b.add(uvBox(0.62, 0.12, 0.62), M.concrete(), px, wallH + 0.26, pz, 0, ry, 0);
  }
  if (kind === "concrete") {
    for (const y of [wallH + 0.25, wallH + 0.45, wallH + 0.65])
      b.beam(new THREE.Vector3(x1, y, z1), new THREE.Vector3(x2, y, z2), 0.025, M.metalDark());
  } else b.add(uvBox(0.36, 0.1, len), M.concrete(), cx, wallH + 0.05, cz, 0, ry, 0);
  b.build(kit.root, kit.opts.shadows);
  const horizontal = Math.abs(z2 - z1) < Math.abs(x2 - x1);
  kit.colliders.push(boxFromCenter(cx, cz, horizontal ? len : 0.3, horizontal ? 0.3 : len, h));
  kit.proxy(cx, cz, horizontal ? len : 0.3, h, horizontal ? 0.3 : len);
}

/** A tapering steel lattice mast from y0 to y0 + height, `base` metres wide at the bottom. */
export function latticeMast(kit: Kit, x: number, z: number, y0: number, height: number, base: number, top = base * 0.35): void {
  const b = new Builder(new THREE.Matrix4().makeTranslation(x, y0, z));
  const mat = M.metalDark();
  const segs = Math.max(2, Math.round(height / 2.6));
  const half = (t: number) => (base + (top - base) * t) / 2;
  const corner = (i: number, t: number) => {
    const s = half(t);
    const cx = i === 0 || i === 3 ? -s : s;
    const cz = i < 2 ? -s : s;
    return new THREE.Vector3(cx, t * height, cz);
  };
  for (let i = 0; i < 4; i++) b.beam(corner(i, 0), corner(i, 1), 0.14, mat);
  for (let k = 0; k < segs; k++) {
    const t0 = k / segs;
    const t1 = (k + 1) / segs;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      b.beam(corner(i, t0), corner(j, t1), 0.06, mat);
      b.beam(corner(j, t0), corner(i, t1), 0.06, mat);
      b.beam(corner(i, t1), corner(j, t1), 0.07, mat);
    }
  }
  b.build(kit.root, kit.opts.shadows);
}
