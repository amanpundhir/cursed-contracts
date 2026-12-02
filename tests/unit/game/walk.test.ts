// First-person walking and looking (fine-print-manor Requirement 31.3–31.5):
// the walkable box of each space, WASD / arrow movement at 3.2 m/s, the
// heading maths, and when walking is allowed.
import { describe, expect, it } from "vitest";
import {
  BEDROOM_DIM_VIEWPOINT,
  BEDROOM_LIT_VIEWPOINT,
  COMPUTER_VIEWPOINT,
  HALLWAY_VIEWPOINT,
  ROOM_VIEWPOINT,
  type Vec3,
} from "@/game/camera/viewpoints";
import {
  BODY_RADIUS_M,
  LOOK_RAD_PER_PX,
  MAX_LOOK_PITCH_RAD,
  MAX_WALK_STEP_SEC,
  NO_KEYS,
  ROOM_FLOOR,
  WALK_BOUNDS,
  WALK_SPEED_MPS,
  canWalk,
  clampToBounds,
  headingOf,
  lookTargetFrom,
  moveDirection,
  moveKeyFor,
  turnHeading,
  walkStep,
  type MoveKeys,
  type WalkBounds,
  walkStepAround,
  insideObstacle,
} from "@/game/camera/walk";
import { HALLWAY_LAYOUT } from "@/game/hallway/hallwayPlaces";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { ROOM as BEDROOM } from "@/game/sunrise/bedroomLayout";

const keys = (held: Partial<MoveKeys>): MoveKeys => ({ ...NO_KEYS, ...held });
const inside = (p: Vec3, b: WalkBounds) => p[0] >= b.minX && p[0] <= b.maxX && p[2] >= b.minZ && p[2] <= b.maxZ;

describe("walk bounds", () => {
  it("keeps ROOM_FLOOR equal to the shared ROOM_LAYOUT", () => {
    expect(ROOM_FLOOR.width).toBe(ROOM_LAYOUT.width);
    expect(ROOM_FLOOR.depth).toBe(ROOM_LAYOUT.depth);
  });

  it("has one box per walkable space, inset by the body radius from its walls, and none at the entrance", () => {
    expect(WALK_BOUNDS.entrance).toBeNull();
    expect(WALK_BOUNDS.hallway).toEqual({
      minX: -HALLWAY_LAYOUT.halfWidth + BODY_RADIUS_M,
      maxX: HALLWAY_LAYOUT.halfWidth - BODY_RADIUS_M,
      minZ: HALLWAY_LAYOUT.farZ + BODY_RADIUS_M,
      maxZ: HALLWAY_LAYOUT.nearZ - BODY_RADIUS_M,
    });
    expect(WALK_BOUNDS.room).toEqual({
      minX: -ROOM_LAYOUT.width / 2 + BODY_RADIUS_M,
      maxX: ROOM_LAYOUT.width / 2 - BODY_RADIUS_M,
      minZ: -ROOM_LAYOUT.depth / 2 + BODY_RADIUS_M,
      maxZ: ROOM_LAYOUT.depth / 2 - BODY_RADIUS_M,
    });
    expect(WALK_BOUNDS.bedroom).toEqual({
      minX: -BEDROOM.halfWidth + BODY_RADIUS_M,
      maxX: BEDROOM.halfWidth - BODY_RADIUS_M,
      minZ: BEDROOM.backZ + BODY_RADIUS_M,
      maxZ: BEDROOM.frontZ - BODY_RADIUS_M,
    });
  });

  it("contains every spawn viewpoint and the room glide's entry point", () => {
    expect(inside(HALLWAY_VIEWPOINT.position, WALK_BOUNDS.hallway!)).toBe(true);
    expect(inside(HALLWAY_VIEWPOINT.entry!.position, WALK_BOUNDS.hallway!)).toBe(true);
    expect(inside(ROOM_VIEWPOINT.position, WALK_BOUNDS.room!)).toBe(true);
    expect(inside(ROOM_VIEWPOINT.entry!.position, WALK_BOUNDS.room!)).toBe(true);
    for (const vp of [BEDROOM_DIM_VIEWPOINT, BEDROOM_LIT_VIEWPOINT, COMPUTER_VIEWPOINT]) {
      expect(inside(vp.position, WALK_BOUNDS.bedroom!)).toBe(true);
    }
  });

  it("clamps x and z into the box and leaves the eye height alone", () => {
    const b = WALK_BOUNDS.hallway!;
    expect(clampToBounds([10, 1.6, -40], b)).toEqual([b.maxX, 1.6, b.minZ]);
    expect(clampToBounds([0.5, 1.6, 1], b)).toEqual([0.5, 1.6, 1]);
    expect(clampToBounds([Number.NaN, 1.6, 0], b)[0]).toBe((b.minX + b.maxX) / 2);
  });
});

