// First-person walking and looking (fine-print-manor Requirement 31). Pure
// data and functions: no React, no Three.js, no browser APIs. Plain [x, y, z]
// tuples in metres, in the local frame of each camera space (viewpoints.ts).
//
// - Walking happens on the floor plane: x and z change, the eye height (y)
//   stays at the spawn viewpoint's height.
// - Each walkable space has one axis-aligned box (WalkBounds), already shrunk
//   by the player's body radius, so the eye never touches a wall. Every step is
//   clamped to it.
// - Large props (a table, barrels, the bed) are boxes the player slides
//   around (walkStepAround). No physics, and moving out of a box is always
//   allowed, so the player can never get stuck; layouts keep 1.1 m walkways.
// - The entrance (Arrival and Exit) has no box: the camera there only glides.
//
// Heading convention (the same as a Three.js camera with Euler order "YXZ"):
// yaw 0 looks down -z, positive yaw turns left (towards -x), positive pitch
// looks up. forward = (-sin yaw, 0, -cos yaw), right = (cos yaw, 0, -sin yaw).

import type { Beat } from "@/game/state/playthrough";
import { HALLWAY_LAYOUT } from "@/game/hallway/hallwayPlaces";
import { ROOM as BEDROOM } from "@/game/sunrise/bedroomLayout";
import type { CameraSpace, Vec3 } from "@/game/camera/viewpoints";
import type { WalkObstacle } from "@/game/rooms/costume";

export type { WalkObstacle } from "@/game/rooms/costume";

/** Walking speed, metres per second. */
export const WALK_SPEED_MPS = 3.2;
/** How close the eye may get to a wall, in metres. */
export const BODY_RADIUS_M = 0.35;
/** Longest step one frame may take, so a frozen tab never teleports the player. */
export const MAX_WALK_STEP_SEC = 0.1;
/** Look turn per pixel of mouse movement (pointer lock and drag look), in radians. */
export const LOOK_RAD_PER_PX = 0.0025;
/** Largest look up or down, in radians (80°), so the view never flips over. */
export const MAX_LOOK_PITCH_RAD = (80 * Math.PI) / 180;

/**
 * The shared room's floor size (ROOM_LAYOUT in rooms/costumes.ts). Written out
 * because costumes.ts imports the costume components, which a pure helper must
 * not reach; tests/unit/game/walk.test.ts checks the two stay equal.
 */
export const ROOM_FLOOR = { width: 8, depth: 10 } as const;

/** A walkable floor box: the eye's x and z stay inside it. */
export interface WalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function inset(minX: number, maxX: number, minZ: number, maxZ: number): WalkBounds {
  return {
    minX: minX + BODY_RADIUS_M,
    maxX: maxX - BODY_RADIUS_M,
    minZ: minZ + BODY_RADIUS_M,
    maxZ: maxZ - BODY_RADIUS_M,
  };
}

/** The walkable box of each space; null where the camera only glides. */
export const WALK_BOUNDS: Readonly<Record<CameraSpace, WalkBounds | null>> = {
  entrance: null,
  hallway: inset(-HALLWAY_LAYOUT.halfWidth, HALLWAY_LAYOUT.halfWidth, HALLWAY_LAYOUT.farZ, HALLWAY_LAYOUT.nearZ),
  room: inset(-ROOM_FLOOR.width / 2, ROOM_FLOOR.width / 2, -ROOM_FLOOR.depth / 2, ROOM_FLOOR.depth / 2),
  bedroom: inset(-BEDROOM.halfWidth, BEDROOM.halfWidth, BEDROOM.backZ, BEDROOM.frontZ),
};

/** The beats where the camera only glides: walking is off there. */
const GLIDE_ONLY_BEATS: readonly Beat[] = ["arrival", "exit"];

/**
 * Whether the player may walk right now: never during a glide, in the
 * Arrival or the Exit, while focus is in a menu or field that owns the keys
 * (`blocked`), or in a space without a walkable box.
 */
export function canWalk(beat: Beat, space: CameraSpace, gliding: boolean, blocked: boolean): boolean {
  if (gliding || blocked) return false;
  if (GLIDE_ONLY_BEATS.includes(beat)) return false;
  return WALK_BOUNDS[space] !== null;
}

/** Which movement keys are held. */
export interface MoveKeys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
}

export type MoveKey = keyof MoveKeys;

export const NO_KEYS: Readonly<MoveKeys> = { forward: false, back: false, left: false, right: false };

const KEY_CODES: ReadonlyMap<string, MoveKey> = new Map<string, MoveKey>([
  ["KeyW", "forward"],
  ["ArrowUp", "forward"],
  ["KeyS", "back"],
  ["ArrowDown", "back"],
  ["KeyA", "left"],
  ["ArrowLeft", "left"],
  ["KeyD", "right"],
  ["ArrowRight", "right"],
]);

/** The movement key for a KeyboardEvent.code (layout independent), or null. */
export function moveKeyFor(code: string): MoveKey | null {
  return KEY_CODES.get(code) ?? null;
}

/**
 * The horizontal direction to walk for the held keys and the heading's yaw:
 * a unit vector (diagonals are not faster), or (0, 0) when nothing is held or
 * opposite keys cancel out.
 */
