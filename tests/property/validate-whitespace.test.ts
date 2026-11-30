// Feature: contract-analysis, Property 4: Whitespace-variant documents produce identical outcomes
// **Validates: Requirements 9.6**

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { normalise, validate } from "@/analysis/validate";
import { MONSTER_TYPES, SEVERITIES } from "@/lib/types";

const NUM_RUNS = 200;

const wordArb = fc.stringMatching(/^[a-z]{3,10}$/);
const tokensArb = fc.array(wordArb, { minLength: 20, maxLength: 200 });

/** One whitespace run: 1..4 pieces of " ", "\t", "\n" or "\r\n". */
const wsRunArb = fc
  .array(fc.constantFrom(" ", "\t", "\n", "\r\n"), { minLength: 1, maxLength: 4 })
  .map((p) => p.join(""));

const optionalWsArb = fc.oneof(fc.constant(""), wsRunArb);

const validTextArb = fc
  .array(wordArb, { minLength: 1, maxLength: 4 })
  .map((w) => w.join(" "));

type RawFinding = Record<string, unknown>;

interface Case {
  base: string;
  padded: string;
  /** Findings with single-space quotes (used against the base text). */
  findingsA: RawFinding[];
  /** Same findings; some quotes re-spaced (used against the padded text). */
  findingsB: RawFinding[];
  respaced: boolean[];
}

const caseArb: fc.Arbitrary<Case> = tokensArb.chain((tokens) => {
  const base = tokens.join(" ");

  const paddedArb = fc
    .tuple(
      optionalWsArb,
      fc.array(wsRunArb, { minLength: tokens.length - 1, maxLength: tokens.length - 1 }),
      optionalWsArb,
    )
    .map(([lead, seps, trail]) => {
      let out = lead;
      tokens.forEach((t, i) => {
        out += t + (i < tokens.length - 1 ? seps[i] : "");
      });
      return out + trail;
    });

  // Contiguous word runs from the document; lengths 1..8 so some are too short.
  const docQuoteArb = fc
    .tuple(fc.nat({ max: tokens.length - 1 }), fc.integer({ min: 1, max: 8 }))
    .map(([start, len]) => tokens.slice(start, start + len).join(" "));

  const quoteArb: fc.Arbitrary<unknown> = fc.oneof(
    { arbitrary: docQuoteArb, weight: 6 },
    { arbitrary: fc.array(wordArb, { minLength: 4, maxLength: 8 }).map((w) => w.join(" ")), weight: 1 },
    { arbitrary: docQuoteArb.map((q) => q + " zzqxj"), weight: 1 },
    { arbitrary: fc.constantFrom("", "   "), weight: 1 },
  );

  const rewritesArb: fc.Arbitrary<unknown> = fc.oneof(
    { arbitrary: fc.array(validTextArb, { minLength: 2, maxLength: 3 }), weight: 6 },
    { arbitrary: fc.array(validTextArb, { minLength: 1, maxLength: 1 }), weight: 1 },
    { arbitrary: fc.array(validTextArb, { minLength: 4, maxLength: 4 }), weight: 1 },
    { arbitrary: fc.constant(["fine words here", "  "]), weight: 1 },
  );

  const badEnum = fc.constantFrom("dragon", "VAMPIRE", "vampire", "killer", "");

  const findingArb: fc.Arbitrary<RawFinding> = fc
    .record({
      quote: quoteArb,
      monsterType: fc.oneof(
        { arbitrary: fc.constantFrom(...MONSTER_TYPES), weight: 6 },
        { arbitrary: badEnum, weight: 1 },
      ),
      severity: fc.oneof(
        { arbitrary: fc.constantFrom(...SEVERITIES), weight: 6 },
        { arbitrary: badEnum, weight: 1 },
      ),
      rewrites: rewritesArb,
      dropField: fc.oneof(
        { arbitrary: fc.constant(""), weight: 8 },
        { arbitrary: fc.constantFrom("explanation", "whoItHurts", "curseLine"), weight: 1 },
      ),
    })
    .map(({ dropField, ...f }) => {
      const finding: RawFinding = {
        ...f,
        explanation: "x",
        whoItHurts: "y",
        curseLine: "z",
      };
      if (dropField !== "") delete finding[dropField];
      return finding;
    });

  const respaceArb = (len: number): fc.Arbitrary<{ flags: boolean[]; seps: string[][] }> =>
    fc.record({
      flags: fc.array(fc.boolean(), { minLength: len, maxLength: len }),
      seps: fc.array(fc.array(wsRunArb, { minLength: 12, maxLength: 12 }), {
        minLength: len,
        maxLength: len,
      }),
    });

  return fc
    .tuple(
      paddedArb,
      fc.array(findingArb, { minLength: 1, maxLength: 8 }),
    )
    .chain(([padded, findings]) =>
      respaceArb(findings.length).map(({ flags, seps }) => {
        // Unique marker per finding so accepted ones can be mapped back to an index.
        const findingsA: RawFinding[] = findings.map((f, i) => ({
          ...f,
          explanation: `e${i}`,
        }));
        const findingsB: RawFinding[] = findingsA.map((f, i) => {
          if (!flags[i] || typeof f.quote !== "string" || f.quote.trim() === "") {
            return { ...f };
          }
          const words = f.quote.split(" ");
          const quote = words.map((w, k) => (k === 0 ? w : seps[i][k % 12] + w)).join("");
          return { ...f, quote };
        });
        return { base, padded, findingsA, findingsB, respaced: flags };
      }),
    );
});

