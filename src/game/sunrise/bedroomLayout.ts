// The sunrise bedroom's layout, in the "bedroom" camera space (Requirement
// 19.1). Pure data: no React, no Three.js. SunriseEnding.tsx builds the room
// from these numbers, and tests/unit/game/viewpoints.test.ts checks that the
// sunrise viewpoints frame the things the player has to see and click.
//
// Frame: origin on the floor at the middle of the room, +y up, the window
// wall at the back (z = BACK_Z), the camera side at the front (z = FRONT_Z).
// From the front, looking at the window:
//
//   back wall:   [bed head + nightstand]  [window + curtains]  [desk + computer]
//   left wall:   the bed runs along it, head at the back
//   floor:       a rug in the middle; a plant beside the desk
//   right wall:  a little sunrise poster
//
// Metres throughout. Vec3 = [x, y, z].

import type { Vec3 } from "@/game/rooms/costume";

/** Inside of the room. */
export const ROOM = {
  halfWidth: 2.2,
  backZ: -2.2,
  frontZ: 2.6,
  height: 2.6,
} as const;

/** The window opening in the back wall (centre, size). */
export const WINDOW = {
  centre: [0, 1.45, ROOM.backZ] as Vec3,
  width: 1.3,
  height: 1.2,
} as const;

/**
 * The two curtains. Closed, they meet in the middle of the window (a little
 * overlap) and hang a bit wider and lower than the opening. Open, each is
 * bunched (scaled to `openScale` of its width) just outside the window edge.
 */
export const CURTAINS = {
  /** z of the curtain planes, just in front of the back wall. */
  z: ROOM.backZ + 0.08,
  width: 0.78,
  top: 2.2,
  bottom: 0.72,
  /** Centre x of the left curtain when closed (the right one is mirrored about the window centre). */
  closedOffset: -0.36,
  /** Centre x of the left curtain when open. */
  openOffset: -0.86,
  openScale: 0.42,
} as const;

/** The bed against the left wall, head at the back. */
export const BED = {
  centre: [-1.55, 0, -1.15] as Vec3,
  width: 1.15,
  length: 2.0,
  /** Top of the mattress. */
  top: 0.55,
} as const;

/** The nightstand beside the bed head, and the alarm clock on it. */
export const NIGHTSTAND = {
  centre: [-0.68, 0, -1.92] as Vec3,
  size: [0.44, 0.52, 0.4] as Vec3,
} as const;
/** Centre of the alarm clock's face (it faces the front of the room). */
export const CLOCK_FACE: Vec3 = [-0.68, 0.66, -1.84];

/** The desk against the back wall, right of the window. */
export const DESK = {
  centre: [1.62, 0, -1.9] as Vec3,
  size: [1.0, 0.74, 0.6] as Vec3,
} as const;

/** The monitor's screen (faces +z, towards the room). */
export const SCREEN = {
  centre: [1.66, 1.12, -1.96] as Vec3,
  width: 0.56,
  height: 0.35,
} as const;

/** The two "[YES]" plaques on the screen, relative to the screen centre (x, y), and their size. */
export const YES_PLAQUES = {
  offsets: [
    [-0.12, -0.07],
    [0.12, -0.07],
  ] as const,
  width: 0.19,
  height: 0.075,
} as const;

/** The coffee mug on the front-left corner of the desk (base centre). */
export const MUG: Vec3 = [1.26, DESK.size[1], -1.72];

/** Faint decorative ghost silhouettes in the dim corners (not tied to any finding). */
export const SILHOUETTE_SPOTS: readonly Vec3[] = [
  [-1.85, 1.9, -1.85], // back-left corner, above the bed head
  [1.9, 1.95, -1.85], // back-right corner, above the desk
  [-1.2, 1.05, -1.1], // hovering just above the blanket
  [1.5, 0.35, -1.75], // peeking out from under the desk
];

/** The plant pot beside the desk (base centre). */
export const PLANT: Vec3 = [1.95, 0, -1.25];
