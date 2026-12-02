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
/** The most rewrite plaques the rewrite column ever shows. */
export const MAX_REWRITE_PLAQUES = MAX_PLAQUES - 1;

/**
 * Rewrite plaques ("Banish it" open): larger slates that carry the rewrite
 * title and a 2–3 line preview of its text. The size is capped by the room props: the chairs below the column, the Zombie's hanging lamp above it, the Werewolf lectern on its left and the moonlight shaft on its right. The column is centred on
 * REWRITE_COLUMN and stays left of the wraith's face and above the bottom
 * HUD band (tests/unit/game/viewpoints.test.ts). "Back" keeps the small size.
 */
export const REWRITE_PLAQUE_WIDTH = 1.39;
export const REWRITE_PLAQUE_HEIGHT = 0.43;
export const REWRITE_PLAQUE_GAP = 0.04;
export const REWRITE_COLUMN: Vec3 = [-1.4, 2.045, -2.2];

/** One plaque of the rewrite column: its centre (room frame) and size. */
export interface PlaqueSlot {
  centre: Vec3;
  width: number;
  height: number;
}

/**
 * The rewrite column, top to bottom: `rewriteCount` large rewrite plaques
 * (clamped to 0…MAX_REWRITE_PLAQUES), then the small "Back" plaque.
 */
export function rewriteMenuSlots(rewriteCount: number): PlaqueSlot[] {
  const n = Math.max(0, Math.min(MAX_REWRITE_PLAQUES, Math.floor(rewriteCount)));
  const sizes = [
    ...Array.from({ length: n }, () => ({ width: REWRITE_PLAQUE_WIDTH, height: REWRITE_PLAQUE_HEIGHT })),
    { width: PLAQUE_WIDTH, height: PLAQUE_HEIGHT },
  ];
  const total = sizes.reduce((sum, s) => sum + s.height, 0) + REWRITE_PLAQUE_GAP * (sizes.length - 1);
  let top = REWRITE_COLUMN[1] + total / 2;
  return sizes.map((size) => {
    const centre: Vec3 = [REWRITE_COLUMN[0], top - size.height / 2, REWRITE_COLUMN[2]];
    top -= size.height + REWRITE_PLAQUE_GAP;
    return { centre, ...size };
  });
}

const FULL_REWRITE_MENU = rewriteMenuSlots(MAX_REWRITE_PLAQUES);
const LOWEST_REWRITE_SLOT = FULL_REWRITE_MENU[FULL_REWRITE_MENU.length - 1];
/** Empty space kept above and below the rewrite column (the same 0.12 m as the main column). */
const REWRITE_KEEP_CLEAR_MARGIN = PLAQUE_HEIGHT / 2;
/** Empty space kept left and right of the rewrite column. */
const REWRITE_KEEP_CLEAR_SIDE = 0.08;

/**
 * The box props must leave empty around both columns (room frame, metres),
 * so a plaque is never hidden or hard to aim at.
 */
export const ENCOUNTER_KEEP_CLEAR = {
  minX: Math.min(PLAQUE_COLUMN[0] - PLAQUE_WIDTH / 2 - 0.25, REWRITE_COLUMN[0] - REWRITE_PLAQUE_WIDTH / 2 - REWRITE_KEEP_CLEAR_SIDE),
  maxX: Math.max(PLAQUE_COLUMN[0] + PLAQUE_WIDTH / 2 + 0.25, REWRITE_COLUMN[0] + REWRITE_PLAQUE_WIDTH / 2 + REWRITE_KEEP_CLEAR_SIDE),
  minZ: PLAQUE_COLUMN[2] - 0.35,
  maxZ: PLAQUE_COLUMN[2] + 0.35,
  minY: Math.min(
    plaqueCentre(MAX_PLAQUES - 1, MAX_PLAQUES)[1] - PLAQUE_HEIGHT,
    LOWEST_REWRITE_SLOT.centre[1] - LOWEST_REWRITE_SLOT.height / 2 - REWRITE_KEEP_CLEAR_MARGIN,
  ),
  maxY: Math.max(
    plaqueCentre(0, MAX_PLAQUES)[1] + PLAQUE_HEIGHT,
    FULL_REWRITE_MENU[0].centre[1] + FULL_REWRITE_MENU[0].height / 2 + REWRITE_KEEP_CLEAR_MARGIN,
  ),
} as const;