/**
 * Simple top-down collision: the player is a circle on the ground plane, and
 * solid things are axis-aligned boxes. Enough for cover, walls, wagons and
 * crates, and cheap enough for phones.
 */

export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Height of the top face. The camera uses it; the player can't climb yet. */
  height: number;
}

export function boxFromCenter(x: number, z: number, width: number, depth: number, height: number): Box {
  return { minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2, height };
}

/**
 * Pushes a circle at (x, z) out of every box it overlaps and returns the
 * corrected position. Runs a few passes so corners between boxes resolve.
 */
export function resolveCircle(x: number, z: number, radius: number, boxes: readonly Box[]): { x: number; z: number } {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const b of boxes) {
      const cx = Math.min(Math.max(px, b.minX), b.maxX);
      const cz = Math.min(Math.max(pz, b.minZ), b.maxZ);
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;

      if (d2 > 1e-8) {
        // Centre is outside the box: push along the line from the nearest point.
        const d = Math.sqrt(d2);
        px = cx + (dx / d) * radius;
        pz = cz + (dz / d) * radius;
      } else {
        // Centre is inside the box: leave by the nearest face.
        const exits = [
          { d: px - b.minX, x: b.minX - radius, z: pz },
          { d: b.maxX - px, x: b.maxX + radius, z: pz },
          { d: pz - b.minZ, x: px, z: b.minZ - radius },
          { d: b.maxZ - pz, x: px, z: b.maxZ + radius },
        ];
        exits.sort((a, c) => a.d - c.d);
        px = exits[0]!.x;
        pz = exits[0]!.z;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x: px, z: pz };
}

/** True when the player at (x, z) is right next to a box tall enough to hide behind. */
export function nearCover(x: number, z: number, reach: number, minHeight: number, boxes: readonly Box[]): boolean {
  for (const b of boxes) {
    if (b.height < minHeight) continue;
    const cx = Math.min(Math.max(x, b.minX), b.maxX);
    const cz = Math.min(Math.max(z, b.minZ), b.maxZ);
    if ((x - cx) ** 2 + (z - cz) ** 2 <= reach * reach) return true;
  }
  return false;
}

/**
 * True when a box at least `minHeight` tall sits between two points on the
 * ground plane. Used for line of sight: a 1 m crate hides a crouched player
 * (eye height about 1 m) but not a standing one.
 */
export function sightBlocked(ax: number, az: number, bx: number, bz: number, minHeight: number, boxes: readonly Box[]): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (const b of boxes) {
    if (b.height < minHeight) continue;
    // Slab test of the segment against the box.
    let t0 = 0;
    let t1 = 1;
    let hit = true;
    for (const [p, d, min, max] of [
      [ax, dx, b.minX, b.maxX],
      [az, dz, b.minZ, b.maxZ],
    ] as const) {
      if (Math.abs(d) < 1e-9) {
        if (p < min || p > max) {
          hit = false;
          break;
        }
      } else {
        let ta = (min - p) / d;
        let tb = (max - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) {
          hit = false;
          break;
        }
      }
    }
    // Ignore boxes the endpoints stand in or touch (their own cover).
    if (hit && t1 > 0.02 && t0 < 0.98) return true;
  }
  return false;
}
