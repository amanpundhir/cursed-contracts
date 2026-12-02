// The Hallway's layout: corridor size, one door slot per room, the wall places
// for level.hallwayFindings, and the spots where Following_Ghosts float
// (Requirements 8.1, 8.4–8.6, 15.5). Pure: no React, no Three.js, so the layout
// and the assignments can be unit tested in node.
//
// Hallway frame ("hallway" space, see camera/viewpoints.ts): origin on the
// floor at the centre line of the corridor, +y up. The player stands at the
// near end (HALLWAY_VIEWPOINT: camera at z 3, looking down the corridor
// towards -z). Side walls at x = ±halfWidth, the far end wall at z = farZ, the
// wall behind the player at z = nearZ (behind the entry point at z 4.5).
//
// Doors and wall places alternate along each side wall like a chequerboard:
//
//   z:      -0.2/-0.4   -2.0     -3.6     -5.2     -7 (end wall)
//   left:   door 0      text 1   door 2   text 4
//   right:  text 0      door 1   text 3   door 3
//   end:                                           text 2
//
// so every door has free wall on both sides, and the first wall place (the
// most readable one, nearest the camera) sits opposite the first door.

import type { RoomMonsterType } from "@/lib/types";
import type { BossChoice, RoomStatus } from "@/game/state/playthrough";
import type { Vec3, WalkObstacle } from "@/game/rooms/costume";

export { assignWallPlaces } from "@/game/rooms/wallPlaces";

export const HALLWAY_LAYOUT = {
  /** Half the corridor width: side walls at x = ±halfWidth. */
  halfWidth: 2,
  height: 3.2,
  /** The wall behind the player (behind the camera entry at z 4.5). */
  nearZ: 5.5,
  /** The far end wall. */
  farZ: -7,
} as const;

/** Most rooms a Level can have, so the most doors the hallway needs. */
export const HALLWAY_DOOR_SLOT_COUNT = 4;

/** Door leaf and frame sizes, in metres (Door.tsx draws them). */
export const DOOR_LEAF_WIDTH = 1.0;
export const DOOR_LEAF_HEIGHT = 2.2;
export const DOOR_FRAME_THICKNESS = 0.1;
/** Full width of a door including its frame. */
export const DOOR_OUTER_WIDTH = DOOR_LEAF_WIDTH + DOOR_FRAME_THICKNESS * 2;
/** Engraved brass nameplate above each door. */
export const DOOR_PLAQUE_WIDTH = 0.74;
export const DOOR_PLAQUE_HEIGHT = 0.17;
/** Centre height of the nameplate: on the wall just above the door's cornice (top at 2.46 m). */
export const DOOR_PLAQUE_Y = DOOR_LEAF_HEIGHT + 0.36;

/**
 * Nameplate colours. The darker brass stop keeps the engraved ink at 4.5:1 or
 * more, raw and after ACES (tests/unit/game/toneMapping.test.ts).
 */
export const NAMEPLATE_BRASS_LIGHT = "#B89B63";
export const NAMEPLATE_BRASS_DARK = "#A3874F";
export const NAMEPLATE_INK = "#1C1309";

/**
 * The words engraved on each door's brass nameplate. Always the monster's
 * name, so the plate is a text cue as well as the mist colour (Requirement 20.6).
 */
export const DOOR_NAMEPLATES: Readonly<Record<RoomMonsterType, string>> = {
  Vampire: "VAMPIRE WING",
  Zombie: "ZOMBIE CELLAR",
  Phantom: "PHANTOM GALLERY",
  Mummy: "MUMMY CRYPT",
  Werewolf: "WEREWOLF ARCHIVE",
};

/** The grandfather clock against the end wall, right of the end notice (the model is 0.63 m wide, 0.43 m deep). */
export const HALLWAY_CLOCK_POSITION: Vec3 = [1.08, 0, -6.79];

/** The props the player walks around in the hallway (camera/walk.ts): the grandfather clock. */
export const HALLWAY_OBSTACLES: readonly WalkObstacle[] = [
  {
    minX: HALLWAY_CLOCK_POSITION[0] - 0.33,
    maxX: HALLWAY_CLOCK_POSITION[0] + 0.33,
    minZ: HALLWAY_LAYOUT.farZ,
    maxZ: HALLWAY_CLOCK_POSITION[2] + 0.25,
  },
];

