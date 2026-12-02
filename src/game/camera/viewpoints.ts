// Fixed camera viewpoints for every Beat and Room, and the pure glide plan
// between them (Requirements 9.1, 9.3, 22.3). Pure data and functions: no
// React, no Three.js, no browser APIs. Plain [x, y, z] tuples in metres.
//
// Spaces. Each place is drawn in its own local frame, one at a time: a Room is
// drawn at the room origin (ROOM_LAYOUT frame), and the hallway, front door and
// bedroom will each have their own frame too. So two viewpoints are only
// "connected" when they share a `space`:
// - Same space (bedroomDim → bedroomLit → computer): the camera glides in a
//   straight line from where it is now to the new viewpoint.
// - New space (hallway → room, room → hallway, …): the new place appears in the
//   same frame as the camera cuts to the start of that viewpoint's fixed path
//   (`entry`), then glides along it. Because the whole world swaps in that
//   frame, the cut is never seen as a jump, and the camera never passes
//   through a wall. A viewpoint without `entry` is simply cut to.
// - Reduced motion: always a cut to the viewpoint, no glide (Requirement 22.3).
//
// Glides are straight lines. Every `entry` → viewpoint segment below is chosen
// so that line stays inside its space and above the props (see ROOM_VIEWPOINT).

import type { Vec3 } from "@/game/rooms/costume";
import { PART_BUDGET } from "@/game/logic/scriptedTime";
import type { PlaythroughState } from "@/game/state/playthrough";

export type { Vec3 } from "@/game/rooms/costume";

/** Which local frame a viewpoint lives in. Only viewpoints in the same space glide into each other. */
export type CameraSpace = "entrance" | "hallway" | "room" | "bedroom";

/** Where the camera stands and the point it looks at. */
export interface CameraSpot {
  position: Vec3;
  target: Vec3;
}

/** A fixed viewpoint: a spot, its space, an optional field of view and an optional path start. */
export interface Viewpoint extends CameraSpot {
  space: CameraSpace;
  /** Vertical field of view in degrees. Default DEFAULT_FOV. */
  fov?: number;
  /**
   * Start of this viewpoint's fixed path when arriving from another space.
   * The camera cuts here (as the new place appears) and glides to the viewpoint.
   */
  entry?: CameraSpot;
}

/** A fully resolved camera pose (what the GuidedCamera applies each frame, before mouse look). */
export interface CameraPose extends CameraSpot {
  fov: number;
}

/** The Scene's field of view, in degrees (vertical). */
export const DEFAULT_FOV = 60;

/** Glide speed along a path, in metres per second. */
export const GLIDE_SPEED_MPS = 1.6;
/** Shortest glide, in seconds, so even a small step reads as movement. */
export const GLIDE_MIN_SEC = 0.8;
/** Longest glide, in seconds (Requirement 9.3: at most 3 s). */
export const GLIDE_MAX_SEC = PART_BUDGET.glide;
/** A change of the look point counts this much (per metre) towards the glide length. */
const TARGET_WEIGHT = 0.5;
/** Below this length (metres) two poses count as the same: no glide. */
const SAME_POSE_EPSILON = 1e-3;

// ── Haunted house ──────────────────────────────────────────────────

/**
 * Arrival: outside the front door, looking at it. The FrontDoor
 * (hallway/FrontDoor.tsx) is centred at the "entrance" origin, its façade in
 * the plane z = 0 facing +z. First beat of the run, so it has no entry path
 * (the camera starts here).
 */
export const ARRIVAL_VIEWPOINT: Viewpoint = {
  space: "entrance",
  position: [0, 1.6, 6],
  target: [0, 1.5, 0],
};

/**
 * Hallway: standing at the near end of the corridor, looking down it (-z).
 * The corridor (hallway/hallwayPlaces.ts) runs from z 5.5 to z -7, so the
 * entry point is inside it. Every door slot, the first three wall places and
 * the Following_Ghost spots are framed from here (fov 60, aspect ≈ 1.85),
 * checked by tests/unit/game/hallwayPlaces.test.ts.
 * Entry: one and a half metres back, so arriving (from the front door or back
 * from a room) is a short step into the corridor (about 0.9 s).
 */
export const HALLWAY_VIEWPOINT: Viewpoint = {
  space: "hallway",
  position: [0, 1.6, 3],
  target: [0, 1.4, -6],
  entry: { position: [0, 1.6, 4.5], target: [0, 1.4, -6] },
};