describe("movement keys", () => {
  it("maps WASD and the arrow keys by KeyboardEvent.code", () => {
    expect(moveKeyFor("KeyW")).toBe("forward");
    expect(moveKeyFor("ArrowUp")).toBe("forward");
    expect(moveKeyFor("KeyS")).toBe("back");
    expect(moveKeyFor("ArrowDown")).toBe("back");
    expect(moveKeyFor("KeyA")).toBe("left");
    expect(moveKeyFor("ArrowLeft")).toBe("left");
    expect(moveKeyFor("KeyD")).toBe("right");
    expect(moveKeyFor("ArrowRight")).toBe("right");
    expect(moveKeyFor("KeyE")).toBeNull();
    expect(moveKeyFor("Space")).toBeNull();
    expect(moveKeyFor("constructor")).toBeNull();
  });

  it("walks down -z at yaw 0, strafes along ±x, and never faster on a diagonal", () => {
    expect(moveDirection(keys({ forward: true }), 0)).toEqual({ x: 0, z: -1 });
    expect(moveDirection(keys({ back: true }), 0)).toEqual({ x: 0, z: 1 });
    expect(moveDirection(keys({ right: true }), 0)).toEqual({ x: 1, z: 0 });
    expect(moveDirection(keys({ left: true }), 0)).toEqual({ x: -1, z: 0 });
    const diagonal = moveDirection(keys({ forward: true, right: true }), 0);
    expect(Math.hypot(diagonal.x, diagonal.z)).toBeCloseTo(1, 10);
    expect(moveDirection(keys({ forward: true, back: true }), 0)).toEqual({ x: 0, z: 0 });
    expect(moveDirection(NO_KEYS, 1)).toEqual({ x: 0, z: 0 });
  });

  it("turns forward with the yaw (positive yaw faces -x)", () => {
    const dir = moveDirection(keys({ forward: true }), Math.PI / 2);
    expect(dir.x).toBeCloseTo(-1, 10);
    expect(dir.z).toBeCloseTo(0, 10);
  });
});

describe("walkStep", () => {
  const b = WALK_BOUNDS.room!;

  it("moves WALK_SPEED_MPS metres per second, at a fixed eye height", () => {
    const next = walkStep([0, 1.75, 0], 0, keys({ forward: true }), 0.05, b);
    expect(next[0]).toBeCloseTo(0, 10);
    expect(next[1]).toBe(1.75);
    expect(next[2]).toBeCloseTo(-WALK_SPEED_MPS * 0.05, 10);
    expect(WALK_SPEED_MPS).toBeCloseTo(3.2, 10);
  });

  it("caps one frame's step and ignores bad deltas", () => {
    const far = walkStep([0, 1.7, 0], 0, keys({ forward: true }), 5, b);
    expect(far[2]).toBeCloseTo(-WALK_SPEED_MPS * MAX_WALK_STEP_SEC, 10);
    expect(walkStep([0, 1.7, 0], 0, keys({ forward: true }), -1, b)).toEqual([0, 1.7, 0]);
    expect(walkStep([0, 1.7, 0], 0, keys({ forward: true }), Number.NaN, b)).toEqual([0, 1.7, 0]);
  });

  it("never leaves the box, however long the player walks", () => {
    let p: Vec3 = [0, 1.7, 0];
    for (let i = 0; i < 200; i++) p = walkStep(p, 0.3, keys({ forward: true, left: true }), 0.1, b);
    expect(inside(p, b)).toBe(true);
    expect(p[2]).toBeCloseTo(b.minZ, 10);
  });
});

describe("canWalk", () => {
  it("walks in the hallway, the rooms and the bedroom once the glide is over", () => {
    expect(canWalk("hallway", "hallway", false, false)).toBe(true);
    expect(canWalk("room", "room", false, false)).toBe(true);
    expect(canWalk("bedroomLit", "bedroom", false, false)).toBe(true);
  });

  it("does not walk during a glide, in the Arrival or the Exit, or while a menu owns the keys", () => {
    expect(canWalk("hallway", "hallway", true, false)).toBe(false);
    expect(canWalk("room", "room", false, true)).toBe(false);
    expect(canWalk("arrival", "entrance", false, false)).toBe(false);
    expect(canWalk("exit", "entrance", false, false)).toBe(false);
  });
});

