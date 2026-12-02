// The first-person hand that holds the flashlight: head bob while walking,
// how far the view is from the nearest wall, and how far the hand pulls back
// so the flashlight never pokes through a wall. Pure: no React, no Three.js.
//
// Frames: camera space is three.js's (x right, y up, -z forward); the room
// box is the space's walkable box (camera/walk.ts) grown back out by the
// body radius, which puts it on the walls.

import { BODY_RADIUS_M, type WalkBounds } from "@/game/camera/walk";

/** Where the flashlight's lens sits in camera space, in metres (lower right, at arm's length). */
export const HAND_LENS_OFFSET: readonly [number, number, number] = [0.22, -0.21, -0.62];
/** Steps per second while walking (the bob runs at twice this, one dip per step). */
export const BOB_STEP_HZ = 1.7;
/** Height of the bob, in metres. */
export const BOB_HEIGHT_M = 0.014;
/** Side-to-side sway of the bob, in metres. */
export const BOB_SWAY_M = 0.008;
/** How fast the bob settles back to zero after the player stops (per second). */
export const BOB_SETTLE_RATE = 6;
/** The hand starts to pull back when the wall ahead is closer than this. */
export const HAND_CLEARANCE_M = 0.8;
/** The furthest the hand pulls back, in metres. */
export const HAND_MAX_RETRACT_M = 0.32;
/** How quickly the flashlight turns to follow the view (per second): the sway lag. */
export const HAND_FOLLOW_RATE = 11;

export interface BobState {
  /** Walk cycle phase, in radians. */
  phase: number;
  /** 0 (still) … 1 (walking), eased, so the bob fades in and out. */
  amount: number;
}

export const BOB_REST: Readonly<BobState> = { phase: 0, amount: 0 };

/**
 * Advances the walk cycle by `deltaSec`. `walking` fades the bob in, standing
 * still fades it out. Under reduced motion there is no bob at all.
 */
export function stepBob(state: Readonly<BobState>, walking: boolean, deltaSec: number, reducedMotion: boolean): BobState {
  if (reducedMotion) return { ...BOB_REST };
  const dt = Number.isFinite(deltaSec) && deltaSec > 0 ? Math.min(deltaSec, 0.1) : 0;
  const target = walking ? 1 : 0;
  const k = 1 - Math.exp(-BOB_SETTLE_RATE * dt);
  const amount = state.amount + (target - state.amount) * k;
  const phase = (state.phase + (walking || amount > 0.01 ? dt * BOB_STEP_HZ * Math.PI * 2 : 0)) % (Math.PI * 4);
  return { phase, amount: amount < 1e-3 ? 0 : amount };
}

/** The camera-space offset of the bob: [x, y] in metres. */
export function bobOffset(state: Readonly<BobState>): [number, number] {
  return [Math.sin(state.phase) * BOB_SWAY_M * state.amount, -Math.abs(Math.sin(state.phase)) * BOB_HEIGHT_M * state.amount];
}

/** The walls of a space: its walkable box grown by the body radius. */
export function wallBox(bounds: Readonly<WalkBounds>): WalkBounds {
  return {
    minX: bounds.minX - BODY_RADIUS_M,
    maxX: bounds.maxX + BODY_RADIUS_M,
    minZ: bounds.minZ - BODY_RADIUS_M,
    maxZ: bounds.maxZ + BODY_RADIUS_M,
  };
}

/**
 * Distance from (x, z) along the horizontal direction (dx, dz) to the wall of
 * `box`, for a point inside it. Infinity for a zero direction. Height is
 * ignored: the walls are taller than the player.
 */
export function distanceToWall(box: Readonly<WalkBounds>, x: number, z: number, dx: number, dz: number): number {
  let best = Infinity;
  if (dx > 1e-9) best = Math.min(best, (box.maxX - x) / dx);
  if (dx < -1e-9) best = Math.min(best, (box.minX - x) / dx);
  if (dz > 1e-9) best = Math.min(best, (box.maxZ - z) / dz);
  if (dz < -1e-9) best = Math.min(best, (box.minZ - z) / dz);
  return Math.max(0, best);
}

/** How far the hand pulls back towards the eye when the wall ahead is `wallDistance` away. */
export function handRetract(wallDistance: number): number {
  if (!(wallDistance < HAND_CLEARANCE_M)) return 0;
  return Math.min(HAND_MAX_RETRACT_M, HAND_CLEARANCE_M - Math.max(0, wallDistance));
}
