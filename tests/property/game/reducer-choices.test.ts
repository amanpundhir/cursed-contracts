// Feature: fine-print-manor, Property 5: Choice bookkeeping stays valid after any action sequence.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { arbLevelRun, foldActions } from "../arbitraries/game";

const NUM_RUNS = 300;

describe("Property 5: Choice bookkeeping stays valid after any action sequence", () => {
  /** **Validates: Requirements 6.3** */
  it("records at most one choice per real room, with an in-range rewrite index", () => {
    fc.assert(
      fc.property(arbLevelRun(), ({ level, actions }) => {
        const { states } = foldActions(level, actions);
        for (let k = 0; k < states.length; k++) {
          const { choices } = states[k];
          for (const key of Object.keys(choices)) {
            const roomIndex = Number(key);
            // Only real rooms.
            expect(Number.isInteger(roomIndex)).toBe(true);
            expect(roomIndex).toBeGreaterThanOrEqual(0);
            expect(roomIndex).toBeLessThan(level.rooms.length);

            const choice = choices[roomIndex];
            if (choice.kind === "banish") {
              const max = level.rooms[roomIndex].bossFinding.rewrites.length - 1;
              expect(Number.isInteger(choice.rewriteIndex)).toBe(true);
              expect(choice.rewriteIndex).toBeGreaterThanOrEqual(0);
              expect(choice.rewriteIndex).toBeLessThanOrEqual(max);
            } else {
              expect(choice.kind).toBe("let-it-be");
              expect(choice.rewriteIndex).toBeUndefined();
            }

            // At most one choice per room: once made, it is never replaced.
            if (k > 0 && roomIndex in states[k - 1].choices) {
              expect(choice).toEqual(states[k - 1].choices[roomIndex]);
            }
          }
          // Choices are never removed either.
          if (k > 0) {
            for (const key of Object.keys(states[k - 1].choices)) {
              expect(key in choices).toBe(true);
            }
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
