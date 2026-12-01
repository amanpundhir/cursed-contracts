// Property 15: clause layout respects its line and length limits.
// Quotes mix letters, emoji (surrogate pairs), whitespace runs and long words.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { ELLIPSIS, layoutClauseLines } from "@/game/logic/layoutClause";

const CHARS = ["a", "b", "Z", "é", "😉", "🧛", " ", " ", "\n", "\t"];

const arbQuote: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...CHARS), { maxLength: 400 })
  .map((cs) => cs.join(""));

const arbOpts = fc.record({
  maxChars: fc.integer({ min: 1, max: 300 }),
  maxCharsPerLine: fc.integer({ min: 1, max: 60 }),
  maxLines: fc.integer({ min: 1, max: 30 }),
});

/**
 * "Sane" options: enough lines for any text of maxChars + 1 characters.
 * Greedy wrap fills every pair of neighbouring lines with at least one full
 * line width, so 2 × floor((maxChars + 1) / width) + 1 lines always suffice.
 */
const arbSaneOpts = fc
  .record({
    maxChars: fc.integer({ min: 1, max: 300 }),
    maxCharsPerLine: fc.integer({ min: 1, max: 60 }),
    extraLines: fc.nat({ max: 5 }),
  })
  .map(({ maxChars, maxCharsPerLine, extraLines }) => ({
    maxChars,
    maxCharsPerLine,
    maxLines: 2 * Math.floor((maxChars + 1) / maxCharsPerLine) + 1 + extraLines,
  }));

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const len = (s: string): number => Array.from(s).length;
const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();

describe("layoutClauseLines", () => {
  /**
   * Property 15: Clause layout respects its line and length limits
   * **Validates: Requirements 15.1, 15.3, 15.5**
   */
  it("Property 15: line, width and length limits hold; truncation ends with …; no split surrogate pairs", () => {
    fc.assert(
      fc.property(arbQuote, arbOpts, (quote, opts) => {
        const { lines, truncated } = layoutClauseLines(quote, opts);
        expect(lines.length).toBeLessThanOrEqual(opts.maxLines);
        for (const line of lines) {
          expect(len(line)).toBeLessThanOrEqual(opts.maxCharsPerLine);
          expect(line.length).toBeGreaterThan(0);
          expect(LONE_SURROGATE.test(line)).toBe(false);
        }
        const visible = lines.reduce((n, l) => n + len(l), 0);
        // Requirement 15.3: the first maxChars characters, then "…".
        expect(visible).toBeLessThanOrEqual(opts.maxChars + (truncated ? 1 : 0));
        if (truncated) {
          expect(lines[lines.length - 1].endsWith(ELLIPSIS)).toBe(true);
        } else {
          // Nothing lost: same characters once spaces are ignored.
          expect(lines.join("").replace(/ /g, "")).toBe(collapse(quote).replace(/ /g, ""));
        }
      }),
      { numRuns: 300 },
    );
  });

  it("Property 15: with sane options, truncated is true exactly when the quote is longer than maxChars", () => {
    fc.assert(
      fc.property(arbQuote, arbSaneOpts, (quote, opts) => {
        const { truncated } = layoutClauseLines(quote, opts);
        expect(truncated).toBe(len(collapse(quote)) > opts.maxChars);
      }),
      { numRuns: 300 },
    );
  });
});
