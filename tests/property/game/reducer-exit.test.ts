// Feature: fine-print-manor, Property 7: All rooms resolved implies the run has reached the Exit.
//
// Scope note: for a zero-room level "every room is resolved" is vacuously true
// at the very first beat, before the house is entered. Requirement 6.7 moves
// such a level to the Exit when the (empty) Hallway ends, so the Arrival of a
// zero-room level is the one state the property cannot cover. The test checks
// that this is the ONLY exception.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { arbGameLevel, arbLevelRun, foldActions } from "../arbitraries/game";

const NUM_RUNS = 300;

const arbHauntedLevel = arbGameLevel.filter((l) => l.path === "haunted-house");

describe("Property 7: All rooms resolved implies the run has reached the Exit", () => {
  /** **Validates: Requirements 6.6, 14.8** */
  it("whenever every room is finished or skipped, the beat is the Exit or the run has ended", () => {
    fc.assert(
      fc.property(arbLevelRun(arbHauntedLevel), ({ level, actions }) => {
        for (const s of foldActions(level, actions).states) {
          const allDone = s.roomStatus.every((r) => r === "finished" || r === "skipped");
          if (!allDone) continue;
          if (s.beat === "arrival") {
            expect(level.rooms.length).toBe(0);
            continue;
          }
          expect(s.beat === "exit" || s.ended).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
