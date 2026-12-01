// Playthrough_State: the in-memory data of one run through Fine Print Manor.
// Pure: no React, no Three.js, no browser APIs. Nothing here is persisted.

import type { LevelDescription, LevelPath } from "@/lib/types";
import { TIME_CAP_SEC } from "@/game/logic/scriptedTime";

export type Beat =
  | "arrival" | "hallway" | "room" | "exit" // haunted-house
  | "bedroomDim" | "bedroomLit" | "computer"; // sunrise

export type RoomStatus = "not-visited" | "finished" | "skipped";

export interface BossChoice {
  kind: "banish" | "let-it-be";
  /** Zero-based index into the boss's rewrites. Present only for "banish". */
  rewriteIndex?: number;
}

export interface PlaythroughState {
  path: LevelPath;
  beat: Beat;
  /** Index into level.rooms while beat === "room", otherwise null. */
  currentRoomIndex: number | null;
  /** One entry per level.rooms entry. */
  roomStatus: RoomStatus[];
  /** Keyed by room index, at most one per room. */
  choices: Record<number, BossChoice>;
  /** Sunrise only. */
  curtainsOpen: boolean;
  /** Sunrise only (optional step, Decision D5). */
  coffeeDrunk: boolean;
  /** True once the run is over. Every action after that is a no-op (Req 5.6). */
  ended: boolean;
  /** Play_Clock in seconds, advanced only by `tick` actions. */
  playClockSec: number;
  /**
   * Number of rewrites on each room's boss finding (2 or 3), copied from the
   * Level so the reducer can range-check a banish without holding the Level.
   */
  rewriteCounts: number[];
}

/** First beat of a fresh playthrough: the Arrival, or the dim bedroom on the sunrise path. */
export function initialState(level: LevelDescription): PlaythroughState {
  return {
    path: level.path,
    beat: level.path === "sunrise" ? "bedroomDim" : "arrival",
    currentRoomIndex: null,
    roomStatus: level.rooms.map((): RoomStatus => "not-visited"),
    choices: {},
    curtainsOpen: false,
    coffeeDrunk: false,
    ended: false,
    playClockSec: 0,
    rewriteCounts: level.rooms.map((room) => room.bossFinding.rewrites.length),
  };
}

/**
 * True once the Play_Clock has reached the 3-minute Time_Cap. The HUD uses this
 * for the "leave whenever you like" nudge; it never ends the run (Decision D3).
 */
export function timeCapReached(state: PlaythroughState): boolean {
  return state.playClockSec >= TIME_CAP_SEC;
}
