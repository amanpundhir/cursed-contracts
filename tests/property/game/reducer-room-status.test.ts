// Feature: fine-print-manor, Property 6: Room status reflects its cause.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { RoomStatus } from "@/game/state/playthrough";
import { arbLevelRun, foldActions } from "../arbitraries/game";

const NUM_RUNS = 300;

describe("Property 6: Room status reflects its cause", () => {
  /** **Validates: Requirements 6.5, 14.6, 14.7, 16.2** */
  it("finished exactly after an accepted banish/let-it-be, skipped exactly after an accepted skip-room", () => {
    fc.assert(
      fc.property(arbLevelRun(), ({ level, actions }) => {
        const { states } = foldActions(level, actions);
        // Expected statuses, rebuilt from the accepted actions alone.
        const expected: RoomStatus[] = level.rooms.map(() => "not-visited");
        actions.forEach((action, k) => {
          const before = states[k];
          const after = states[k + 1];
          if (Object.is(before, after)) return; // not accepted
          const room = before.currentRoomIndex;
          if (room === null) return;
          if (action.type === "banish" || action.type === "let-it-be") expected[room] = "finished";
          if (action.type === "skip-room") expected[room] = "skipped";
        });
        const final = states[states.length - 1];
        expect(final.roomStatus).toEqual(expected);

        // A room is finished exactly when it has a choice; skipped rooms have none.
        final.roomStatus.forEach((status, i) => {
          expect(status === "finished").toBe(i in final.choices);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
