// The first-person hand rig's pure maths (PC-horror Pass A): head bob, the
// wall distance along a ray, and the hand pulling back near walls.
import { describe, expect, it } from "vitest";
import { WALK_BOUNDS } from "@/game/camera/walk";
import {
  BOB_HEIGHT_M,
  BOB_REST,
  HAND_CLEARANCE_M,
  HAND_LENS_OFFSET,
  HAND_MAX_RETRACT_M,
  bobOffset,
  distanceToWall,
  handRetract,
  stepBob,
  wallBox,
  HAND_WALL_MARGIN_M,
  distanceToBox,
  type BobState,
} from "@/game/effects/handRig";
import { HALLWAY_LAYOUT } from "@/game/hallway/hallwayPlaces";

function walk(seconds: number, walking: boolean, from: BobState = BOB_REST, reducedMotion = false): BobState {
  let s = from;
  for (let t = 0; t < seconds; t += 1 / 60) s = stepBob(s, walking, 1 / 60, reducedMotion);
  return s;
}

describe("head bob", () => {
  it("is still at rest and fades in while walking", () => {
    expect(bobOffset(BOB_REST)).toEqual([0, -0]);
    const walking = walk(1.5, true);
    expect(walking.amount).toBeGreaterThan(0.9);
    const ys = Array.from({ length: 40 }, (_, i) => bobOffset(walk(i / 40, true, walking))[1]);
    expect(Math.min(...ys)).toBeLessThan(-BOB_HEIGHT_M * 0.5);
    for (const y of ys) expect(y).toBeLessThanOrEqual(0);
  });

  it("settles back to nothing after the player stops", () => {
    const stopped = walk(3, false, walk(1.5, true));
    expect(stopped.amount).toBe(0);
    expect(bobOffset(stopped).map(Math.abs)).toEqual([0, 0]);
  });

  it("never bobs under reduced motion", () => {
    const s = walk(2, true, BOB_REST, true);
    expect(s).toEqual(BOB_REST);
    expect(bobOffset(s).map(Math.abs)).toEqual([0, 0]);
  });

  it("ignores bad frame times", () => {
    expect(stepBob(BOB_REST, true, Number.NaN, false).phase).toBe(0);
    expect(stepBob(BOB_REST, true, -1, false).phase).toBe(0);
  });
});

describe("walls and the hand", () => {
  const hallway = WALK_BOUNDS.hallway!;
  const walls = wallBox(hallway);

  it("puts the wall box on the hallway's walls", () => {
    expect(walls.minX).toBeCloseTo(-HALLWAY_LAYOUT.halfWidth);
    expect(walls.maxX).toBeCloseTo(HALLWAY_LAYOUT.halfWidth);
    expect(walls.minZ).toBeCloseTo(HALLWAY_LAYOUT.farZ);
    expect(walls.maxZ).toBeCloseTo(HALLWAY_LAYOUT.nearZ);
  });

  it("measures the distance to the wall along a direction", () => {
    expect(distanceToWall(walls, 0, 3, 0, -1)).toBeCloseTo(3 - HALLWAY_LAYOUT.farZ);
    expect(distanceToWall(walls, 0, 3, 1, 0)).toBeCloseTo(HALLWAY_LAYOUT.halfWidth);
    const d = Math.SQRT1_2;
    expect(distanceToWall(walls, 0, 0, d, d)).toBeCloseTo(HALLWAY_LAYOUT.halfWidth / d);
    expect(distanceToWall(walls, 0, 0, 0, 0)).toBe(Infinity);
  });

  it("pulls the hand back only near a wall, and never more than the limit", () => {
    expect(handRetract(5)).toBe(0);
    expect(handRetract(HAND_CLEARANCE_M)).toBe(0);
    expect(handRetract(HAND_CLEARANCE_M - 0.1)).toBeCloseTo(0.1);
    expect(handRetract(0)).toBe(HAND_MAX_RETRACT_M);
    expect(handRetract(Infinity)).toBe(0);
  });

  it("keeps the lens in front of the eye, low and to the right", () => {
    const [x, y, z] = HAND_LENS_OFFSET;
    expect(x).toBeGreaterThan(0);
    expect(y).toBeLessThan(0);
    expect(z).toBeLessThan(0);
    // Pulled all the way back, the lens is still in front of the near plane (0.05 m).
    expect(z + HAND_MAX_RETRACT_M).toBeLessThan(-0.05);
  });
});

describe("door frames and props in front of the hand", () => {
  const hallway = WALK_BOUNDS.hallway!;

  it("treats the walls as closer by the frame margin", () => {
    const near = wallBox(hallway, HAND_WALL_MARGIN_M);
    expect(near.maxX).toBeCloseTo(HALLWAY_LAYOUT.halfWidth - HAND_WALL_MARGIN_M);
    // Standing at the walk limit, facing a side wall: the hand pulls back.
    const x = hallway.maxX;
    expect(handRetract(distanceToWall(near, x, 0, 1, 0))).toBeGreaterThan(0.3);
  });

  it("measures the distance to a prop box ahead, and ignores boxes behind or beside", () => {
    const box = { minX: -0.5, maxX: 0.5, minZ: -3, maxZ: -2 };
    expect(distanceToBox(box, 0, 0, 0, -1)).toBeCloseTo(2);
    expect(distanceToBox(box, 0, 0, 0, 1)).toBe(Infinity);
    expect(distanceToBox(box, 2, 0, 0, -1)).toBe(Infinity);
    expect(distanceToBox(box, 0, -2.5, 0, -1)).toBe(Infinity); // inside it
  });
});
