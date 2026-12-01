// Wall places for the Room_Shell's wall clauses (Requirements 12.1, 15.1, 15.5).
// Pure: no React, no Three.js, so the layout and the clause assignment can be
// unit tested in node.
//
// Layout (room frame, see RoomLayout): three places on each side wall, facing
// into the room, centred in the wall-text band and set just in front of the
// wall (inside wallTextDepth). Order is near-to-far along the left wall, then
// near-to-far along the right wall, so the last place (which carries the
// overflow note) is the right-hand place nearest the ghost, in plain view.

import { overflowNote } from "@/game/logic/layoutClause";
import type { RoomLayout, Vec3 } from "@/game/rooms/costume";

/** Number of wall places in every room (Requirement 12.1: at least six). */
export const ROOM_WALL_PLACE_COUNT = 6;

const PLACES_PER_SIDE = ROOM_WALL_PLACE_COUNT / 2;
/** Plane size in metres. */
export const WALL_PLACE_WIDTH = 2.2;
const WALL_PLACE_MAX_HEIGHT = 1.5;
/** Distance of a wall plane in front of its wall, so it never z-fights the wall. */
export const WALL_PLACE_INSET = 0.03;
/** Free wall left at the back corner and near the entrance (the entrance wall is busier). */
const BACK_GAP = 0.6;
const FRONT_GAP = 1.6;

export type WallSide = "left" | "right";

export interface WallPlace {
  side: WallSide;
  /** Centre of the plane in the room frame. */
  position: Vec3;
  /** Euler rotation (radians) that turns the plane's +z normal into the room. */
  rotation: Vec3;
  width: number;
  height: number;
}

/** The room's wall places, in display order (left wall near→far, then right wall near→far). */
export function roomWallPlaces(layout: RoomLayout): WallPlace[] {
  const height = Math.min(WALL_PLACE_MAX_HEIGHT, layout.wallTextMaxY - layout.wallTextMinY);
  const y = (layout.wallTextMinY + layout.wallTextMaxY) / 2;
  const usable = layout.depth - BACK_GAP - FRONT_GAP;
  const pitch = usable / PLACES_PER_SIDE;
  const width = Math.min(WALL_PLACE_WIDTH, pitch - 0.2);
  // Near (entrance, +z) to far (back wall, -z).
  const zs = Array.from(
    { length: PLACES_PER_SIDE },
    (_, i) => layout.depth / 2 - FRONT_GAP - pitch * (i + 0.5),
  );
  const halfW = layout.width / 2;
  const sides: { side: WallSide; x: number; yaw: number }[] = [
    // A plane's normal is +z; yaw +π/2 turns it to +x (into the room from the left wall).
    { side: "left", x: -halfW + WALL_PLACE_INSET, yaw: Math.PI / 2 },
    { side: "right", x: halfW - WALL_PLACE_INSET, yaw: -Math.PI / 2 },
  ];
  return sides.flatMap(({ side, x, yaw }) =>
    zs.map((z) => ({
      side,
      position: [x, y, z] as const,
      rotation: [0, yaw, 0] as const,
      width,
      height,
    })),
  );
}

export interface WallAssignment<F, P> {
  place: P;
  finding: F;
  /** overflowNote(k) on the last place when k clauses did not fit; otherwise absent. */
  note?: string;
}

/**
 * Puts wall clauses on wall places in order (Requirement 15.1). When there are
 * more clauses than places, every place still shows a clause and the last
 * place also carries the note "+{k} more in Read the walls", where k is the
 * number of clauses not shown (Requirement 15.5: "as many Wall_Clauses as
 * there are wall places, followed by a wall note"). Unused places get nothing.
 */
export function assignWallPlaces<F, P>(
  wallFindings: readonly F[],
  places: readonly P[],
): WallAssignment<F, P>[] {
  const shown = Math.min(wallFindings.length, places.length);
  const hidden = wallFindings.length - shown;
  return Array.from({ length: shown }, (_, i) => {
    const entry: WallAssignment<F, P> = { place: places[i], finding: wallFindings[i] };
    if (hidden > 0 && i === shown - 1) entry.note = overflowNote(hidden);
    return entry;
  });
}