/** A wall sconce: on a side wall, high above a notice, so it never covers a door or text. */
export interface HallwaySconce {
  side: "left" | "right";
  /** Mounting point on the wall surface (bottom of the back plate). */
  position: Vec3;
  /** Yaw that turns the model's +z out of its wall into the corridor. */
  yaw: number;
}

/** Sconce mounting height: the back plate spans about 2.35–2.67 m, above every notice (top 2.25 m) and below the cornice. */
export const SCONCE_Y = 2.35;

/** Wall clause sizes, in metres. */
const SIDE_PLACE_WIDTH = 1.6;
const END_PLACE_WIDTH = 2.0;
const END_PLACE_X = -0.78;
const PLACE_HEIGHT = 1.3;
const PLACE_Y = 1.6;
/** Distance of a wall plane (door or text) in front of its wall, so it never z-fights the wall. */
export const HALLWAY_WALL_INSET = 0.03;

export type HallwayWallSide = "left" | "right" | "end";

/** One spot on a wall, facing into the corridor. */
export interface HallwaySpot {
  side: HallwayWallSide;
  /** Centre of the spot in the hallway frame (for a door: the bottom centre of the doorway). */
  position: Vec3;
  /** Euler rotation (radians) that turns a local +z normal into the corridor. */
  rotation: Vec3;
}

export interface HallwayWallPlace extends HallwaySpot {
  width: number;
  height: number;
}

export interface HallwayDoorSlot extends HallwaySpot {
  /**
   * Which edge of the leaf carries the hinge, in the door's local frame (+1 =
   * local +x). Always the edge farther from the camera, so the ajar leaf
   * opens towards the player and its coloured gap faces the camera.
   */
  hingeSide: 1 | -1;
}

/** A plane's normal is +z; yaw +π/2 turns it to +x (into the corridor from the left wall). */
const LEFT_YAW = Math.PI / 2;
const RIGHT_YAW = -Math.PI / 2;

function sideSpot(side: "left" | "right", y: number, z: number): HallwaySpot {
  const x = (side === "left" ? -1 : 1) * (HALLWAY_LAYOUT.halfWidth - HALLWAY_WALL_INSET);
  return { side, position: [x, y, z], rotation: [0, side === "left" ? LEFT_YAW : RIGHT_YAW, 0] };
}

/**
 * Door slots in level.rooms order: left, right, left, right, from near to far.
 * Local +x maps to world -z on the left wall and to world +z on the right
 * wall, so the far edge (the hinge) is local +x on the left and -x on the right.
 */
const DOOR_SLOTS: readonly HallwayDoorSlot[] = [
  { ...sideSpot("left", 0, -0.4), hingeSide: 1 },
  { ...sideSpot("right", 0, -2.0), hingeSide: -1 },
  { ...sideSpot("left", 0, -3.6), hingeSide: 1 },
  { ...sideSpot("right", 0, -5.2), hingeSide: -1 },
];

/** Wall places, in display order (most readable first; the last one carries the overflow note). */
const WALL_PLACES: readonly HallwayWallPlace[] = [
  { ...sideSpot("right", PLACE_Y, -0.2), width: SIDE_PLACE_WIDTH, height: PLACE_HEIGHT },
  { ...sideSpot("left", PLACE_Y, -2.0), width: SIDE_PLACE_WIDTH, height: PLACE_HEIGHT },
  {
    // Left of centre: the grandfather clock stands to its right (HALLWAY_CLOCK_POSITION).
    side: "end",
    position: [END_PLACE_X, PLACE_Y + 0.1, HALLWAY_LAYOUT.farZ + HALLWAY_WALL_INSET],
    rotation: [0, 0, 0],
    width: END_PLACE_WIDTH,
    height: PLACE_HEIGHT + 0.3,
  },
  { ...sideSpot("right", PLACE_Y, -3.6), width: SIDE_PLACE_WIDTH, height: PLACE_HEIGHT },
  { ...sideSpot("left", PLACE_Y, -5.2), width: SIDE_PLACE_WIDTH, height: PLACE_HEIGHT },
];

