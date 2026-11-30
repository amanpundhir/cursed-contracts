// Feature: contract-analysis, Property 3: Validator never throws
// **Validates: Requirements 9.5**

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { MAX_FINDINGS, validate } from "@/analysis/validate";
import {
  MONSTER_TYPES,
  REJECTION_REASONS,
  SEVERITIES,
} from "@/lib/types";

const NUM_RUNS = 200;

type ValidateResult = ReturnType<typeof validate>;

/** Invariants that must hold no matter how bad the input is. */
function assertInvariants(result: ValidateResult, rawFindings: unknown[]): void {
  expect(result).toBeTypeOf("object");
  expect(Array.isArray(result.accepted)).toBe(true);
  expect(Array.isArray(result.rejected)).toBe(true);
  expect(result.accepted.length).toBeLessThanOrEqual(MAX_FINDINGS);
  expect(result.accepted.length + result.rejected.length).toBeLessThanOrEqual(
    rawFindings.length,
  );
  // If the cap did not kick in, every raw finding is either accepted or rejected.
  if (result.accepted.length < MAX_FINDINGS) {
    expect(result.accepted.length + result.rejected.length).toBe(rawFindings.length);
  }
  for (const r of result.rejected) {
    expect((REJECTION_REASONS as readonly string[]).includes(r.reason)).toBe(true);
    expect(typeof r.quote).toBe("string");
  }
  for (const f of result.accepted) {
    expect((MONSTER_TYPES as readonly string[]).includes(f.monsterType)).toBe(true);
    expect((SEVERITIES as readonly string[]).includes(f.severity)).toBe(true);
  }
}

// ── Property 3a: fully random input ──

describe("Property 3: Validator never throws", () => {
  it("survives arbitrary findings and arbitrary text", () => {
    fc.assert(
      fc.property(fc.array(fc.anything()), fc.string(), (rawFindings, text) => {
        const result = validate(rawFindings, text);
        assertInvariants(result, rawFindings);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // ── Property 3b: almost-valid garbage ──

  const wordArb = fc.stringMatching(/^[a-z]{3,10}$/);
  const docWordsArb = fc.array(wordArb, { minLength: 20, maxLength: 80 });

  // Objects whose toString/valueOf are overridden (cheap to build by hand).
  const weirdObjectArb = fc.oneof(
    fc.constant({ toString: () => "weird", valueOf: () => 42 }),
    fc.constant({ toString: () => "", valueOf: () => NaN }),
    fc.constant({ toString: () => 1 as unknown as string }),
  );

  const garbageArb: fc.Arbitrary<unknown> = fc.oneof(
    fc.anything(),
    fc.constant(null),
    fc.constant(NaN),
    fc.constant(undefined),
    fc.constant(Number.MAX_VALUE),
    fc.constant(-Infinity),
    fc.array(fc.array(fc.anything())),
    weirdObjectArb,
  );

  /** Either keep the good value or replace it with garbage. */
  const maybeGarbage = <T>(good: T): fc.Arbitrary<unknown> =>
    fc.oneof({ weight: 3, arbitrary: fc.constant<unknown>(good) }, { weight: 2, arbitrary: garbageArb });

  const almostValidFindingArb = (words: string[]): fc.Arbitrary<unknown> => {
    const text = words.join(" ");
    return fc
      .record({
        start: fc.nat({ max: Math.max(0, words.length - 6) }),
        len: fc.integer({ min: 3, max: 8 }),
        monsterType: fc.constantFrom(...MONSTER_TYPES),
        severity: fc.constantFrom(...SEVERITIES),
      })
      .chain(({ start, len, monsterType, severity }) => {
        const quote = words.slice(start, start + len).join(" ");
        return fc.record({
          quote: maybeGarbage(quote),
          monsterType: maybeGarbage(monsterType),
          severity: maybeGarbage(severity),
          explanation: maybeGarbage("Because it hurts."),
          whoItHurts: maybeGarbage("The signer."),
          curseLine: maybeGarbage("Beware!"),
          rewrites: maybeGarbage(["Fix one.", "Fix two."]),
          startIndex: maybeGarbage(text.indexOf(quote)),
        });
      });
  };

  it("survives almost-valid findings with randomly corrupted fields", () => {
    fc.assert(
      fc.property(
        docWordsArb.chain((words) =>
          fc.record({
            text: fc.constant(words.join(" ")),
            raw: fc.array(
              fc.oneof(
                { weight: 5, arbitrary: almostValidFindingArb(words) },
                { weight: 1, arbitrary: garbageArb },
              ),
              { maxLength: 40 },
            ),
          }),
        ),
        ({ text, raw }) => {
          const result = validate(raw, text);
          assertInvariants(result, raw);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  // ── Hostile top-level inputs ──

  it("survives non-array findings and non-string text without throwing", () => {
    const badFindings = [null, undefined, 42, "str", {}];
    const badTexts = [null, undefined, 42, {}];
    for (const f of badFindings) {
      for (const t of badTexts) {
        const result = validate(f as unknown as unknown[], t as unknown as string);
        expect(Array.isArray(result.accepted)).toBe(true);
        expect(Array.isArray(result.rejected)).toBe(true);
      }
      // Also with a normal string text.
      const result = validate(f as unknown as unknown[], "some text");
      expect(Array.isArray(result.accepted)).toBe(true);
      expect(Array.isArray(result.rejected)).toBe(true);
    }
  });
});
