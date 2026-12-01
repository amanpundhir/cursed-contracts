// Property 14: scripted time never exceeds the generator's estimate.
// generateLevel is called here, in the test only; the game never imports it.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { AnalysisResult } from "@/lib/types";
import { generateLevel } from "@/level/generate";
import { scriptedTime } from "@/game/logic/scriptedTime";
import { arbAnalysis, arbRichAnalysis } from "../arbitraries/level";

const INPUTS: [string, fc.Arbitrary<AnalysisResult>][] = [
  ["arbAnalysis", arbAnalysis],
  ["arbRichAnalysis", arbRichAnalysis],
];

describe("scriptedTime vs estimatedDurationSec", () => {
  describe.each(INPUTS)("%s", (_name, arb) => {
    /**
     * Property 14: Scripted time never exceeds the generator's estimate
     * **Validates: Requirements 18.3**
     */
    it("Property 14: is at most level.estimatedDurationSec", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          expect(scriptedTime(level)).toBeLessThanOrEqual(level.estimatedDurationSec);
        }),
        { numRuns: 100 },
      );
    });
  });
});
