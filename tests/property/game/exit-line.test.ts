// Property 11 (fine-print-manor): two or more following ghosts use the plural exit line.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { buildExitLine } from "@/game/logic/exitLine";

const NUM_RUNS = 100;

describe("Property 11: Two or more following ghosts use the plural exit line", () => {
  /** **Validates: Requirements 17.2** */
  it("equals \"{n} ghosts follow you out…\" for any n ≥ 2", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 1_000_000 }), (n) => {
        expect(buildExitLine(n)).toBe(`${n} ghosts follow you out…`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
