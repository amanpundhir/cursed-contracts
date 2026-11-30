// Feature: contract-analysis, Property 1: Accept-iff-all-conditions
// **Validates: Requirements 9.2**

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validate } from "@/analysis/validate";
import { MONSTER_TYPES, SEVERITIES } from "@/lib/types";

const NUM_RUNS = 200;

// ── Independent oracle (deliberately does not import validate internals) ──

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const isNonBlank = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0;

function oracleAccepts(finding: Record<string, unknown>, text: string): boolean {
  if (!isNonBlank(finding.quote)) return false;
  const q = norm(finding.quote);
  const foundInDoc = norm(text).includes(q); // (a)
  const longEnough = q.length >= 20 && q.split(" ").length >= 4; // (b)
  const typeOk = (MONSTER_TYPES as readonly unknown[]).includes(finding.monsterType); // (c)
  const sevOk = (SEVERITIES as readonly unknown[]).includes(finding.severity); // (d)
  const fieldsOk =
    isNonBlank(finding.explanation) &&
    isNonBlank(finding.whoItHurts) &&
    isNonBlank(finding.curseLine) &&
    Array.isArray(finding.rewrites) &&
    (finding.rewrites.length === 2 || finding.rewrites.length === 3) &&
    finding.rewrites.every(isNonBlank); // (e)
  return foundInDoc && longEnough && typeOk && sevOk && fieldsOk;
}

// ── Arbitraries ──

const wordArb = fc.stringMatching(/^[a-z]{3,10}$/);

const docWordsArb = fc.array(wordArb, { minLength: 20, maxLength: 200 });

const validTextArb = fc
  .array(wordArb, { minLength: 1, maxLength: 6 })
  .map((w) => w.join(" "));

const nonStringArb = fc.constantFrom<unknown>(42, null, true, {}, ["x"]);

/** Valid text most of the time; every kind of bad value some of the time. */
const textFieldArb: fc.Arbitrary<unknown> = fc.oneof(
  { arbitrary: validTextArb, weight: 6 },
  { arbitrary: fc.constant(""), weight: 1 },
  { arbitrary: fc.constantFrom(" ", "\t\n  "), weight: 1 },
  { arbitrary: fc.constant(undefined), weight: 1 },
  { arbitrary: nonStringArb, weight: 1 },
);

const enumFieldArb = (valid: readonly string[]): fc.Arbitrary<unknown> =>
  fc.oneof(
    { arbitrary: fc.constantFrom(...valid), weight: 7 },
    { arbitrary: fc.constantFrom("dragon", "VAMPIRE", "vampire", "", "Killer "), weight: 1 },
    { arbitrary: fc.constant(undefined), weight: 1 },
    { arbitrary: nonStringArb, weight: 1 },
  );

const rewritesArb: fc.Arbitrary<unknown> = fc.oneof(
  { arbitrary: fc.array(validTextArb, { minLength: 2, maxLength: 3 }), weight: 6 },
  { arbitrary: fc.array(validTextArb, { minLength: 1, maxLength: 1 }), weight: 1 },
  { arbitrary: fc.array(validTextArb, { minLength: 4, maxLength: 4 }), weight: 1 },
  {
    arbitrary: fc
      .tuple(validTextArb, fc.constantFrom("", "   "))
      .map(([a, blank]) => [a, blank]),
    weight: 1,
  },
  { arbitrary: fc.constantFrom<unknown>("not an array", undefined, 7), weight: 1 },
);

const whitespaceArb = fc.constantFrom(" ", "  ", "\t", "\n", " \n\t ");

