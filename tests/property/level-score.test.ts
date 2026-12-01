// Property tests for the curse score and verdict (level-generator spec).

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  computeCurseScore,
  computeVerdict,
  DONT_SIGN_SCORE_THRESHOLD,
} from "@/level/score";
import { arbFindings } from "./arbitraries/level";
import type { Finding } from "@/lib/types";

const NUM_RUNS = 100;
const isReal = (f: Finding) => f.monsterType !== "easter-egg";

describe("Property 9: score order independence and easter-egg neutrality", () => {
  /** **Validates: Requirements 2.4, 2.8, 3.5** */
  it("gives the same score for any permutation", () => {
    fc.assert(
      fc.property(
        arbFindings.chain((list) =>
          fc.tuple(
            fc.constant(list),
            fc.shuffledSubarray(list, { minLength: list.length }),
          ),
        ),
        ([list, shuffled]) => {
          expect(computeCurseScore(shuffled)).toBe(computeCurseScore(list));
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  /** **Validates: Requirements 2.4, 3.5** */
  it("ignores easter-egg findings in score and verdict", () => {
    fc.assert(
      fc.property(arbFindings, (list) => {
        const real = list.filter(isReal);
        const scoreAll = computeCurseScore(list);
        const scoreReal = computeCurseScore(real);
        expect(scoreAll).toBe(scoreReal);
        expect(computeVerdict(list, scoreAll)).toBe(
          computeVerdict(real, scoreReal),
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 10: verdict rule", () => {
  /** **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 14.12** */
  it("follows the safe / killer / threshold rule", () => {
    fc.assert(
      fc.property(arbFindings, (list) => {
        const real = list.filter(isReal);
        const score = computeCurseScore(list);
        const verdict = computeVerdict(list, score);
        const hasSerious = real.some(
          (f) => f.severity === "Curse" || f.severity === "Killer",
        );
        const hasKiller = real.some((f) => f.severity === "Killer");

        expect(verdict === "Safe to sign").toBe(!hasSerious);
        if (hasKiller) expect(verdict).toBe("Don't sign as written");
        if (hasSerious && !hasKiller) {
          expect(verdict).toBe(
            score >= DONT_SIGN_SCORE_THRESHOLD
              ? "Don't sign as written"
              : "Negotiate first",
          );
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Score bounds", () => {
  /** **Validates: Requirements 2.1** */
  it("is an integer from 0 to 100", () => {
    fc.assert(
      fc.property(arbFindings, (list) => {
        const score = computeCurseScore(list);
        expect(Number.isInteger(score)).toBe(true);
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  /** **Validates: Requirements 2.6** */
  it("is below 70 when every real finding is Haunting", () => {
    fc.assert(
      fc.property(arbFindings, (list) => {
        const hauntingOnly = list.filter(
          (f) => !isReal(f) || f.severity === "Haunting",
        );
        expect(computeCurseScore(hauntingOnly)).toBeLessThan(
          DONT_SIGN_SCORE_THRESHOLD,
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
