// Where the encounter's choice plaques hang, in the room frame (ROOM_LAYOUT,
// rooms/costumes.ts). Pure data: no React, no Three.js. Encounter.tsx draws
// the plaques from these numbers, the room costumes keep the space clear, and
// tests/unit/game/viewpoints.test.ts checks the framing.
//
// The plaques are a column of dark slate tablets with brass edges, hung in
// the air left of the wraith, at eye level. The bottom HUD band covers the
// lower part of the screen, so nothing the player must click sits there: the
// lowest plaque's bottom edge stays above the middle of the view from
// ROOM_VIEWPOINT. The boss parchment hangs on the other side of the wraith.

import type { Vec3 } from "@/game/rooms/costume";

/**
 * Plaque colours: weathered slate with the label cut in pale bone. The ink
 * keeps 4.5:1 or more on both slate stops, raw and after ACES
 * (tests/unit/game/toneMapping.test.ts).
 */
export const PLAQUE_SLATE_LIGHT = "#3A3A40";
export const PLAQUE_SLATE_DARK = "#1E1E23";
export const PLAQUE_INK = "#ECE3CF";

/** Size of one plaque, in metres. */
export const PLAQUE_WIDTH = 0.84;
export const PLAQUE_HEIGHT = 0.24;
/** Gap between two plaques in the column. */
export const PLAQUE_GAP = 0.06;
/** Hover scale of a plaque (its hit area and look grow this much). */
export const PLAQUE_HOVER_SCALE = 1.06;

/** Centre of the column, in the room frame: left of the wraith, a little in front of it. */
export const PLAQUE_COLUMN: Vec3 = [-1.5, 1.78, -2.2];

/** Centre (room frame) of plaque `i` of `n`, top to bottom, the column centred on PLAQUE_COLUMN. */
export function plaqueCentre(i: number, n: number): Vec3 {
  const pitch = PLAQUE_HEIGHT + PLAQUE_GAP;
  const top = PLAQUE_COLUMN[1] + ((n - 1) * pitch) / 2;
  return [PLAQUE_COLUMN[0], top - i * pitch, PLAQUE_COLUMN[2]];
}

/** The most plaques the column ever shows: three rewrites and "Back". */
export const MAX_PLAQUES = 4;

/**
 * The box props must leave empty around the column (room frame, metres), so
 * a plaque is never hidden or hard to aim at.
 */
export const ENCOUNTER_KEEP_CLEAR = {
  minX: PLAQUE_COLUMN[0] - PLAQUE_WIDTH / 2 - 0.25,
  maxX: PLAQUE_COLUMN[0] + PLAQUE_WIDTH / 2 + 0.25,
  minZ: PLAQUE_COLUMN[2] - 0.35,
  maxZ: PLAQUE_COLUMN[2] + 0.35,
  minY: plaqueCentre(MAX_PLAQUES - 1, MAX_PLAQUES)[1] - PLAQUE_HEIGHT,
  maxY: plaqueCentre(0, MAX_PLAQUES)[1] + PLAQUE_HEIGHT,
} as const;