/** Number of wall places in the hallway. */
export const HALLWAY_WALL_PLACE_COUNT = WALL_PLACES.length;

/**
 * Three sconces: one by the spawn, then one above each of two notices further
 * down, alternating walls. The far end stays dark around the clock.
 */
const SCONCES: readonly HallwaySconce[] = (
  [
    ["right", 1.7],
    ["left", -2.0],
    ["right", -3.6],
  ] as const
).map(([side, z]) => {
  const spot = sideSpot(side, SCONCE_Y, z);
  const x = (side === "left" ? -1 : 1) * HALLWAY_LAYOUT.halfWidth;
  return { side, position: [x, SCONCE_Y, z] as Vec3, yaw: spot.rotation[1] };
});

/** The corridor's wall sconces. */
export function hallwaySconces(): HallwaySconce[] {
  return [...SCONCES];
}

/** The door slot for each of `roomCount` rooms, in level.rooms order (at most HALLWAY_DOOR_SLOT_COUNT). */
export function hallwayDoorSlots(roomCount: number): HallwayDoorSlot[] {
  return DOOR_SLOTS.slice(0, Math.max(0, Math.min(HALLWAY_DOOR_SLOT_COUNT, Math.floor(roomCount))));
}

/** The hallway's wall places for wall clauses, in display order. */
export function hallwayWallPlaces(): HallwayWallPlace[] {
  return [...WALL_PLACES];
}

/**
 * A door glows (and can be clicked) only while its room is not visited; once
 * the room is finished or skipped the door is shut and unlit (Requirement 8.4).
 */
export function isDoorOpen(status: RoomStatus | undefined): boolean {
  return status === "not-visited";
}

/**
 * The rooms whose boss the player let be in this playthrough, in room order:
 * the Following_Ghosts (Requirement 8.6). Only real rooms count.
 */
export function followingGhostRooms(
  choices: Readonly<Record<number, BossChoice>>,
  roomCount: number,
): number[] {
  return Object.entries(choices)
    .filter(([, choice]) => choice.kind === "let-it-be")
    .map(([key]) => Number(key))
    .filter((i) => Number.isInteger(i) && i >= 0 && i < roomCount)
    .sort((a, b) => a - b);
}

/** Following ghosts are drawn at this scale of the Boss_Ghost (about 0.85 m tall). */
export const FOLLOWING_GHOST_SCALE = 0.32;

export interface FollowingGhostSpot {
  /** Origin of the (scaled) ghost frame: its hem, before the hover height. */
  position: Vec3;
  /** Yaw (radians) that turns the ghost's face (+z) towards the camera. */
  yaw: number;
}

/** Where the hallway camera stands (HALLWAY_VIEWPOINT.position), for facing the ghosts at it. */
const CAMERA_XZ: readonly [number, number] = [0, 3];

/**
 * "Floating behind the camera" (Requirement 8.6), drawn so it can be seen.
 * The hallway camera looks straight down the corridor with a 60° view, so a
 * point even a few centimetres behind the lens (z > 3) can never be on screen.
 * The ghosts therefore hover at the player's shoulders instead: low in the
 * bottom corners of the view, 1.4–2.1 m from the lens, partly cut off by the
 * frame edge, so they read as something trailing right behind you that you
 * catch out of the corner of your eye. They alternate right / left; the second
 * pair sits a little farther out and higher. Each one turns to look at the player.
 */
const GHOST_SPOTS: readonly Vec3[] = [
  [1.05, 0.4, 1.6],
  [-1.05, 0.4, 1.6],
  [1.45, 0.6, 0.9],
  [-1.45, 0.6, 0.9],
];

/** The spot for each of `count` Following_Ghosts (at most four, one per room). */
export function followingGhostSpots(count: number): FollowingGhostSpot[] {
  return GHOST_SPOTS.slice(0, Math.max(0, Math.min(GHOST_SPOTS.length, Math.floor(count)))).map((position) => ({
    position,
    yaw: Math.atan2(CAMERA_XZ[0] - position[0], CAMERA_XZ[1] - position[2]),
  }));
}
