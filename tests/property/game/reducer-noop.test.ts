// Feature: fine-print-manor, Property 4: Non-applicable actions leave the state object unchanged.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { LevelDescription } from "@/lib/types";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { arbGameAction, arbReachableState } from "../arbitraries/game";

const NUM_RUNS = 200;

/**
 * Independent model of "does this action apply here?", written from the
 * requirements rather than from the reducer's code.
 */
function applies(level: LevelDescription, s: PlaythroughState, a: GameAction): boolean {
  if (s.ended) return false;
  if (a.type === "tick") return Number.isFinite(a.seconds) && a.seconds > 0;
  const room = s.currentRoomIndex;
  switch (s.beat) {
    case "arrival":
      return a.type === "skip-intro" || a.type === "arrival-timeout" || a.type === "leave-early";
    case "hallway":
      return (
        a.type === "leave-early" ||
        (a.type === "enter-room" &&
          Number.isInteger(a.roomIndex) &&
          a.roomIndex >= 0 &&
          a.roomIndex < level.rooms.length &&
          s.roomStatus[a.roomIndex] === "not-visited")
      );
    case "room":
      if (a.type === "banish") {
        const rewrites = level.rooms[room ?? -1]?.bossFinding.rewrites.length ?? 0;
        return Number.isInteger(a.rewriteNumber) && a.rewriteNumber >= 1 && a.rewriteNumber <= rewrites;
      }
      return a.type === "let-it-be" || a.type === "skip-room" || a.type === "leave-early";
    case "exit":
      return a.type === "exit-timeout" || a.type === "end";
    case "bedroomDim":
      return a.type === "open-curtains" || a.type === "end";
    case "bedroomLit":
      return (a.type === "drink-coffee" && !s.coffeeDrunk) || a.type === "go-to-computer" || a.type === "end";
    case "computer":
      return a.type === "approve" || a.type === "end";
  }
}

describe("Property 4: Non-applicable actions leave the state object unchanged", () => {
  /** **Validates: Requirements 6.1** */
  it("returns the same object exactly when the action does not apply to the beat", () => {
    fc.assert(
      fc.property(
        arbReachableState().chain(({ level, state }) =>
          fc.tuple(fc.constant(level), fc.constant(state), fc.array(arbGameAction(level), { minLength: 1, maxLength: 10 })),
        ),
        ([level, state, actions]) => {
          for (const action of actions) {
            const next = playthroughReducer(state, action);
            expect(Object.is(next, state)).toBe(!applies(level, state, action));
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