/**
 * Room (every room slot): the encounter viewpoint, in the ROOM_LAYOUT frame.
 * Rooms are drawn one at a time at the room origin, so every slot uses this
 * one viewpoint.
 *
 * One close viewpoint for the whole room. The camera enters at the doorway
 * (`entry`, the wide view of the room) and glides in over about 2.7 s, while
 * the ghost rises (3 s), so it arrives face to face as the choice appears.
 * It does not move again in the room, so the plaques never slide under the
 * pointer while the player chooses.
 *
 * Framing (fov 60, game canvas aspect ≈ 1.85), checked by
 * tests/unit/game/viewpoints.test.ts. Normalised screen x / y, -1 … 1:
 * - ghost mouth (0, 1.87, -2.63): 3.0 m away, at about (-0.06, 0.30); the
 *   ghost spans y -0.47 (hem) … 0.63 (top of the head).
 * - parchment (x 0.85 … 2.35, y 1.03 … 1.98, z -2.0): x 0.26 … 0.85.
 * - choice plaques (z -1.7, y 0.65 … 0.95): the two main plaques span
 *   x -0.65 … 0.49; the widest menu (3 rewrites + Back, x ±1.78) -0.84 … 0.68.
 * Before this (camera at z 4.2) the mouth was 6.8 m away; from here the
 * Vampire's 17 cm fangs are about 2.3 times taller on screen than they would
 * be from there.
 *
 * Path: entry (0, 1.7, 4.6), 0.4 m inside the entrance wall, to (0.3, 1.75,
 * 0.35). The straight line stays at y 1.70 … 1.75 and |x| ≤ 0.3, above every
 * Vampire prop (table candelabra flames y ≈ 1.13) and well below the
 * chandelier (y 3.0). Room costumes must keep this corridor (|x| ≤ 0.6,
 * y 1.5 … 2.0, z 0.2 … 4.7) free of props.
 */
export const ROOM_VIEWPOINT: Viewpoint = {
  space: "room",
  position: [0.3, 1.75, 0.35],
  target: [0.2, 1.38, -2.5],
  entry: { position: [0, 1.7, 4.6], target: [0, 1.35, -2.5] },
};

/**
 * Exit: leaving the house. In the same "entrance" frame as the Arrival
 * (FrontDoor.tsx). The camera cuts to the entry, on the porch steps just
 * outside the open door and looking into the lit hall, then backs out down
 * the path (3.8 m, about 2.4 s) while turning to face the whole doorway. The
 * Following_Ghosts come down the hall after it, out of the door and settle
 * either side of the path (hallway/exitGhosts.ts), so from here the player
 * looks back at the house with the ghosts they let be trailing them.
 * The ghosts' spots and the doorway are framed from here (fov 60, aspect
 * ≈ 1.85), checked by tests/unit/game/exitGhosts.test.ts.
 */
export const EXIT_VIEWPOINT: Viewpoint = {
  space: "entrance",
  position: [0, 1.65, 5.2],
  target: [0, 1.35, 0],
  entry: { position: [0, 1.6, 1.4], target: [0, 1.5, -2] },
};

// ── Sunrise ────────────────────────────────────────────────────────
// The bedroom frame (sunrise/bedroomLayout.ts): origin on the floor in the
// middle of the room, the window and curtains on the back wall (z -2.2), the
// bed along the left wall with its head at the back, the nightstand and alarm
// clock beside the bed head, the desk with the computer and the mug right of
// the window. All three share the "bedroom" space, so the camera glides
// between them (or cuts, under reduced motion). Framing checked by
// tests/unit/game/viewpoints.test.ts.

/**
 * The dim room on waking: a seated view from the middle of the room that takes
 * in the whole back wall (bed, nightstand and clock, curtains, desk) and the
 * ghost silhouettes in the corners. First sunrise beat: no entry path.
 */
export const BEDROOM_DIM_VIEWPOINT: Viewpoint = {
  space: "bedroom",
  position: [0.15, 1.35, 0.9],
  target: [0.1, 1.2, -2.2],
};

/** Curtains open: standing up, a short step towards the bright window (about 0.8 s). */
export const BEDROOM_LIT_VIEWPOINT: Viewpoint = {
  space: "bedroom",
  position: [0.15, 1.5, 0.6],
  target: [0.15, 1.45, -2.2],
};

