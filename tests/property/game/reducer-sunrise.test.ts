// Feature: fine-print-manor, Property 9: Sunrise ordering is enforced.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { arbLevelRun, arbSunriseLevel, foldActions } from "../arbitraries/game";

const NUM_RUNS = 300;

describe("Property 9: Sunrise ordering is enforced", () => {
  /** **Validates: Requirements 6.8, 19.6, 19.7** */
  it("the computer needs open curtains, and approve is accepted only at the computer", () => {
    fc.assert(
      fc.property(arbLevelRun(arbSunriseLevel), ({ level, actions }) => {
        expect(level.path).toBe("sunrise");
        const { states } = foldActions(level, actions);
        for (const s of states) {
          expect(["bedroomDim", "bedroomLit", "computer"]).toContain(s.beat);
          if (s.beat === "computer") expect(s.curtainsOpen).toBe(true);
        }
        actions.forEach((action, k) => {
          const before = states[k];
          const after = states[k + 1];
          const accepted = !Object.is(before, after);
          if (action.type === "go-to-computer" && accepted) {
            expect(before.curtainsOpen).toBe(true);
          }
          if (action.type === "approve") {
            expect(accepted).toBe(!before.ended && before.beat === "computer");
            if (accepted) expect(after.ended).toBe(true);
          }
        });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