/** A case = a document plus one raw finding aimed at it. */
const caseArb = docWordsArb.chain((words) => {
  const text = words.join(" ");

  const fromDocQuoteArb = fc
    .tuple(
      fc.nat({ max: words.length - 1 }),
      fc.integer({ min: 1, max: 12 }),
      fc.array(whitespaceArb, { minLength: 12, maxLength: 12 }),
      fc.boolean(),
    )
    .map(([start, len, seps, rewhitespace]) => {
      const run = words.slice(start, start + len);
      if (!rewhitespace) return run.join(" ");
      return run.map((w, i) => (i === 0 ? w : seps[i - 1] + w)).join("");
    });

  const notInDocQuoteArb = fc.oneof(
    // independent random words (almost surely absent)
    fc.array(wordArb, { minLength: 4, maxLength: 10 }).map((w) => w.join(" ")),
    // a real run with one word mutated
    fromDocQuoteArb.map((q) => q + " zzqxj"),
    fc.constantFrom("", "   "),
  );

  const quoteArb: fc.Arbitrary<unknown> = fc.oneof(
    { arbitrary: fromDocQuoteArb, weight: 7 },
    { arbitrary: notInDocQuoteArb, weight: 3 },
  );

  // Clean mode keeps every other field valid so acceptance is common.
  const cleanFindingArb = fc.record({
    quote: quoteArb,
    monsterType: fc.constantFrom(...MONSTER_TYPES),
    severity: fc.constantFrom(...SEVERITIES),
    explanation: validTextArb,
    whoItHurts: validTextArb,
    curseLine: validTextArb,
    rewrites: fc.array(validTextArb, { minLength: 2, maxLength: 3 }),
  });

  // Guaranteed-acceptable quote: a contiguous run of >= 4 words and >= 20
  // chars. Start is bounded so 12 words always exist (every word has >= 3
  // letters, so 12 words is >= 47 chars), then we extend until long enough.
  const solidQuoteArb = fc
    .tuple(
      fc.nat({ max: words.length - 12 }),
      fc.integer({ min: 4, max: 12 }),
      fc.array(whitespaceArb, { minLength: 12, maxLength: 12 }),
      fc.boolean(),
    )
    .map(([start, len, seps, rewhitespace]) => {
      let n = len;
      while (n < 12 && words.slice(start, start + n).join(" ").length < 20) n++;
      const run = words.slice(start, start + n);
      if (!rewhitespace) return run.join(" ");
      return run.map((w, i) => (i === 0 ? w : seps[i - 1] + w)).join("");
    });

  const solidFindingArb = fc.record({
    quote: solidQuoteArb,
    monsterType: fc.constantFrom(...MONSTER_TYPES),
    severity: fc.constantFrom(...SEVERITIES),
    explanation: validTextArb,
    whoItHurts: validTextArb,
    curseLine: validTextArb,
    rewrites: fc.array(validTextArb, { minLength: 2, maxLength: 3 }),
  });

  // Otherwise-valid findings with a deliberately bad quote, so the
  // quote-not-found and quote-too-short reasons are reliably reached.
  const notFoundFindingArb = solidFindingArb.map((f) => ({ ...f, quote: f.quote + " zzqxj" }));
  const shortFindingArb = solidFindingArb.chain((f) =>
    fc.constantFrom("ab cd", "one two three", "abcdefghijklmnopqrstuvwxyz").map((quote) => ({ ...f, quote })),
  );

  const noisyFindingArb = fc
    .record({
      quote: quoteArb,
      monsterType: enumFieldArb(MONSTER_TYPES),
      severity: enumFieldArb(SEVERITIES),
      explanation: textFieldArb,
      whoItHurts: textFieldArb,
      curseLine: textFieldArb,
      rewrites: rewritesArb,
    })
    // Remove keys whose value is undefined so "missing" is truly missing.
    .map((f) =>
      Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)),
    );

  // Everything valid except type and/or severity, so the unknown-type and
  // unknown-severity branches are reached often (not hidden by earlier rules).
  const badEnumString = fc.constantFrom("dragon", "VAMPIRE", "vampire", "killer", "Killer ");
  const badEnumFindingArb = solidFindingArb.chain((f) =>
    fc
      .tuple(fc.boolean(), badEnumString, badEnumString)
      .map(([which, t, s]) => ({
        ...f,
        monsterType: which ? t : f.monsterType,
        severity: which ? f.severity : s,
      })),
  );

  const findingArb: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
    { arbitrary: solidFindingArb, weight: 4 },
    { arbitrary: cleanFindingArb, weight: 2 },
    { arbitrary: notFoundFindingArb, weight: 1 },
    { arbitrary: shortFindingArb, weight: 1 },
    { arbitrary: noisyFindingArb, weight: 3 },
    { arbitrary: badEnumFindingArb, weight: 2 },
  );

  return findingArb.map((finding) => ({ text, finding }));
});

describe("Property 1: Accept-iff-all-conditions", () => {
  it("validate accepts a finding iff all five conditions hold", () => {
    let acceptedCount = 0;
    let rejectedCount = 0;
    const reasons = new Map<string, number>();

    fc.assert(
      fc.property(caseArb, ({ text, finding }) => {
        const expected = oracleAccepts(finding, text);
        const result = validate([finding], text);

        if (expected) {
          expect(result.accepted.length).toBe(1);
          expect(result.rejected.length).toBe(0);
          acceptedCount++;
        } else {
          expect(result.accepted.length).toBe(0);
          expect(result.rejected.length).toBe(1);
          rejectedCount++;
          const reason = result.rejected[0].reason;
          reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
        }
      }),
      { numRuns: NUM_RUNS },
    );

    // Both outcomes must each make up at least 10% of the runs.
    const minimum = NUM_RUNS * 0.1;
    expect(acceptedCount + rejectedCount).toBe(NUM_RUNS);
    expect(acceptedCount).toBeGreaterThanOrEqual(minimum);
    expect(rejectedCount).toBeGreaterThanOrEqual(minimum);

    // Every rejection branch should have been hit at least once.
    for (const reason of [
      "missing-fields",
      "quote-too-short",
      "quote-not-found",
      "unknown-type",
      "unknown-severity",
    ]) {
      expect(reasons.get(reason) ?? 0, `reason ${reason}`).toBeGreaterThan(0);
    }
  });
});