describe("heading", () => {
  it("reads the yaw and pitch of a viewpoint and points back at its target", () => {
    const h = headingOf(HALLWAY_VIEWPOINT.position, HALLWAY_VIEWPOINT.target);
    expect(h.yawRad).toBeCloseTo(0, 10);
    expect(h.pitchRad).toBeLessThan(0);
    const target = lookTargetFrom(HALLWAY_VIEWPOINT.position, h, 1);
    const [px, py, pz] = HALLWAY_VIEWPOINT.position;
    const [tx, ty, tz] = HALLWAY_VIEWPOINT.target;
    const length = Math.hypot(tx - px, ty - py, tz - pz);
    expect(target[0] - px).toBeCloseTo((tx - px) / length, 10);
    expect(target[1] - py).toBeCloseTo((ty - py) / length, 10);
    expect(target[2] - pz).toBeCloseTo((tz - pz) / length, 10);
  });

  it("turns right for a rightward mouse move and looks up for an upward one", () => {
    const h = turnHeading({ yawRad: 0, pitchRad: 0 }, 100, -40);
    expect(h.yawRad).toBeCloseTo(-100 * LOOK_RAD_PER_PX, 10);
    expect(h.pitchRad).toBeCloseTo(40 * LOOK_RAD_PER_PX, 10);
  });

  it("wraps the yaw for 360° look and clamps the pitch", () => {
    const spun = turnHeading({ yawRad: 0, pitchRad: 0 }, -(2 * Math.PI + 0.5) / LOOK_RAD_PER_PX, 0);
    expect(spun.yawRad).toBeCloseTo(0.5, 6);
    expect(Math.abs(spun.yawRad)).toBeLessThanOrEqual(Math.PI);
    const up = turnHeading({ yawRad: 0, pitchRad: 0 }, 0, -1e6);
    expect(up.pitchRad).toBe(MAX_LOOK_PITCH_RAD);
    const down = turnHeading({ yawRad: 0, pitchRad: 0 }, 0, 1e6);
    expect(down.pitchRad).toBe(-MAX_LOOK_PITCH_RAD);
    expect(turnHeading({ yawRad: 0.2, pitchRad: 0.1 }, Number.NaN, Infinity)).toEqual({ yawRad: 0.2, pitchRad: 0.1 });
  });
});

describe("walkStepAround (props in the way)", () => {
  const room = WALK_BOUNDS.room!;
  const table = { minX: -1, maxX: 1, minZ: -2, maxZ: -1 };
  const forward = { ...NO_KEYS, forward: true };

  it("never walks into a prop grown by the body radius", () => {
    let p: Vec3 = [0, 1.7, 0];
    for (let i = 0; i < 60; i++) p = walkStepAround(p, 0, forward, 0.05, room, [table]);
    expect(insideObstacle(p[0], p[2], table)).toBe(false);
    expect(p[2]).toBeCloseTo(table.maxZ + BODY_RADIUS_M, 1);
  });

  it("slides along a prop instead of stopping dead", () => {
    // Walking diagonally into the table's near edge keeps moving sideways.
    const start: Vec3 = [0, 1.7, table.maxZ + BODY_RADIUS_M + 0.01];
    const diagonal = { ...NO_KEYS, forward: true, right: true };
    const p = walkStepAround(start, 0, diagonal, 0.1, room, [table]);
    expect(p[0]).toBeGreaterThan(start[0]);
    expect(insideObstacle(p[0], p[2], table)).toBe(false);
  });

  it("always lets the player walk out of a prop they start inside", () => {
    const inside: Vec3 = [0, 1.7, -1.5];
    const back = { ...NO_KEYS, back: true };
    const p = walkStepAround(inside, 0, back, 0.1, room, [table]);
    expect(p[2]).toBeGreaterThan(inside[2]);
  });

  it("is plain walkStep with no props", () => {
    const p: Vec3 = [0, 1.7, 0];
    expect(walkStepAround(p, 0.3, forward, 0.05, room, [])).toEqual(walkStep(p, 0.3, forward, 0.05, room));
  });
});
