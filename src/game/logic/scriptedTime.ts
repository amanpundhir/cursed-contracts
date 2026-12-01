// Scripted time: the total length of the automatic (non-reading) parts of a
// playthrough, from fixed per-part budgets (Requirement 18.1).
// Pure: no React, no Three.js, no browser APIs.

import type { LevelDescription } from "@/lib/types";

/** The 3-minute cap on scripted time, in seconds (Requirement 18.2). */
export const TIME_CAP_SEC = 180;

/** Fixed budget for each automatic part, in seconds. */
export const PART_BUDGET = {
  arrival: 15,
  glide: 3,
  rise: 3,
  /** Dissolve (banish) or attach (let it be). */
  resolve: 2,
  exit: 15,
} as const;

/** Per room: glide in, ghost rise, dissolve or attach, glide back out. */
const PER_ROOM_SEC =
  PART_BUDGET.glide + PART_BUDGET.rise + PART_BUDGET.resolve + PART_BUDGET.glide;

/**
 * arrival + exit + rooms × (glide + rise + resolve + glide back).
 * The sunrise path has no rooms, so it gets the fixed 30 s, as in the design.
 */
export function scriptedTime(level: LevelDescription): number {
  return PART_BUDGET.arrival + PART_BUDGET.exit + level.rooms.length * PER_ROOM_SEC;
}
