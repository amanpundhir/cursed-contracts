// Property tests for the level generator (level-generator spec).
// One describe block per property group. Later tasks append more blocks.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { generateLevel } from "@/level/generate";
import type { AnalysisResult, Finding } from "@/lib/types";
import { arbAnalysis, arbRichAnalysis } from "./arbitraries/level";

const NUM_RUNS = 100;

/** Both generators: broad random input and input rich in all five types. */
const INPUTS: [string, fc.Arbitrary<AnalysisResult>][] = [
  ["arbAnalysis", arbAnalysis],
  ["arbRichAnalysis", arbRichAnalysis],
];

/** Counts how many times each Finding object (by reference) appears in a list. */
function countByReference(lists: Finding[][]): Map<Finding, number> {
  const counts = new Map<Finding, number>();
  for (const list of lists) {
    for (const f of list) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return counts;
}

describe("Properties 1-3: structure", () => {
  describe.each(INPUTS)("%s", (_name, arb) => {
    /**
     * Property 1: Room count and room types
     * **Validates: Requirements 6.5, 6.6, 6.7**
     */
    it("Property 1: at most 4 rooms, no easter-egg room, no repeated room type", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const { rooms } = generateLevel(analysis);
          expect(rooms.length).toBeGreaterThanOrEqual(0);
          expect(rooms.length).toBeLessThanOrEqual(4);
          const types = rooms.map((r) => r.monsterType as string);
          expect(types).not.toContain("easter-egg");
          expect(new Set(types).size).toBe(types.length);
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 2: Every finding is in allFindings
     * **Validates: Requirements 9.1, 14.3**
     */
    it("Property 2: allFindings holds each input finding exactly once", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const { allFindings } = generateLevel(analysis);
          expect(allFindings.length).toBe(analysis.findings.length);
          const counts = countByReference([allFindings]);
          for (const f of analysis.findings) {
            expect(counts.get(f)).toBe(1);
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 3: Exactly-one placement
     * **Validates: Requirements 7.5, 8.4**
     */
    it("Property 3: each finding sits in exactly one of boss, wall or hallway", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          fc.pre(level.path === "haunted-house");
          const counts = countByReference([
            level.rooms.map((r) => r.bossFinding),
            level.rooms.flatMap((r) => r.wallFindings),
            level.hallwayFindings,
          ]);
          for (const f of analysis.findings) {
            expect(counts.get(f)).toBe(1);
          }
          expect(counts.size).toBe(analysis.findings.length);
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });
});

describe("Properties 4-5: path, score and duration", () => {
  describe.each(INPUTS)("%s", (_name, arb) => {
    /**
     * Property 4: Path rule
     * **Validates: Requirements 4.1, 4.2, 4.3, 5.1, 5.3**
     */
    it("Property 4: sunrise iff no real Curse/Killer; sunrise has no rooms and lasts 90s", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          const hasSerious = analysis.findings.some(
            (f) =>
              f.monsterType !== "easter-egg" &&
              (f.severity === "Curse" || f.severity === "Killer"),
          );
          expect(level.path === "sunrise").toBe(!hasSerious);
          expect(level.path === "haunted-house").toBe(hasSerious);
          if (level.path === "sunrise") {
            expect(level.rooms).toEqual([]);
            expect(level.estimatedDurationSec).toBe(90);
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 5: Score and duration bounds
     * **Validates: Requirements 2.1, 10.1, 10.2**
     */
    it("Property 5: score is an integer 0..100; duration is an integer <= 180 and matches the formula", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          expect(Number.isInteger(level.curseScore)).toBe(true);
          expect(level.curseScore).toBeGreaterThanOrEqual(0);
          expect(level.curseScore).toBeLessThanOrEqual(100);
          expect(Number.isInteger(level.estimatedDurationSec)).toBe(true);
          expect(level.estimatedDurationSec).toBeLessThanOrEqual(180);
          if (level.path === "haunted-house") {
            expect(level.estimatedDurationSec).toBe(30 + 30 * level.rooms.length + 15);
          } else {
            expect(level.estimatedDurationSec).toBe(90);
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Properties 6-7: ordering and ranking
// ---------------------------------------------------------------------------

const SEVERITY_ORDER = ["Killer", "Curse", "Haunting"] as const;
const SEVERITY_RANK_REF: Record<string, number> = { Haunting: 0, Curse: 1, Killer: 2 };
const PRIORITY_REF = ["Vampire", "Zombie", "Mummy", "Phantom", "Werewolf"];

/** Reference ordering: Killer, Curse, Haunting, input order kept on ties. */
function referenceSorted(findings: Finding[]): Finding[] {
  return SEVERITY_ORDER.flatMap((sev) => findings.filter((f) => f.severity === sev));
}

describe("Properties 6-7: ordering and ranking", () => {
  describe.each(INPUTS)("%s", (_name, arb) => {
    /**
     * Property 6: Sorted all-findings list
     * **Validates: Requirements 9.2, 9.3, 9.4, 8.2**
     */
    it("Property 6: real findings first, then easter eggs; each group sorted by severity with input order on ties", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          const real = analysis.findings.filter((f) => f.monsterType !== "easter-egg");
          const eggs = analysis.findings.filter((f) => f.monsterType === "easter-egg");
          const expectedAll = [...referenceSorted(real), ...referenceSorted(eggs)];

          // allFindings: exact order, compared by reference.
          expect(level.allFindings.length).toBe(expectedAll.length);
          level.allFindings.forEach((f, i) => expect(f).toBe(expectedAll[i]));

          // hallwayFindings: real part first, easter eggs last, each part sorted.
          const hallway = level.hallwayFindings;
          const firstEgg = hallway.findIndex((f) => f.monsterType === "easter-egg");
          const hallwayReal = firstEgg === -1 ? hallway : hallway.slice(0, firstEgg);
          const hallwayEggs = firstEgg === -1 ? [] : hallway.slice(firstEgg);
          expect(hallwayReal.every((f) => f.monsterType !== "easter-egg")).toBe(true);
          expect(hallwayEggs.every((f) => f.monsterType === "easter-egg")).toBe(true);
          expect(hallwayEggs.length).toBe(eggs.length);
          hallwayEggs.forEach((f, i) => expect(f).toBe(referenceSorted(eggs)[i]));

          // Real part: sorted by severity, input order on ties.
          for (let i = 1; i < hallwayReal.length; i++) {
            const a = hallwayReal[i - 1];
            const b = hallwayReal[i];
            const ra = SEVERITY_RANK_REF[a.severity];
            const rb = SEVERITY_RANK_REF[b.severity];
            expect(ra).toBeGreaterThanOrEqual(rb);
            if (ra === rb) {
              expect(analysis.findings.indexOf(a)).toBeLessThan(analysis.findings.indexOf(b));
            }
          }

          // Sunrise hallway is the whole allFindings list in the same order.
          if (level.path === "sunrise") {
            expect(hallway.length).toBe(level.allFindings.length);
            hallway.forEach((f, i) => expect(f).toBe(level.allFindings[i]));
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 7: Ranking order
     * **Validates: Requirements 6.2, 6.3, 6.4, 6.8, 8.3**
     */
    it("Property 7: rooms match an independent [-severityRank, -count, priorityIndex] ranking, and demoted types go to the hallway", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          fc.pre(level.path === "haunted-house");

          // Reference: one tuple per real type present.
          const real = analysis.findings.filter((f) => f.monsterType !== "easter-egg");
          const tuples = PRIORITY_REF.filter((t) => real.some((f) => f.monsterType === t)).map(
            (t) => {
              const group = real.filter((f) => f.monsterType === t);
              const top = Math.max(...group.map((f) => SEVERITY_RANK_REF[f.severity]));
              return { type: t, key: [-top, -group.length, PRIORITY_REF.indexOf(t)] };
            },
          );
          tuples.sort((a, b) => {
            for (let i = 0; i < 3; i++) {
              if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
            }
            return 0;
          });
          const expectedRooms = tuples.slice(0, 4).map((t) => t.type);
          const expectedDemoted = tuples.slice(4).map((t) => t.type);

          expect(level.rooms.map((r) => r.monsterType as string)).toEqual(expectedRooms);

          // Demoted types: every real finding of those types is in the hallway, and nothing else real is.
          const hallwayRealTypes = new Set(
            level.hallwayFindings.filter((f) => f.monsterType !== "easter-egg").map((f) => f.monsterType as string),
          );
          expect(hallwayRealTypes).toEqual(new Set(expectedDemoted));
          const demotedCount = real.filter((f) => expectedDemoted.includes(f.monsterType)).length;
          expect(level.hallwayFindings.filter((f) => f.monsterType !== "easter-egg").length).toBe(demotedCount);
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });
});

// ---------------------------------------------------------------------------
// Properties 8, 11, 12: boss selection, determinism and purity, JSON round trip
// ---------------------------------------------------------------------------

describe("Properties 8, 11, 12: boss, determinism, round trip", () => {
  describe.each(INPUTS)("%s", (_name, arb) => {
    /**
     * Property 8: Boss selection
     * **Validates: Requirements 7.2, 7.3, 7.4**
     */
    it("Property 8: boss is the top-severity finding of its type (lowest input index on ties); walls are the rest", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          for (const room of level.rooms) {
            const ofType = analysis.findings.filter((f) => f.monsterType === room.monsterType);
            const top = Math.max(...ofType.map((f) => SEVERITY_RANK_REF[f.severity]));
            // First in input order among those with the top severity.
            const expectedBoss = ofType.find((f) => SEVERITY_RANK_REF[f.severity] === top);
            expect(room.bossFinding).toBe(expectedBoss);

            // Walls: exactly the remaining findings of the type, each once.
            expect(room.wallFindings.length).toBe(ofType.length - 1);
            const wallCounts = countByReference([room.wallFindings]);
            for (const f of ofType) {
              expect(wallCounts.get(f) ?? 0).toBe(f === expectedBoss ? 0 : 1);
            }
          }
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 11: Determinism and purity
     * **Validates: Requirements 11.2, 11.3**
     */
    it("Property 11: two calls are deep-equal and the input is not modified", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const before = structuredClone(analysis);
          const first = generateLevel(analysis);
          const second = generateLevel(analysis);
          expect(second).toEqual(first);
          expect(analysis).toEqual(before);
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Property 12: JSON round trip
     * **Validates: Requirements 14.11**
     */
    it("Property 12: JSON.parse(JSON.stringify(level)) deep-equals the level", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const level = generateLevel(analysis);
          expect(JSON.parse(JSON.stringify(level))).toEqual(level);
        }),
        { numRuns: NUM_RUNS },
      );
    });

    /**
     * Easter-egg neutrality for path (Requirements 4.3).
     * **Validates: Requirements 4.3**
     */
    it("removing easter-egg findings from the input does not change path", () => {
      fc.assert(
        fc.property(arb, (analysis) => {
          const withoutEggs: AnalysisResult = {
            ...analysis,
            findings: analysis.findings.filter((f) => f.monsterType !== "easter-egg"),
          };
          expect(generateLevel(withoutEggs).path).toBe(generateLevel(analysis).path);
        }),
        { numRuns: NUM_RUNS },
      );
    });
  });
});
