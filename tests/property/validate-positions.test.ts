// Feature: contract-analysis, Property 2: Accepted-finding positions round-trip
// **Validates: Requirements 9.3**

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { normalise, validate } from "@/analysis/validate";
import { MONSTER_TYPES, SEVERITIES } from "@/lib/types";

const NUM_RUNS = 200;

const wordArb = fc.stringMatching(/^[a-z]{3,10}$/);
const docWordsArb = fc.array(wordArb, { minLength: 20, maxLength: 200 });

/** Whitespace runs used between words (and at the document edges). */
const spaceArb = fc.constantFrom(" ", "  ", "\t", "\n", "\r\n", " \n\t ", "\n\n");
/** Edge whitespace: empty about half of the time. */
const edgeArb = fc.oneof(fc.constant(""), spaceArb);

const validTextArb = fc
  .array(wordArb, { minLength: 1, maxLength: 6 })
  .map((w) => w.join(" "));

/** A hint that may be absent, negative, huge, fractional or the wrong type. */
const hintArb: fc.Arbitrary<{ present: boolean; value?: unknown }> = fc.oneof(
  fc.constant({ present: false }),
  fc.integer({ min: -1_000_000, max: -1 }).map((value) => ({ present: true, value })),
  fc.integer({ min: 1_000_000, max: Number.MAX_SAFE_INTEGER }).map((value) => ({ present: true, value })),
  fc.nat({ max: 5000 }).map((value) => ({ present: true, value })),
  fc.constantFrom<unknown>(1.5, NaN, Infinity, "12", null).map((value) => ({ present: true, value })),
);

/**
 * A case = a document built from words with varied whitespace, plus one fully
 * valid raw finding whose quote is a contiguous run of that document's words
 * (re-spaced with different whitespace in some runs).
 *
 * The quote length is always valid by construction: 12 words of at least 3
 * letters are at least 47 characters, so growing the run to 20+ characters
 * never needs more than 12 words, and `start <= n - 12` keeps it inside the
 * document. No generated case is filtered out.
 */
const caseArb = docWordsArb.chain((words) => {
  const n = words.length;
  return fc
    .record({
      leading: edgeArb,
      trailing: edgeArb,
      seps: fc.array(spaceArb, { minLength: n - 1, maxLength: n - 1 }),
      start: fc.nat({ max: n - 12 }),
      len: fc.integer({ min: 4, max: 12 }),
      quoteSeps: fc.array(spaceArb, { minLength: 12, maxLength: 12 }),
      respace: fc.boolean(),
      monsterType: fc.constantFrom(...MONSTER_TYPES),
      severity: fc.constantFrom(...SEVERITIES),
      explanation: validTextArb,
      whoItHurts: validTextArb,
      curseLine: validTextArb,
      rewrites: fc.array(validTextArb, { minLength: 2, maxLength: 3 }),
      startHint: hintArb,
      endHint: hintArb,
    })
    .map((c) => {
      let text = c.leading + words[0];
      for (let i = 1; i < n; i++) text += c.seps[i - 1] + words[i];
      text += c.trailing;

      let len = c.len;
      const joinWords = (count: number): string => {
        const run = words.slice(c.start, c.start + count);
        return c.respace
          ? run.map((w, i) => (i === 0 ? w : c.quoteSeps[i - 1] + w)).join("")
          : run.join(" ");
      };
      while (normalise(joinWords(len)).length < 20) len++;
      const quote = joinWords(len);

      const finding: Record<string, unknown> = {
        quote,
        monsterType: c.monsterType,
        severity: c.severity,
        explanation: c.explanation,
        whoItHurts: c.whoItHurts,
        curseLine: c.curseLine,
        rewrites: c.rewrites,
      };
      if (c.startHint.present) finding.startIndex = c.startHint.value;
      if (c.endHint.present) finding.endIndex = c.endHint.value;
      return { text, finding };
    });
});

describe("Property 2: Accepted-finding positions round-trip", () => {
  it("every accepted finding's startIndex/endIndex slice back to its quote", () => {
    let acceptedCount = 0;

    fc.assert(
      fc.property(caseArb, ({ text, finding }) => {
        const { accepted } = validate([finding], text);

        // Generator guarantees validity, so the finding must be accepted.
        expect(accepted.length).toBe(1);

        for (const f of accepted) {
          expect(f.startIndex).toBeGreaterThanOrEqual(0);
          expect(f.startIndex).toBeLessThan(f.endIndex);
          expect(f.endIndex).toBeLessThanOrEqual(text.length);
          expect(normalise(text.slice(f.startIndex, f.endIndex))).toBe(
            normalise(f.quote),
          );
          acceptedCount++;
        }
      }),
      { numRuns: NUM_RUNS },
    );

    expect(acceptedCount).toBe(NUM_RUNS);
  });
});