export function moveDirection(keys: Readonly<MoveKeys>, yawRad: number): { x: number; z: number } {
  const ahead = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const side = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (ahead === 0 && side === 0) return { x: 0, z: 0 };
  const yaw = Number.isFinite(yawRad) ? yawRad : 0;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  const x = ahead * -sin + side * cos;
  const z = ahead * -cos + side * -sin;
  const length = Math.hypot(x, z);
  return { x: x / length + 0, z: z / length + 0 };
}

function clamp(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return (min + max) / 2;
  return Math.min(max, Math.max(min, v));
}

/** The position moved inside the box (x and z clamped; y unchanged). */
export function clampToBounds(position: Vec3, bounds: Readonly<WalkBounds>): Vec3 {
  return [clamp(position[0], bounds.minX, bounds.maxX), position[1], clamp(position[2], bounds.minZ, bounds.maxZ)];
}

/**
 * One frame of walking: `speed × dt` metres in the held direction, then
 * clamped to the box. `dt` is capped at MAX_WALK_STEP_SEC; a negative or
 * non-finite `dt` does not move. The eye height (y) never changes.
 */
export function walkStep(
  position: Vec3,
  yawRad: number,
  keys: Readonly<MoveKeys>,
  dtSec: number,
  bounds: Readonly<WalkBounds>,
  speedMps: number = WALK_SPEED_MPS,
): Vec3 {
  const dt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(MAX_WALK_STEP_SEC, dtSec) : 0;
  const dir = moveDirection(keys, yawRad);
  const step = speedMps * dt;
  return clampToBounds([position[0] + dir.x * step, position[1], position[2] + dir.z * step], bounds);
}

// ── Props the player cannot walk through ───────────────────────────

/** True when (x, z) is inside `box` grown by the body radius. */
export function insideObstacle(x: number, z: number, box: Readonly<WalkObstacle>, radius: number = BODY_RADIUS_M): boolean {
  return x > box.minX - radius && x < box.maxX + radius && z > box.minZ - radius && z < box.maxZ + radius;
}

function blockedBy(obstacles: readonly WalkObstacle[], from: Vec3, x: number, z: number): boolean {
  // A box the player is already inside (a bad spawn) never traps them: only
  // moving INTO a box is blocked.
  return obstacles.some((box) => insideObstacle(x, z, box) && !insideObstacle(from[0], from[2], box));
}

/**
 * One frame of walking with props in the way: like walkStep, then the x and
 * z parts of the step are tried one after the other, and a part that would
 * enter a prop (grown by BODY_RADIUS_M) is dropped. So the player slides
 * along a table instead of stopping dead, and can never get stuck.
 */
export function walkStepAround(
  position: Vec3,
  yawRad: number,
  keys: Readonly<MoveKeys>,
  dtSec: number,
  bounds: Readonly<WalkBounds>,
  obstacles: readonly WalkObstacle[],
  speedMps: number = WALK_SPEED_MPS,
): Vec3 {
  const wanted = walkStep(position, yawRad, keys, dtSec, bounds, speedMps);
  if (obstacles.length === 0) return wanted;
  let x = position[0];
  let z = position[2];
  if (!blockedBy(obstacles, position, wanted[0], z)) x = wanted[0];
  if (!blockedBy(obstacles, position, x, wanted[2])) z = wanted[2];
  return [x, position[1], z];
}

// ── Heading ────────────────────────────────────────────────────────

/** Where the player looks: yaw (about +y) and pitch (up / down), in radians. */
export interface Heading {
  yawRad: number;
  pitchRad: number;
}

/** The heading that looks from `position` at `target` (a viewpoint's spot). */
export function headingOf(position: Vec3, target: Vec3): Heading {
  const dx = target[0] - position[0];
  const dy = target[1] - position[1];
  const dz = target[2] - position[2];
  const flat = Math.hypot(dx, dz);
  if (flat === 0 && dy === 0) return { yawRad: 0, pitchRad: 0 };
  return {
    yawRad: Math.atan2(-dx, -dz) + 0,
    pitchRad: clamp(Math.atan2(dy, flat), -MAX_LOOK_PITCH_RAD, MAX_LOOK_PITCH_RAD),
  };
}

/** A point `distance` metres in front of `position` along `heading`. */
export function lookTargetFrom(position: Vec3, heading: Heading, distance = 1): Vec3 {
  const cosPitch = Math.cos(heading.pitchRad);
  return [
    position[0] - Math.sin(heading.yawRad) * cosPitch * distance,
    position[1] + Math.sin(heading.pitchRad) * distance,
    position[2] - Math.cos(heading.yawRad) * cosPitch * distance,
  ];
}

/** Wraps an angle to -π … π. */
function wrapAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = rad - twoPi * Math.floor((rad + Math.PI) / twoPi);
  return wrapped + 0;
}

/**
 * Turns the heading by a mouse movement of (dxPx, dyPx) pixels: moving right
 * turns right, moving up looks up (screen y grows downwards). Yaw wraps all
 * the way round (360° look); pitch is clamped to ±MAX_LOOK_PITCH_RAD.
 * Non-finite movement counts as no movement.
 */
export function turnHeading(heading: Heading, dxPx: number, dyPx: number, radPerPx: number = LOOK_RAD_PER_PX): Heading {
  const dx = Number.isFinite(dxPx) ? dxPx : 0;
  const dy = Number.isFinite(dyPx) ? dyPx : 0;
  return {
    yawRad: wrapAngle(heading.yawRad - dx * radPerPx),
    pitchRad: clamp(heading.pitchRad - dy * radPerPx, -MAX_LOOK_PITCH_RAD, MAX_LOOK_PITCH_RAD),
  };
}
