// Mouse_Look: the small turn of the camera towards the mouse pointer around
// the current viewpoint (Requirements 9.4, 9.5, 22.4). Pure: no React, no
// Three.js, no browser APIs.
//
// The pointer is given in normalised device coordinates of the game canvas:
// x -1 (left edge) … +1 (right edge), y -1 (bottom) … +1 (top). The pointer at
// an edge turns the camera by the full limit; the centre turns it not at all.

/** Largest turn left or right, in degrees (Requirement 9.4). */
export const MAX_YAW_DEG = 20;
/** Largest turn up or down, in degrees (Requirement 9.4). */
export const MAX_PITCH_DEG = 10;

/**
 * A pointer that has not moved for this long counts as idle, and the camera
 * eases back to the viewpoint's direction. Long on purpose: a player who
 * holds the mouse still to read the parchment should not have the view
 * swing away mid-sentence. (A pointer that has not moved since the Beat
 * started is always idle: the GuidedCamera forgets the pointer at each new
 * viewpoint, Requirement 9.5.)
 */
export const POINTER_IDLE_MS = 8000;

/** How quickly the view follows the pointer: the remaining turn shrinks by e^(-rate·seconds). */
export const LOOK_FOLLOW_RATE_PER_SEC = 5;

/** A pointer position in normalised device coordinates (-1 … 1 on each axis). */
export interface PointerNdc {
  x: number;
  y: number;
}

/** A pointer position plus when it last moved (milliseconds, any monotonic clock). */
export interface PointerSample extends PointerNdc {
  movedAtMs: number;
}

/** A mouse-look turn. yawDeg > 0 turns right, pitchDeg > 0 looks up. */
export interface MouseLookAngles {
  yawDeg: number;
  pitchDeg: number;
}

/**
 * How the player is looking right now, shared by GuidedCamera (writes it),
 * the Flashlight and AimProbe (read it): `locked` while Pointer Lock holds the
 * cursor (360° look, crosshair aim); false means hover / drag look with the
 * pointer free (Requirement 31.5).
 */
export interface LookState {
  locked: boolean;
  /**
   * True on frames where the player's own walking moved them (not a glide).
   * GuidedCamera writes it; the flashlight's head bob reads it.
   */
  walking?: boolean;
}

export interface MouseLookOptions {
  /** Reduced_Motion: mouse look is off (Requirement 22.4). */
  reducedMotion: boolean;
}

const CENTRE: MouseLookAngles = { yawDeg: 0, pitchDeg: 0 };

/** Clamps to -1 … 1. NaN counts as the centre (0); ±Infinity as the edge. `+ 0` turns -0 into 0. */
function clampUnit(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.min(1, Math.max(-1, v)) + 0;
}

/**
 * The turn for a pointer position: x × MAX_YAW_DEG and y × MAX_PITCH_DEG,
 * with x and y clamped to -1 … 1, so the result never exceeds ±20° / ±10°.
 * No pointer (outside the Scene, idle, or not moved since the Beat started)
 * or reduced motion: 0, 0, i.e. the viewpoint's own direction.
 */
export function mouseLookAngles(pointer: PointerNdc | null, opts: MouseLookOptions): MouseLookAngles {
  if (pointer === null || opts.reducedMotion) return CENTRE;
  return {
    yawDeg: clampUnit(pointer.x) * MAX_YAW_DEG,
    pitchDeg: clampUnit(pointer.y) * MAX_PITCH_DEG,
  };
}

/**
 * The pointer that should drive mouse look now: the sample, unless there is
 * none or it has not moved for POINTER_IDLE_MS (then null, i.e. centred).
 */
export function activePointer(sample: PointerSample | null, nowMs: number): PointerNdc | null {
  if (sample === null) return null;
  if (!(nowMs - sample.movedAtMs < POINTER_IDLE_MS)) return null;
  return { x: sample.x, y: sample.y };
}

/**
 * Moves the current turn towards `target` by an exponential step for
 * `deltaSec` seconds, so the view follows the pointer smoothly. Never
 * overshoots: the result always lies between `current` and `target`.
 */
export function followLook(current: MouseLookAngles, target: MouseLookAngles, deltaSec: number): MouseLookAngles {
  const dt = Number.isFinite(deltaSec) && deltaSec > 0 ? deltaSec : 0;
  const k = 1 - Math.exp(-LOOK_FOLLOW_RATE_PER_SEC * dt);
  return {
    yawDeg: current.yawDeg + (target.yawDeg - current.yawDeg) * k,
    pitchDeg: current.pitchDeg + (target.pitchDeg - current.pitchDeg) * k,
  };
}
