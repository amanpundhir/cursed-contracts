// Where the Flashlight points, in the game canvas's normalised device
// coordinates (Requirement 10.2). Pure: no React, no Three.js.
//
// The flashlight uses the same pointer and the same idle rules as Mouse_Look
// (camera/mouseLook.ts): the pointer is forgotten at each new viewpoint and
// when it leaves the canvas, and it counts as idle after POINTER_IDLE_MS
// without moving. In all those cases the beam points at the centre of the view.
// While Pointer Lock holds the cursor (Requirement 31.7) the beam points
// straight down the view, where the crosshair is.

import { activePointer, type PointerNdc, type PointerSample } from "@/game/camera/mouseLook";

/** The centre of the view. */
export const AIM_CENTRE: Readonly<PointerNdc> = { x: 0, y: 0 };

/** How quickly the beam follows the pointer: the remaining distance shrinks by e^(-rate·seconds). */
export const AIM_FOLLOW_RATE_PER_SEC = 14;

function clampUnit(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.min(1, Math.max(-1, v)) + 0;
}

/**
 * The point the beam should aim at now: the pointer (clamped to the canvas,
 * NaN counts as the centre), or the centre when there is no pointer, it is
 * outside the canvas, it has been idle, or the pointer is locked (`locked`).
 */
export function flashlightAimNdc(sample: PointerSample | null, nowMs: number, locked = false): PointerNdc {
  if (locked) return { ...AIM_CENTRE };
  const pointer = activePointer(sample, nowMs);
  if (pointer === null) return { ...AIM_CENTRE };
  return { x: clampUnit(pointer.x), y: clampUnit(pointer.y) };
}

/**
 * Moves the beam from `current` towards `target` for `deltaSec` seconds, like
 * a torch in a hand. Never overshoots. `snap` (reduced motion) jumps straight
 * to the target: the beam then follows the pointer exactly, with no easing.
 */
export function followAim(current: PointerNdc, target: PointerNdc, deltaSec: number, snap: boolean): PointerNdc {
  if (snap) return { x: target.x, y: target.y };
  const dt = Number.isFinite(deltaSec) && deltaSec > 0 ? deltaSec : 0;
  const k = 1 - Math.exp(-AIM_FOLLOW_RATE_PER_SEC * dt);
  return {
    x: current.x + (target.x - current.x) * k,
    y: current.y + (target.y - current.y) * k,
  };
}