/**
 * At the desk, about 0.8 m from the monitor, looking slightly down at it
 * ("Approve this contract?" and the two [YES] plaques). The glide from the lit
 * view crosses the open middle of the room above the rug (about 1.5 s).
 */
export const COMPUTER_VIEWPOINT: Viewpoint = {
  space: "bedroom",
  position: [1.62, 1.28, -1.2],
  target: [1.64, 1.06, -2.1],
};

/**
 * The fixed viewpoint for the current Beat (and Room). Every room slot shares
 * ROOM_VIEWPOINT (rooms are drawn one at a time at the room origin), and one
 * viewpoint serves the whole encounter, so the encounter phase does not
 * matter here.
 */
export function viewpointFor(state: PlaythroughState): Viewpoint {
  switch (state.beat) {
    case "arrival":
      return ARRIVAL_VIEWPOINT;
    case "hallway":
      return HALLWAY_VIEWPOINT;
    case "room":
      return ROOM_VIEWPOINT;
    case "exit":
      return EXIT_VIEWPOINT;
    case "bedroomDim":
      return BEDROOM_DIM_VIEWPOINT;
    case "bedroomLit":
      return BEDROOM_LIT_VIEWPOINT;
    case "computer":
      return COMPUTER_VIEWPOINT;
  }
}

// ── Glide plan ─────────────────────────────────────────────────────

/** The resolved pose of a viewpoint (default field of view filled in). */
export function poseOf(viewpoint: Viewpoint): CameraPose {
  return { position: viewpoint.position, target: viewpoint.target, fov: viewpoint.fov ?? DEFAULT_FOV };
}

/** Where the camera is coming from: the viewpoint it was heading to, and its pose right now. */
export interface GlideOrigin {
  viewpoint: Viewpoint;
  pose: CameraPose;
}

/** One camera move: from `start` to `end` over `durationSec` (0 = a cut to `end`). */
export interface GlidePlan {
  start: CameraPose;
  end: CameraPose;
  durationSec: number;
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/**
 * Glide length for a move between two poses: proportional to the distance at
 * GLIDE_SPEED_MPS, at least GLIDE_MIN_SEC and at most GLIDE_MAX_SEC (3 s).
 * 0 when the poses are the same.
 */
export function glideDurationSec(start: CameraPose, end: CameraPose): number {
  const length = Math.max(
    distance(start.position, end.position),
    TARGET_WEIGHT * distance(start.target, end.target),
  );
  const fovChange = Math.abs(start.fov - end.fov);
  if (length < SAME_POSE_EPSILON && fovChange < SAME_POSE_EPSILON) return 0;
  return Math.min(GLIDE_MAX_SEC, Math.max(GLIDE_MIN_SEC, length / GLIDE_SPEED_MPS));
}

/**
 * Plans the move to `next`:
 * - no origin (first frame) or reduced motion: a cut (Requirement 22.3);
 * - same space: a glide from the current pose;
 * - new space: a cut to `next.entry`, then a glide along the path (or a cut
 *   to `next` when it has no entry).
 */
export function planGlide(origin: GlideOrigin | null, next: Viewpoint, reducedMotion: boolean): GlidePlan {
  const end = poseOf(next);
  const cut: GlidePlan = { start: end, end, durationSec: 0 };
  if (origin === null || reducedMotion) return cut;

  let start: CameraPose;
  if (origin.viewpoint.space === next.space) start = origin.pose;
  else if (next.entry) start = { position: next.entry.position, target: next.entry.target, fov: end.fov };
  else return cut;

  const durationSec = glideDurationSec(start, end);
  return durationSec === 0 ? cut : { start, end, durationSec };
}

/** Ease-in-out (cubic) on 0 … 1; clamps outside that range. */
export function easeInOut(t: number): number {
  const x = Number.isNaN(t) ? 1 : Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function lerpVec3(a: Vec3, b: Vec3, k: number): Vec3 {
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

/** The pose `elapsedSec` into `plan` (eased). At or after the end, exactly `plan.end`. */
export function poseAt(plan: GlidePlan, elapsedSec: number): CameraPose {
  if (plan.durationSec <= 0 || elapsedSec >= plan.durationSec) return plan.end;
  const k = easeInOut(elapsedSec / plan.durationSec);
  return {
    position: lerpVec3(plan.start.position, plan.end.position, k),
    target: lerpVec3(plan.start.target, plan.end.target, k),
    fov: lerp(plan.start.fov, plan.end.fov, k),
  };
}
