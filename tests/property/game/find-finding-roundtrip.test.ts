// Property 2 (fine-print-manor spec): findFindingIndex survives the session
// JSON round trip.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { findFindingIndex } from "@/game/logic/findFinding";
import { generateLevel } from "@/level/generate";
import type { Finding, LevelDescription } from "@/lib/types";
import { arbLevelDescription, arbRichAnalysis } from "../arbitraries/level";
import { arbCollidingFindings } from "./findingArbitraries";

const NUM_RUNS = 100;

const LEVELS: [string, fc.Arbitrary<LevelDescription>][] = [
  ["arbLevelDescription", arbLevelDescription],
  ["arbRichAnalysis → generateLevel", arbRichAnalysis.map(generateLevel)],
];

function roundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function expectSameIndexAfterRoundTrip(
  original: Finding[],
  parsed: Finding[],
): void {
  expect(parsed).toHaveLength(original.length);
  original.forEach((finding, k) => {
    const copy = parsed[k];
    // The copy is a different object, so identity lookups would fail.
    expect(copy).not.toBe(finding);
    expect(parsed.indexOf(finding)).toBe(-1);
    expect(findFindingIndex(parsed, copy)).toBe(
      findFindingIndex(original, finding),
    );
  });
}

describe("Property 2: Finding lookup survives the session JSON round trip", () => {
  describe.each(LEVELS)("%s", (_name, arb) => {
    /**
     * **Validates: Requirements 4.4**
     */
    it("every allFindings entry and room boss maps to the same index on the parsed copy", () => {
      fc.assert(
        fc.property(arb, (level) => {
          const parsed = roundTrip(level);
          expectSameIndexAfterRoundTrip(level.allFindings, parsed.allFindings);
          level.rooms.forEach((room, r) => {
            const parsedBoss = parsed.rooms[r].bossFinding;
            expect(parsedBoss).not.toBe(room.bossFinding);
            expect(findFindingIndex(parsed.allFindings, parsedBoss)).toBe(
              findFindingIndex(level.allFindings, room.bossFinding),
            );
          });
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });

  /**
   * **Validates: Requirements 4.4**
   */
  it("holds for lists with shared quotes and duplicate keys", () => {
    fc.assert(
      fc.property(arbCollidingFindings, (list) => {
        expectSameIndexAfterRoundTrip(list, roundTrip(list));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
