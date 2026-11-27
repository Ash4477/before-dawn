import type { Vec3Like } from "./state";

/** A box-shaped trigger on the ground. Walking into it saves progress. */
export interface CheckpointZone {
  id: string;
  /** Centre of the trigger on the ground plane. */
  center: { x: number; z: number };
  /** Half-size of the trigger along x and z. */
  halfSize: { x: number; z: number };
  /** Where the player respawns, and which way they face (radians). */
  respawn: Vec3Like;
  yaw: number;
  /** Order in the level. A zone never overrides a later checkpoint. */
  order: number;
}

export function insideZone(zone: CheckpointZone, x: number, z: number): boolean {
  return Math.abs(x - zone.center.x) <= zone.halfSize.x && Math.abs(z - zone.center.z) <= zone.halfSize.z;
}

/**
 * Returns the zone the player just entered, if it is further along than the
 * current checkpoint. Walking back through an earlier zone does nothing.
 */
export function checkpointToReach(
  zones: readonly CheckpointZone[],
  currentId: string | null,
  x: number,
  z: number,
): CheckpointZone | null {
  const currentOrder = zones.find((zone) => zone.id === currentId)?.order ?? -Infinity;
  for (const zone of zones) {
    if (zone.order > currentOrder && insideZone(zone, x, z)) return zone;
  }
  return null;
}
