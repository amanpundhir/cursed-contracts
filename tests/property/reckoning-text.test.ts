// Feature: reckoning-and-flow, Property 9: Play time wording
// Property-based test for formatPlayTime in src/lib/format.ts.
// **Validates: Requirements 9.4**

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatPlayTime } from "@/lib/format";

// Strict shape: "about M min", "about S sec" or "about M min S sec".
// No leading zeros, single spaces, nothing else.
const SHAPE = /^about (?:([1-9]\d*) min(?: ([1-9]|[1-5]\d) sec)?|(0|[1-9]|[1-5]\d) sec)$/;

/** Reads the wording back into a total number of seconds, or null if malformed. */
function parseBack(text: string): { total: number; secPart: number | null } | null {
  const m = SHAPE.exec(text);
  if (!m) return null;
  if (m[1] !== undefined) {
    const mins = Number(m[1]);
    const secs = m[2] !== undefined ? Number(m[2]) : null;
    return { total: mins * 60 + (secs ?? 0), secPart: secs };
  }
  const secs = Number(m[3]);
  return { total: secs, secPart: secs };
}

describe("formatPlayTime", () => {
  it("Property 9: wording starts with 'about ', reads back to the same total, seconds part in 1..59 when present", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3600 }), (sec) => {
        const text = formatPlayTime(sec);
        expect(text.startsWith("about ")).toBe(true);
        const parsed = parseBack(text);
        expect(parsed).not.toBeNull();
        expect(parsed!.total).toBe(sec);
        // A seconds part only appears alone (0..59, with 0 only for a zero total)
        // or after minutes (1..59).
        if (parsed!.secPart !== null && sec >= 60) {
          expect(parsed!.secPart).toBeGreaterThanOrEqual(1);
          expect(parsed!.secPart).toBeLessThanOrEqual(59);
        }
        if (sec > 0 && parsed!.secPart !== null) {
          expect(parsed!.secPart).toBeGreaterThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("Property 9 (rounding): fractional inputs in 0..180 read back to the rounded value", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 180, noNaN: true }), (sec) => {
        const parsed = parseBack(formatPlayTime(sec));
        expect(parsed).not.toBeNull();
        expect(parsed!.total).toBe(Math.round(sec));
      }),
      { numRuns: 200 },
    );
  });

  it("examples from the doc comment", () => {
    expect(formatPlayTime(135)).toBe("about 2 min 15 sec");
    expect(formatPlayTime(180)).toBe("about 3 min");
    expect(formatPlayTime(45)).toBe("about 45 sec");
    expect(formatPlayTime(0)).toBe("about 0 sec");
    expect(formatPlayTime(-5)).toBe("about 0 sec");
    expect(formatPlayTime(Number.NaN)).toBe("about 0 sec");
  });
});
