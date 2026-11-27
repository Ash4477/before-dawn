import { describe, expect, it } from "vitest";
import { boxFromCenter, nearCover, resolveCircle } from "../src/engine/collision";
import { checkpointToReach, type CheckpointZone } from "../src/game/checkpoints";

describe("resolveCircle", () => {
  const wall = boxFromCenter(0, 0, 2, 2, 2); // x and z from -1 to 1

  it("leaves a circle that doesn't touch anything", () => {
    expect(resolveCircle(3, 0, 0.5, [wall])).toEqual({ x: 3, z: 0 });
  });

  it("pushes a circle out of a side", () => {
    const p = resolveCircle(1.2, 0, 0.5, [wall]);
    expect(p.x).toBeCloseTo(1.5);
    expect(p.z).toBeCloseTo(0);
  });

  it("pushes a circle whose centre is inside out the nearest face", () => {
    const p = resolveCircle(0.1, 0.9, 0.5, [wall]);
    expect(p.x).toBeCloseTo(0.1);
    expect(p.z).toBeCloseTo(1.5);
  });

  it("resolves a corner between two boxes", () => {
    const other = boxFromCenter(2, 0, 2, 2, 2); // x from 1 to 3
    const p = resolveCircle(1.5, 1.2, 0.5, [wall, other]);
    expect(p.z).toBeCloseTo(1.5);
  });
});

describe("nearCover", () => {
  const crate = boxFromCenter(0, 0, 1, 1, 1.1);
  it("finds tall enough cover in reach", () => {
    expect(nearCover(1.0, 0, 0.7, 1, [crate])).toBe(true);
    expect(nearCover(2.0, 0, 0.7, 1, [crate])).toBe(false);
    expect(nearCover(1.0, 0, 0.7, 1.5, [crate])).toBe(false);
  });
});

describe("checkpointToReach", () => {
  const zone = (id: string, order: number, x: number): CheckpointZone => ({
    id,
    order,
    center: { x, z: 0 },
    halfSize: { x: 1, z: 1 },
    respawn: { x, y: 0, z: 0 },
    yaw: 0,
  });
  const zones = [zone("start", 0, 0), zone("middle", 1, 10), zone("end", 2, 20)];

  it("reaches a zone further along", () => {
    expect(checkpointToReach(zones, null, 0, 0)?.id).toBe("start");
    expect(checkpointToReach(zones, "start", 10.5, 0.5)?.id).toBe("middle");
  });

  it("ignores earlier zones and empty ground", () => {
    expect(checkpointToReach(zones, "end", 10, 0)).toBeNull();
    expect(checkpointToReach(zones, "start", 5, 0)).toBeNull();
  });
});
