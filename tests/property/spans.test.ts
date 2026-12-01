// Property tests for the Span_Splitter (reckoning-and-flow spec, design §10).

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  dominantIndex,
  firstSegmentByFinding,
  segmentLabel,
  splitSpans,
  type Segment,
} from "@/reckoning/spans";
import type { Finding } from "@/lib/types";
import { arbSpanCase } from "./arbitraries/reckoning";

const NUM_RUNS = 200;

/**
 * Independent oracle for Placed_Finding (does not use isPlaced from src/):
 * integer start and end with 0 <= start < end <= text length.
 */
function placedSpan(f: Finding, length: number): { start: number; end: number } | null {
  const raw = f as unknown as Record<string, unknown>;
  const start = raw.startIndex;
  const end = raw.endIndex;
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || start >= end || end > length) return null;
  return { start, end };
}

function placedIndexes(text: string, findings: readonly Finding[]): number[] {
  const out: number[] = [];
  findings.forEach((f, i) => {
    if (placedSpan(f, text.length) !== null) out.push(i);
  });
  return out;
}

/** Position of the Segment containing code unit `c`. Segments must tile the text. */
function segmentAt(segments: readonly Segment[], c: number): number {
  return segments.findIndex((s) => s.start <= c && c < s.end);
}

describe("Property 1: Span tiling", () => {
  // Feature: reckoning-and-flow, Property 1: Span tiling
  /** **Validates: Requirements 16.1, 16.2, 16.3, 16.10, 16.11, 15.1, 31.2, 31.3** */
  it("tiles the text with non-empty, ordered Segments, deterministically and without mutating input", () => {
    fc.assert(
      fc.property(arbSpanCase, ({ text, findings }) => {
        const before = structuredClone(findings);
        const segments = splitSpans(text, findings);

        // Input not changed.
        expect(findings).toEqual(before);

        if (text.length === 0) {
          expect(segments).toEqual([]);
        } else {
          expect(segments.length).toBeGreaterThan(0);
          expect(segments[0].start).toBe(0);
          expect(segments[segments.length - 1].end).toBe(text.length);
          segments.forEach((s, k) => {
            expect(s.start).toBeLessThan(s.end);
            if (k > 0) expect(s.start).toBe(segments[k - 1].end);
            expect(s.text).toBe(text.slice(s.start, s.end));
          });
          expect(segments.map((s) => s.text).join("")).toBe(text);
        }

        // Deterministic.
        expect(splitSpans(text, findings)).toEqual(segments);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 2: Exact coverage", () => {
  // Feature: reckoning-and-flow, Property 2: Exact coverage
  /** **Validates: Requirements 16.4, 16.5, 16.6, 16.7, 16.8, 15.5, 15.9, 31.4, 31.5** */
  it("lists exactly the Placed_Findings covering each Segment, per code unit", () => {
    fc.assert(
      fc.property(arbSpanCase, ({ text, findings }) => {
        let segments: Segment[] = [];
        expect(() => {
          segments = splitSpans(text, findings);
        }).not.toThrow();

        const placed = new Set(placedIndexes(text, findings));

        // Segment-level: ascending, and equal to the placed spans that contain it.
        for (const s of segments) {
          const sorted = [...s.findingIndexes].sort((a, b) => a - b);
          expect(s.findingIndexes).toEqual(sorted);
          expect(new Set(s.findingIndexes).size).toBe(s.findingIndexes.length);
          const expected: number[] = [];
          findings.forEach((f, i) => {
            const span = placedSpan(f, text.length);
            if (span !== null && span.start <= s.start && s.end <= span.end) expected.push(i);
          });
          expect(s.findingIndexes).toEqual(expected);
          for (const i of s.findingIndexes) expect(placed.has(i)).toBe(true);
        }

        // Per-code-unit oracle: covering set at c equals the containing Segment's list.
        for (let c = 0; c < text.length; c++) {
          const covering: number[] = [];
          findings.forEach((f, i) => {
            const span = placedSpan(f, text.length);
            if (span !== null && span.start <= c && c < span.end) covering.push(i);
          });
          const k = segmentAt(segments, c);
          expect(k).toBeGreaterThanOrEqual(0);
          expect(segments[k].findingIndexes).toEqual(covering);
        }

        // firstSegmentByFinding: every Placed_Finding maps to the Segment starting at its startIndex.
        const first = firstSegmentByFinding(segments);
        expect([...first.keys()].sort((a, b) => a - b)).toEqual([...placed]);
        for (const i of placed) {
          const span = placedSpan(findings[i], text.length);
          const position = first.get(i);
          expect(position).toBeDefined();
          expect(segments[position as number].start).toBe(span?.start);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("Property 3: Segment count and merging", () => {
  // Feature: reckoning-and-flow, Property 3: Segment count and merging
  /** **Validates: Requirements 16.9, 31.6** */
  it("produces at most 2P+1 non-empty Segments with no equal neighbours", () => {
    fc.assert(
      fc.property(arbSpanCase, ({ text, findings }) => {
        const segments = splitSpans(text, findings);
        const p = placedIndexes(text, findings).length;
        expect(segments.length).toBeLessThanOrEqual(2 * p + 1);
        for (const s of segments) expect(s.end - s.start).toBeGreaterThan(0);
        for (let k = 1; k < segments.length; k++) {
          expect(segments[k].findingIndexes).not.toEqual(segments[k - 1].findingIndexes);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

// ── Property 4 helpers (local, independent of src/) ────────────────

/** Oracle severity rank: Killer > Curse > Haunting. */
const SEVERITY_RANK: Record<string, number> = { Haunting: 0, Curse: 1, Killer: 2 };

/** Oracle display names, written out here rather than read from MONSTERS. */
const MONSTER_NAME: Record<string, string> = {
  Vampire: "Vampire",
  Zombie: "Zombie",
  Phantom: "Phantom",
  Mummy: "Mummy",
  Werewolf: "Werewolf",
  "easter-egg": "Easter egg",
};

const PERCHED_PHRASE = "ghost still perched";

/** Highest severity wins; among equals the lowest index wins. Order of `indexes` is irrelevant. */
function oracleDominant(indexes: readonly number[], findings: readonly Finding[]): number {
  const sorted = [...indexes].sort((a, b) => a - b);
  let best = sorted[0];
  for (const i of sorted) {
    if (SEVERITY_RANK[findings[i].severity] > SEVERITY_RANK[findings[best].severity]) best = i;
  }
  return best;
}

/** A span case plus a non-empty covering set in arbitrary order (when there are findings). */
const arbCoveringCase = arbSpanCase
  .filter(({ findings }) => findings.length > 0)
  .chain(({ text, findings }) =>
    fc
      .shuffledSubarray(
        findings.map((_, i) => i),
        { minLength: 1 },
      )
      .map((indexes) => ({ text, findings, indexes })),
  );

describe("Property 4: Dominant finding and segment label", () => {
  // Feature: reckoning-and-flow, Property 4: Dominant finding and segment label
  /** **Validates: Requirements 15.2, 15.3, 15.8** */
  it("dominantIndex picks the highest severity, lowest index on ties, for any covering set", () => {
    fc.assert(
      fc.property(arbCoveringCase, ({ findings, indexes }) => {
        const got = dominantIndex(indexes, findings);
        expect(indexes).toContain(got);
        expect(got).toBe(oracleDominant(indexes, findings));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  // Feature: reckoning-and-flow, Property 4: Dominant finding and segment label
  /** **Validates: Requirements 15.2, 15.3, 15.8** */
  it("every highlighted Segment's label names each covering monster and severity, perched phrase iff requested", () => {
    fc.assert(
      fc.property(arbSpanCase, fc.boolean(), ({ text, findings }, perched) => {
        const segments = splitSpans(text, findings);
        for (const s of segments) {
          if (s.findingIndexes.length === 0) continue;

          expect(dominantIndex(s.findingIndexes, findings)).toBe(
            oracleDominant(s.findingIndexes, findings),
          );

          const label = segmentLabel(s, findings, perched);
          const textPart = `: ${s.text.slice(0, 80)}`;
          expect(label.endsWith(textPart)).toBe(true);
          // Only inspect the descriptive head so contract text cannot fake a match.
          const head = label.slice(0, label.length - textPart.length);
          for (const i of s.findingIndexes) {
            const f = findings[i];
            expect(head).toContain(`${MONSTER_NAME[f.monsterType]} ${f.severity}`);
          }
          expect(head.includes(PERCHED_PHRASE)).toBe(perched);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