interface Summary {
  accepted: { index: number; monsterType: string; severity: string; quote: string }[];
  rejected: { index: number; reason: string; quote: string }[];
}

function summarise(findings: RawFinding[], text: string): Summary {
  const result = validate(findings, text);
  const accepted = result.accepted.map((f) => {
    // Round trip for this run's own text.
    expect(normalise(text.slice(f.startIndex, f.endIndex))).toBe(normalise(f.quote));
    return {
      index: Number(f.explanation.slice(1)),
      monsterType: f.monsterType,
      severity: f.severity,
      quote: f.quote,
    };
  });
  const rejected = result.rejected.map((r) => ({
    index: findings.indexOf(r.rawFinding as RawFinding),
    reason: r.reason,
    quote: r.quote,
  }));
  return { accepted, rejected };
}

describe("Property 4: Whitespace-variant documents produce identical outcomes", () => {
  it("base and whitespace-padded documents give the same verdicts per finding", () => {
    let acceptedCount = 0;
    let rejectedCount = 0;
    let respacedCount = 0;

    fc.assert(
      fc.property(caseArb, ({ base, padded, findingsA, findingsB, respaced }) => {
        const a = summarise(findingsA, base);
        const b = summarise(findingsB, padded);

        // Same accepted indices, same order, same type/severity per index.
        expect(b.accepted.map((x) => x.index)).toEqual(a.accepted.map((x) => x.index));
        expect(b.accepted.map((x) => x.monsterType)).toEqual(
          a.accepted.map((x) => x.monsterType),
        );
        expect(b.accepted.map((x) => x.severity)).toEqual(a.accepted.map((x) => x.severity));

        // Same rejected (index, reason) pairs, same order.
        expect(b.rejected.map((x) => [x.index, x.reason])).toEqual(
          a.rejected.map((x) => [x.index, x.reason]),
        );

        // Every finding is accounted for exactly once (nothing dropped by the cap here).
        expect(a.accepted.length + a.rejected.length).toBe(findingsA.length);

        // Quote text is only comparable where the quote was not re-spaced.
        a.accepted.forEach((x, k) => {
          if (!respaced[x.index]) expect(b.accepted[k].quote).toBe(x.quote);
        });
        a.rejected.forEach((x, k) => {
          if (!respaced[x.index]) expect(b.rejected[k].quote).toBe(x.quote);
        });

        acceptedCount += a.accepted.length;
        rejectedCount += a.rejected.length;
        respacedCount += respaced.filter(Boolean).length;
      }),
      { numRuns: NUM_RUNS },
    );

    expect(acceptedCount).toBeGreaterThanOrEqual(20);
    expect(rejectedCount).toBeGreaterThanOrEqual(20);
    expect(respacedCount).toBeGreaterThan(0);
  });
});
