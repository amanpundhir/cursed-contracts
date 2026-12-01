// Feature: fine-print-manor, Property 8: The player can never get stuck.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { arbReachableState } from "../arbitraries/game";

const NUM_RUNS = 300;
const MAX_STEPS = 5;

/** Only the escape hatches: skip intro, leave early, Skip to The Reckoning, end-of-timer actions. */
const ESCAPES: readonly GameAction[] = [
  { type: "skip-intro" },
  { type: "leave-early" },
  { type: "end" },
  { type: "arrival-timeout" },
  { type: "exit-timeout" },
];

/** Shortest number of escape actions that ends the run, or null if none within MAX_STEPS. */
function stepsToEnd(start: PlaythroughState): number | null {
  let frontier: PlaythroughState[] = [start];
  for (let depth = 0; depth <= MAX_STEPS; depth++) {
    if (frontier.some((s) => s.ended)) return depth;
    const next: PlaythroughState[] = [];
    for (const s of frontier) {
      for (const a of ESCAPES) {
        const t = playthroughReducer(s, a);
        if (!Object.is(t, s)) next.push(t); // only applicable actions
      }
    }
    frontier = next;
  }
  return null;
}

describe("Property 8: The player can never get stuck", () => {
  /** **Validates: Requirements 6.4** */
  it("from any reachable state, at most 5 escape actions end the run", () => {
    fc.assert(
      fc.property(arbReachableState(), ({ state }) => {
        const steps = stepsToEnd(state);
        expect(steps).not.toBeNull();
        expect(steps).toBeLessThanOrEqual(MAX_STEPS);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("leave house early is accepted at every haunted-house beat before the Exit", () => {
    fc.assert(
      fc.property(arbReachableState(), ({ state }) => {
        if (state.ended || state.path !== "haunted-house" || state.beat === "exit") return;
        const next = playthroughReducer(state, { type: "leave-early" });
        expect(next.beat).toBe("exit");
        expect(next.choices).toBe(state.choices); // leaving records nothing (Req 5.3)
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
