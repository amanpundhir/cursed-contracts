// Property 12 (fine-print-manor): rewrite button number maps to a zero-based index.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { rewriteNumberToIndex } from "@/game/logic/rewrite";

const NUM_RUNS = 100;

describe("Property 12: Rewrite button number maps to a zero-based index", () => {
  /** **Validates: Requirements 5.1, 14.5** */
  it("returns n - 1 for any button number n in 1..3", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), (n) => {
        expect(rewriteNumberToIndex(n)).toBe(n - 1);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
