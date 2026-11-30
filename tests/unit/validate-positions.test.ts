import { describe, it, expect } from "vitest";
import {
  validate,
  normalise,
  buildNormToOrig,
  resolveQuotePosition,
} from "../../src/analysis/validate";

const Q = "The tenant shall pay a late fee of $50 per day"; // 46 chars

function raw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    quote: Q,
    monsterType: "Vampire",
    severity: "Curse",
    explanation: "Late fees add up quickly.",
    whoItHurts: "The renter",
    rewrites: ["Cap the fee at $50 total.", "Add a 5-day grace period."],
    curseLine: "Your gold drains away...",
    ...overrides,
  };
}

// Q appears twice; the gap ". " keeps the distance between starts even (48),
// so a hint can sit exactly midway.
const DUP = `Intro text. ${Q}. Some filler words here. ${Q}. The end.`;
const FIRST = DUP.indexOf(Q);
const SECOND = DUP.lastIndexOf(Q);

function startFor(text: string, extra: Record<string, unknown>): number | undefined {
  return validate([raw(extra)], text).accepted[0]?.startIndex;
}

describe("duplicate quotes: hint selection", () => {
  it("setup sanity: two distinct occurrences", () => {
    expect(SECOND).toBeGreaterThan(FIRST);
  });

  it("hint near the 2nd occurrence picks the 2nd", () => {
    expect(startFor(DUP, { startIndex: SECOND + 3 })).toBe(SECOND);
  });

  it("hint near the 1st occurrence picks the 1st", () => {
    expect(startFor(DUP, { startIndex: FIRST - 2 })).toBe(FIRST);
  });

  it("hint exactly midway ties to the earlier occurrence", () => {
    const text = `${Q}. ${Q}`; // starts 0 and 48
    expect((0 + text.lastIndexOf(Q)) % 2).toBe(0);
    const mid = text.lastIndexOf(Q) / 2;
    expect(startFor(text, { startIndex: mid })).toBe(0);
  });

  it.each([
    ["missing", undefined],
    ["1.5", 1.5],
    ['"5"', "5"],
    ["null", null],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ])("no usable hint (%s) picks the first occurrence", (_label, hint) => {
    const extra = hint === undefined ? {} : { startIndex: hint };
    expect(startFor(DUP, extra)).toBe(FIRST);
  });

  it("negative hint still picks a valid occurrence (the first)", () => {
    expect(startFor(DUP, { startIndex: -500 })).toBe(FIRST);
  });

  it("huge hint still picks a valid occurrence (the last)", () => {
    expect(startFor(DUP, { startIndex: 1e12 })).toBe(SECOND);
  });
});

describe("overlapping occurrences", () => {
  const QUOTE = "go go go go go go go"; // 7 words, 20 chars
  const TEXT = "go go go go go go go go"; // matches at 0 and 3 (overlapping)

  it("considers overlapping matches (hint selects the later one)", () => {
    const { accepted } = validate([raw({ quote: QUOTE, startIndex: 3 })], TEXT);
    expect(accepted).toHaveLength(1);
    expect(accepted[0].startIndex).toBe(3);
    expect(accepted[0].endIndex).toBe(TEXT.length);
  });

  it("without a hint picks the first overlapping match", () => {
    const { accepted } = validate([raw({ quote: QUOTE })], TEXT);
    expect(accepted[0].startIndex).toBe(0);
    expect(accepted[0].endIndex).toBe(20);
  });
});

describe("round-trip invariant on accepted findings", () => {
  const docs: Array<[string, string, string]> = [
    ["leading whitespace", `   \n\t  ${Q} and more words follow.`, Q],
    [
      "multi-space/tab/newline runs inside the quote",
      `Header\n\nThe tenant   shall\tpay a\n\n late fee   of $50 per day.\nTail`,
      Q,
    ],
    ["quote at the very start", `${Q} then more text`, Q],
    ["quote at the very end", `Some preamble. ${Q}`, Q],
    ["quote at start and end with surrounding whitespace", `  \n${Q}\n\n  `, Q],
  ];

  it.each(docs)("%s", (_label, text, quote) => {
    const { accepted, rejected } = validate([raw({ quote })], text);
    expect(rejected).toEqual([]);
    expect(accepted).toHaveLength(1);
    const f = accepted[0];
    expect(normalise(text.slice(f.startIndex, f.endIndex))).toBe(normalise(f.quote));
  });

  it("holds for both occurrences of a duplicate", () => {
    for (const hint of [FIRST, SECOND]) {
      const f = validate([raw({ startIndex: hint })], DUP).accepted[0];
      expect(normalise(DUP.slice(f.startIndex, f.endIndex))).toBe(Q);
    }
  });
});

