// Front door swing (Requirement 7.1): the pure timing of the door that opens
// at the Arrival and is reused by the Exit. No React, no Three.js, no browser
// APIs. Angles are in radians about the hinge; 0 is closed and DOOR_OPEN_ANGLE
// is fully open (the door swings into the house).
//
// A swing is a tween from the current angle to a target, eased out (fast at
// first, slowing as it settles, like a heavy door drifting open). Its length is
// DOOR_SWING_SEC for a full swing and proportionally less for a partial one, so
// reversing mid-swing never speeds the door up. Under Reduced_Motion every
// swing has length 0: the door is simply shown at its target (a cut).

/** Fully open, in radians (about 83°). */
export const DOOR_OPEN_ANGLE = 1.45;
/** A full closed → open swing, in seconds. */
export const DOOR_SWING_SEC = 3.2;
/** `open: "auto"` waits this long after mount before the door starts to open, in seconds. */
export const DOOR_AUTO_OPEN_DELAY_SEC = 0.9;

/** One swing of the door. */
export interface DoorSwing {
  fromAngle: number;
  toAngle: number;
  /** 0 = a cut to `toAngle`. */
  durationSec: number;
}

function clamp01(x: number): number {
  if (Number.isNaN(x)) return 1;
  return Math.min(1, Math.max(0, x));
}

/** Ease-out (cubic) on 0 … 1; clamps outside that range. */
export function easeOutCubic(t: number): number {
  const k = 1 - clamp01(t);
  return 1 - k * k * k;
}

/** A swing from `currentAngle` to `toAngle`; length 0 under reduced motion or when already there. */
export function startSwing(currentAngle: number, toAngle: number, reducedMotion: boolean): DoorSwing {
  const fraction = Math.abs(toAngle - currentAngle) / DOOR_OPEN_ANGLE;
  const durationSec = reducedMotion || fraction < 1e-6 ? 0 : DOOR_SWING_SEC * Math.min(1, fraction);
  return { fromAngle: currentAngle, toAngle, durationSec };
}

/** The door angle `elapsedSec` into `swing`. At or after the end, exactly `swing.toAngle`. */
export function swingAngleAt(swing: DoorSwing, elapsedSec: number): number {
  if (swing.durationSec <= 0 || elapsedSec >= swing.durationSec) return swing.toAngle;
  const k = easeOutCubic(elapsedSec / swing.durationSec);
  return swing.fromAngle + (swing.toAngle - swing.fromAngle) * k;
}

/**
 * Whether the door should be open now. `true` / `false` are followed as given;
 * `"auto"` opens once `sinceMountSec` reaches DOOR_AUTO_OPEN_DELAY_SEC, or at
 * once under reduced motion (the door is shown already open).
 */
export function wantsOpen(open: boolean | "auto", sinceMountSec: number, reducedMotion: boolean): boolean {
  if (open !== "auto") return open;
  return reducedMotion || sinceMountSec >= DOOR_AUTO_OPEN_DELAY_SEC;
}

/** How open the door is, 0 (closed) … 1 (fully open). Drives the warm light from inside. */
export function openFraction(angle: number): number {
  return clamp01(angle / DOOR_OPEN_ANGLE);
}
