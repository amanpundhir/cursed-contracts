// playthroughReducer: the only place that decides game-flow transitions
// (Requirement 6). Pure: no React, no Three.js, no timers, no browser APIs.
// Time arrives only through `tick` payloads and the *-timeout actions.
//
// Contract: when an action does not apply to the current beat, the SAME state
// object is returned (Requirement 6.1), so callers can detect "nothing
// happened" with Object.is and skip side effects such as session writes.

import type { GameAction } from "./actions";
import type { BossChoice, PlaythroughState, RoomStatus } from "./playthrough";
import { rewriteNumberToIndex } from "@/game/logic/rewrite";

function allRoomsDone(roomStatus: readonly RoomStatus[]): boolean {
  return roomStatus.every((s) => s !== "not-visited");
}

/** Leaving the Arrival: to the Hallway, or straight on to the Exit when no room is left (Req 6.7). */
function endArrival(state: PlaythroughState): PlaythroughState {
  return { ...state, beat: allRoomsDone(state.roomStatus) ? "exit" : "hallway" };
}

/** Closes the current room with a status (and maybe a choice), then Hallway or Exit (Req 6.6, 14.8, 16.2). */
function resolveRoom(
  state: PlaythroughState,
  roomIndex: number,
  status: Exclude<RoomStatus, "not-visited">,
  choice: BossChoice | null,
): PlaythroughState {
  const roomStatus = state.roomStatus.map((s, i) => (i === roomIndex ? status : s));
  const choices = choice ? { ...state.choices, [roomIndex]: choice } : state.choices;
  return {
    ...state,
    roomStatus,
    choices,
    currentRoomIndex: null,
    beat: allRoomsDone(roomStatus) ? "exit" : "hallway",
  };
}

function hauntedHouse(state: PlaythroughState, action: GameAction): PlaythroughState {
  switch (state.beat) {
    case "arrival":
      if (action.type === "skip-intro" || action.type === "arrival-timeout") {
        return endArrival(state);
      }
      if (action.type === "leave-early") return { ...state, beat: "exit" };
      return state;

    case "hallway":
      if (action.type === "enter-room") {
        const i = action.roomIndex;
        if (!Number.isInteger(i) || i < 0 || i >= state.roomStatus.length) return state;
        if (state.roomStatus[i] !== "not-visited") return state;
        return { ...state, beat: "room", currentRoomIndex: i };
      }
      if (action.type === "leave-early") return { ...state, beat: "exit" };
      return state;

    case "room": {
      const i = state.currentRoomIndex;
      // Defensive: a room beat always has a valid, unresolved current room.
      if (i === null || state.roomStatus[i] !== "not-visited" || i in state.choices) {
        return state;
      }
      switch (action.type) {
        case "banish": {
          const n = action.rewriteNumber;
          if (!Number.isInteger(n)) return state;
          const rewriteIndex = rewriteNumberToIndex(n);
          if (rewriteIndex < 0 || rewriteIndex >= state.rewriteCounts[i]) return state;
          return resolveRoom(state, i, "finished", { kind: "banish", rewriteIndex });
        }
        case "let-it-be":
          return resolveRoom(state, i, "finished", { kind: "let-it-be" });
        case "skip-room":
          // Decision D1: a skip records no choice.
          return resolveRoom(state, i, "skipped", null);
        case "leave-early":
          // The current room stays not-visited and gets no choice (Req 5.3).
          return { ...state, beat: "exit", currentRoomIndex: null };
        default:
          return state;
      }
    }

    case "exit":
      if (action.type === "exit-timeout" || action.type === "end") {
        return { ...state, ended: true };
      }
      return state;

    default:
      return state;
  }
}

function sunrise(state: PlaythroughState, action: GameAction): PlaythroughState {
  // "Skip to The Reckoning" works in every sunrise beat (Req 16.5).
  if (action.type === "end") return { ...state, ended: true };

  switch (state.beat) {
    case "bedroomDim":
      if (action.type === "open-curtains") {
        return { ...state, beat: "bedroomLit", curtainsOpen: true };
      }
      return state;

    case "bedroomLit":
      // Coffee is optional (Decision D5); drinking twice changes nothing.
      if (action.type === "drink-coffee" && !state.coffeeDrunk) {
        return { ...state, coffeeDrunk: true };
      }
      if (action.type === "go-to-computer" && state.curtainsOpen) {
        return { ...state, beat: "computer" };
      }
      return state;

    case "computer":
      if (action.type === "approve") return { ...state, ended: true };
      return state;

    default:
      return state;
  }
}

export function playthroughReducer(
  state: PlaythroughState,
  action: GameAction,
): PlaythroughState {
  // Idempotent ending: once over, nothing applies (Req 5.6).
  if (state.ended) return state;

  if (action.type === "tick") {
    const s = action.seconds;
    if (!Number.isFinite(s) || s <= 0) return state;
    // Advances the Play_Clock only. Reaching the Time_Cap never ends the run (D3).
    return { ...state, playClockSec: state.playClockSec + s };
  }

  return state.path === "sunrise" ? sunrise(state, action) : hauntedHouse(state, action);
}
