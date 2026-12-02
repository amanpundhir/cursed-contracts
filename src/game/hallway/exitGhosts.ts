// The Exit's Following_Ghosts: where each one drifts and when (Requirements
// 17.1, 17.3, 22.3). Pure: no React, no Three.js, so the paths and the timing
// can be unit tested in node.
//
// Staging (the "entrance" frame of FrontDoor.tsx: façade front at z = 0
// facing +z, the doorway centred at x = 0, the lit entrance hall at z < 0):
// the player backs out of the open front door and down the path
// (EXIT_VIEWPOINT glides from just outside the doorway, z 1.4, to z 5.2, about
// 2.4 s), still facing the house. The ghosts the player let be come down the
// hall after them one by one, float out through the doorway and settle on
// either side of the path between the player and the house: they have
// followed the player out. Banished and skipped bosses never appear (the
// caller passes followingGhostRooms()).
//
// Timeline (seconds since the Exit started; PART_BUDGET.exit is 15):
//   ghost i starts at EXIT_GHOST_FIRST_SEC + i × EXIT_GHOST_STAGGER_SEC deep in
//   the hall, fades in over EXIT_GHOST_FADE_SEC (Ghost's gentle rise), drifts
//   for EXIT_GHOST_DRIFT_SEC along a curve through the middle of the doorway,
//   then floats at its spot. With four ghosts the last one settles at 6.3 s.
//   The door swings shut EXIT_DOOR_CLOSE_DELAY_SEC after that (one creak) and
//   is closed by about 10.3 s, well inside the 15 s.
// Reduced motion: every ghost is at its final spot from the first frame, no
// drift, and the door stays open (no swing).

import { EXIT_VIEWPOINT } from "@/game/camera/viewpoints";
import type { Vec3 } from "@/game/rooms/costume";

/** Exit ghosts are drawn at this scale of the Boss_Ghost (about 1 m tall including the hover). */
export const EXIT_GHOST_SCALE = 0.42;
/** The first ghost leaves the back of the hall this long after the Exit starts. */
export const EXIT_GHOST_FIRST_SEC = 0.6;
/** Each further ghost starts this much later than the one before. */
export const EXIT_GHOST_STAGGER_SEC = 0.9;
/** Length of one ghost's drift from the hall to its spot. */
export const EXIT_GHOST_DRIFT_SEC = 3.0;
/** How long a ghost takes to fade in when it starts (Ghost's gentle rise). */
export const EXIT_GHOST_FADE_SEC = 0.7;
/** The door swings shut this long after the last ghost has settled. */
export const EXIT_DOOR_CLOSE_DELAY_SEC = 0.8;
/** Never earlier than this, so an empty doorway is seen before the door shuts. */
export const EXIT_DOOR_CLOSE_MIN_SEC = 4;
/** Most following ghosts there can be (one per room). */
export const EXIT_GHOST_MAX = 4;

/** Where every ghost starts: deep in the entrance hall (hall floor at y 0.3, back wall at z -3.5). */
export const EXIT_GHOST_START: Vec3 = [0, 0.4, -2.2];
/**
 * The curve's control point, out on the porch. A quadratic curve from the
 * hall to a spot beside the path through this point crosses the doorway
 * (z 0 … -0.3) at |x| ≤ 0.2 and y ≈ 0.5, so even the widest ghost (hem radius
 * 0.55 × 0.42 ≈ 0.23 m, top about 1 m above its origin) clears the 1.15 m
 * wide, 2.2 m tall doorway and the open door leaf (at x ≈ -0.5).
 */
const DOORWAY_CONTROL_Z = 0.9;

/**
 * Final spots (origin of the scaled ghost frame, before the hover height),
 * alternating right / left of the path, the second pair farther out and a
 * little higher. Seen from EXIT_VIEWPOINT they flank the doorway without
 * covering it, so the open (or shutting) door stays readable between them.
 */
const SPOTS: readonly Vec3[] = [
  [0.8, 0.45, 2.6],
  [-0.8, 0.55, 2.2],
  [1.45, 0.7, 3.2],
  [-1.45, 0.75, 3.0],
];

export interface ExitGhostSpot {
  /** Origin of the (scaled) ghost frame: its hem, before the hover height. */
  position: Vec3;
  /** Yaw (radians) that turns the ghost's face (+z) towards the player's final spot. */
  yaw: number;
}

export interface ExitGhostPose extends ExitGhostSpot {
  /** False before the ghost's start time: it is not drawn yet. */
  released: boolean;
  /** True once the ghost has reached its spot. */
  settled: boolean;
}

function clampIndex(index: number): number {
  return Math.max(0, Math.min(EXIT_GHOST_MAX - 1, Math.floor(index)));
}

function yawAt(position: Vec3): number {
  const [cx, , cz] = EXIT_VIEWPOINT.position;
  return Math.atan2(cx - position[0], cz - position[2]);
}

/** Smooth ease in and out on 0 … 1; clamps outside that range. */
function smooth(x: number): number {
  const t = Number.isNaN(x) ? 1 : Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** The final spot for each of `count` Following_Ghosts (at most EXIT_GHOST_MAX). */
export function exitGhostSpots(count: number): ExitGhostSpot[] {
  const n = Math.max(0, Math.min(EXIT_GHOST_MAX, Math.floor(count)));
  return SPOTS.slice(0, n).map((position) => ({ position, yaw: yawAt(position) }));
}

/** When ghost `index` starts (seconds since the Exit started); 0 under reduced motion. */
export function exitGhostStartSec(index: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : EXIT_GHOST_FIRST_SEC + clampIndex(index) * EXIT_GHOST_STAGGER_SEC;
}

/**
 * Ghost `index`'s pose `t` seconds into the Exit: hidden before its start
 * time, then along a quadratic curve from EXIT_GHOST_START through the
 * doorway to its spot (eased in and out), then at its spot. Under reduced
 * motion it is at its spot from t = 0.
 */
export function exitGhostPath(index: number, t: number, reducedMotion: boolean): ExitGhostPose {
  const end = SPOTS[clampIndex(index)];
  const yaw = yawAt(end);
  if (reducedMotion) return { position: end, yaw, released: true, settled: true };

  const start = exitGhostStartSec(index, false);
  const released = t >= start;
  const s = smooth((t - start) / EXIT_GHOST_DRIFT_SEC);
  const control: Vec3 = [0, (EXIT_GHOST_START[1] + end[1]) / 2, DOORWAY_CONTROL_Z];
  const a = (1 - s) * (1 - s);
  const b = 2 * s * (1 - s);
  const c = s * s;
  const position: Vec3 = [
    a * EXIT_GHOST_START[0] + b * control[0] + c * end[0],
    a * EXIT_GHOST_START[1] + b * control[1] + c * end[1],
    a * EXIT_GHOST_START[2] + b * control[2] + c * end[2],
  ];
  return { position, yaw, released, settled: released && s >= 1 };
}

/**
 * When the front door starts to swing shut behind the last ghost (seconds
 * since the Exit started), or null under reduced motion (it stays open).
 */
export function exitDoorCloseSec(count: number, reducedMotion: boolean): number | null {
  if (reducedMotion) return null;
  const n = Math.max(0, Math.min(EXIT_GHOST_MAX, Math.floor(count)));
  if (n === 0) return EXIT_DOOR_CLOSE_MIN_SEC;
  const lastSettled = exitGhostStartSec(n - 1, false) + EXIT_GHOST_DRIFT_SEC;
  return Math.max(EXIT_DOOR_CLOSE_MIN_SEC, lastSettled + EXIT_DOOR_CLOSE_DELAY_SEC);
}
