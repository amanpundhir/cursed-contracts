// Property 1 (fine-print-manor spec): findFindingIndex returns the smallest
// matching index, or -1 when absent.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { findFindingIndex } from "@/game/logic/findFinding";
import type { Finding } from "@/lib/types";
import { arbFinding } from "../arbitraries/level";
import { arbCollidingFindings } from "./findingArbitraries";

const NUM_RUNS = 200;

function sameKey(a: Finding, b: Finding): boolean {
  return (
    a.startIndex === b.startIndex &&
    a.endIndex === b.endIndex &&
    a.quote === b.quote
  );
}

/** Checks the result against the spec: smallest match, or -1 with no match. */
function expectSmallestOrAbsent(list: Finding[], target: Finding): void {
  const result = findFindingIndex(list, target);
  if (result === -1) {
    expect(list.some((f) => sameKey(f, target))).toBe(false);
  } else {
    expect(result).toBeGreaterThanOrEqual(0);
    expect(result).toBeLessThan(list.length);
    expect(sameKey(list[result], target)).toBe(true);
    for (let j = 0; j < result; j++) {
      expect(sameKey(list[j], target)).toBe(false);
    }
  }
}

describe("Property 1: Finding lookup returns the smallest matching index, or -1 when absent", () => {
  /**
   * **Validates: Requirements 4.2, 4.3**
   */
  it("a shallow copy of any entry is found at the smallest matching index", () => {
    fc.assert(
      fc.property(
        arbCollidingFindings.filter((l) => l.length > 0),
        fc.nat(),
        (list, pick) => {
          const entry = list[pick % list.length];
          // A new object with the same fields: identity can never match.
          const target: Finding = { ...entry };
          const result = findFindingIndex(list, target);
          expect(result).not.toBe(-1);
          expect(result).toBeLessThanOrEqual(pick % list.length);
          expectSmallestOrAbsent(list, target);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  /**
   * **Validates: Requirements 4.2, 4.3**
   */
  it("near-misses (one key field changed) and unrelated findings follow the spec", () => {
    fc.assert(
      fc.property(
        arbCollidingFindings,
        fc.nat(),
        fc.constantFrom("start", "end", "quote", "unrelated"),
        fc.integer({ min: 1, max: 50 }),
        arbFinding(9_999),
        (list, pick, change, delta, unrelated) => {
          let target: Finding;
          if (change === "unrelated" || list.length === 0) {
            target = unrelated;
          } else {
            const base = list[pick % list.length];
            target =
              change === "start"
                ? { ...base, startIndex: base.startIndex + delta }
                : change === "end"
                  ? { ...base, endIndex: base.endIndex + delta }
                  : { ...base, quote: `${base.quote} (changed)` };
          }
          expectSmallestOrAbsent(list, target);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("returns -1 for an empty list", () => {
    fc.assert(
      fc.property(arbFinding(0), (f) => {
        expect(findFindingIndex([], f)).toBe(-1);
      }),
    );
  });

  it("picks the first of two identical-key entries even when other fields differ", () => {
    fc.assert(
      fc.property(arbFinding(0), arbFinding(1), (a, other) => {
        const twin: Finding = { ...a, explanation: `${a.explanation}!` };
        const list = [other, a, twin];
        expect(findFindingIndex(list, twin)).toBe(1);
      }),
    );
  });
});