describe("positions refer to the ORIGINAL text", () => {
  const TEXT = "   Intro\n\n\n  The tenant shall   pay\ta late fee of $50 per day end";
  const RAW_SPAN = "The tenant shall   pay\ta late fee of $50 per day";

  it("slice of the original equals the raw span, whitespace intact", () => {
    const f = validate([raw()], TEXT).accepted[0];
    expect(TEXT.slice(f.startIndex, f.endIndex)).toBe(RAW_SPAN);
  });

  it("differs from the offsets in the normalised text", () => {
    const f = validate([raw()], TEXT).accepted[0];
    const normStart = normalise(TEXT).indexOf(Q);
    expect(normStart).toBeGreaterThanOrEqual(0);
    expect(f.startIndex).not.toBe(normStart);
    expect(f.endIndex).not.toBe(normStart + Q.length);
  });
});

describe("LLM-supplied positions are overwritten", () => {
  it("overwrites wrong startIndex and endIndex", () => {
    const text = `Preamble. ${Q} done`;
    const f = validate([raw({ startIndex: 1, endIndex: 2 })], text).accepted[0];
    expect(f.startIndex).toBe(text.indexOf(Q));
    expect(f.endIndex).toBe(text.indexOf(Q) + Q.length);
  });

  it("recomputes endIndex even when only a (good) startIndex is supplied", () => {
    const f = validate([raw({ startIndex: SECOND, endIndex: 9999 })], DUP).accepted[0];
    expect(f.endIndex).toBe(SECOND + Q.length);
  });
});

describe("resolveQuotePosition: defensive failure paths", () => {
  const text = `Preamble.\n\n${Q} done`;
  const normText = normalise(text);
  const map = buildNormToOrig(text);

  it("resolves correctly with a consistent map", () => {
    const r = resolveQuotePosition(text, normText, map, Q, undefined);
    expect(r).toEqual({ startIndex: text.indexOf(Q), endIndex: text.indexOf(Q) + Q.length });
  });

  it("returns null for a shifted (corrupt) map", () => {
    const shifted = map.map((x) => x + 1);
    expect(resolveQuotePosition(text, normText, shifted, Q, undefined)).toBeNull();
  });

  it("returns null when the map length does not match the normalised text", () => {
    expect(resolveQuotePosition(text, normText, map.slice(0, -3), Q, undefined)).toBeNull();
    expect(resolveQuotePosition(text, normText, [], Q, undefined)).toBeNull();
  });

  it("returns null when the map points past the end of the text", () => {
    const huge = map.map((x) => x + 10_000);
    expect(resolveQuotePosition(text, normText, huge, Q, undefined)).toBeNull();
  });

  it("returns null when the quote is absent or empty", () => {
    expect(resolveQuotePosition(text, normText, map, "not in the text at all", 0)).toBeNull();
    expect(resolveQuotePosition(text, normText, map, "", 0)).toBeNull();
  });

  it("never throws on a map containing garbage", () => {
    const garbage = map.map(() => Number.NaN);
    expect(() => resolveQuotePosition(text, normText, garbage, Q, 5)).not.toThrow();
    expect(resolveQuotePosition(text, normText, garbage, Q, 5)).toBeNull();
  });
});

describe("validate never throws on odd documents", () => {
  it.each([
    ["empty", ""],
    ["only whitespace", " \n\t "],
    ["non-breaking spaces", `a\u00a0b ${Q}\u00a0end`],
  ])("%s", (_label, text) => {
    expect(() => validate([raw(), raw({ startIndex: 1e12 })], text)).not.toThrow();
  });

  it("non-string document is treated as empty", () => {
    const r = validate([raw()], undefined as unknown as string);
    expect(r.accepted).toEqual([]);
    expect(r.rejected[0].reason).toBe("quote-not-found");
  });
});
