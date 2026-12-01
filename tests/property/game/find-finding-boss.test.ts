// Property 3 (fine-print-manor spec): every room boss is present in
// allFindings, before and after the session JSON round trip.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { findFindingIndex } from "@/game/logic/findFinding";
import { generateLevel } from "@/level/generate";
import type { LevelDescription } from "@/lib/types";
import { arbLevelDescription, arbRichAnalysis } from "../arbitraries/level";

const NUM_RUNS = 200;

// arbRichAnalysis always includes all five room types, so it reliably yields
// 4 rooms plus a demoted type; arbLevelDescription covers 0..4 rooms.
const LEVELS: [string, fc.Arbitrary<LevelDescription>][] = [
  ["arbLevelDescription", arbLevelDescription],
  ["arbRichAnalysis → generateLevel", arbRichAnalysis.map(generateLevel)],
];

describe("Property 3: Every room boss is present in allFindings", () => {
  describe.each(LEVELS)("%s", (_name, arb) => {
    /**
     * **Validates: Requirements 4.5, 5.1, 5.2**
     */
    it("findFindingIndex(allFindings, room.bossFinding) is never -1, also after a JSON round trip", () => {
      fc.assert(
        fc.property(arb, (level) => {
          const parsed = JSON.parse(JSON.stringify(level)) as LevelDescription;
          for (const lvl of [level, parsed]) {
            for (const room of lvl.rooms) {
              const i = findFindingIndex(lvl.allFindings, room.bossFinding);
              expect(i).not.toBe(-1);
              expect(lvl.allFindings[i].monsterType).toBe(room.monsterType);
            }
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });
});
