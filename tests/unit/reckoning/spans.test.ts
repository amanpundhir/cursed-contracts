// Unit tests for the Span_Splitter in src/reckoning/spans.ts (design §10),
// plus the one-connection-rule import check for every file in src/reckoning/.
// Requirements: 15.2, 15.8, 16.1, 16.6, 16.7, 16.8, 16.11, 30.1
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  dominantIndex,
  firstSegmentByFinding,
  isPlaced,
  segmentLabel,
  splitSpans,
  type Segment,
} from "@/reckoning/spans";
import type { Finding, MonsterType, Severity } from "@/lib/types";

// 26 characters, easy to reason about: index i holds the i-th letter.
const TEXT = "abcdefghijklmnopqrstuvwxyz";

function finding(
  startIndex: number,
  endIndex: number,
  monsterType: MonsterType = "Vampire",
  severity: Severity = "Curse",
): Finding {
  return {
    quote: "q",
    startIndex,
    endIndex,
    monsterType,
    severity,
    explanation: "e",
    whoItHurts: "w",
    rewrites: ["r1", "r2"],
    curseLine: "c",
  };
}

/** Compact view of segments for readable expectations. */
function shape(segments: Segment[]): [number, number, number[]][] {
  return segments.map((s) => [s.start, s.end, s.findingIndexes]);
}

function expectTiling(text: string, segments: Segment[]): void {
  expect(segments.length).toBeGreaterThan(0);
  expect(segments[0].start).toBe(0);
  expect(segments[segments.length - 1].end).toBe(text.length);
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k];
    expect(s.start).toBeLessThan(s.end);
    expect(s.text).toBe(text.slice(s.start, s.end));
    if (k > 0) expect(s.start).toBe(segments[k - 1].end);
  }
  expect(segments.map((s) => s.text).join("")).toBe(text);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

describe("splitSpans", () => {
  it("returns [] for empty text, with or without findings", () => {
    expect(splitSpans("", [])).toEqual([]);
    expect(splitSpans("", [finding(0, 1)])).toEqual([]);
  });

  it("returns one unhighlighted segment when there are no findings", () => {
    const segments = splitSpans(TEXT, []);
    expect(segments).toEqual([
      { start: 0, end: 26, text: TEXT, findingIndexes: [] },
    ]);
  });

  it("splits around a single finding", () => {
    const segments = splitSpans(TEXT, [finding(5, 10)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 10, [0]],
      [10, 26, []],
    ]);
    expect(segments[1].text).toBe("fghij");
    expectTiling(TEXT, segments);
  });

  it("keeps adjacent findings apart with no shared character", () => {
    const segments = splitSpans(TEXT, [finding(5, 10), finding(10, 15)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 10, [0]],
      [10, 15, [1]],
      [15, 26, []],
    ]);
    expectTiling(TEXT, segments);
  });

  it("cuts overlapping findings at every boundary", () => {
    const segments = splitSpans(TEXT, [finding(5, 12), finding(8, 15)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 8, [0]],
      [8, 12, [0, 1]],
      [12, 15, [1]],
      [15, 26, []],
    ]);
    expectTiling(TEXT, segments);
  });

  it("handles a nested finding", () => {
    const segments = splitSpans(TEXT, [finding(5, 20), finding(8, 12)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 8, [0]],
      [8, 12, [0, 1]],
      [12, 20, [0]],
      [20, 26, []],
    ]);
    expectTiling(TEXT, segments);
  });

  it("lists findings in ascending index order even when the later one starts first", () => {
    const segments = splitSpans(TEXT, [finding(8, 12), finding(5, 20)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 8, [1]],
      [8, 12, [0, 1]],
      [12, 20, [1]],
      [20, 26, []],
    ]);
  });

  it("puts identical spans in one segment listing both indexes", () => {
    const segments = splitSpans(TEXT, [finding(5, 10), finding(5, 10)]);
    expect(shape(segments)).toEqual([
      [0, 5, []],
      [5, 10, [0, 1]],
      [10, 26, []],
    ]);
  });

  it("handles a finding at the very start", () => {
    const segments = splitSpans(TEXT, [finding(0, 4)]);
    expect(shape(segments)).toEqual([
      [0, 4, [0]],
      [4, 26, []],
    ]);
    expectTiling(TEXT, segments);
  });

  it("handles a finding at the very end", () => {
    const segments = splitSpans(TEXT, [finding(20, 26)]);
    expect(shape(segments)).toEqual([
      [0, 20, []],
      [20, 26, [0]],
    ]);
    expectTiling(TEXT, segments);
  });

  it("handles a finding covering the whole text", () => {
    expect(shape(splitSpans(TEXT, [finding(0, 26)]))).toEqual([[0, 26, [0]]]);
  });

  describe("Unplaced_Findings are ignored", () => {
    const missing = (() => {
      const f: Partial<Finding> = finding(0, 0);
      delete f.startIndex;
      delete f.endIndex;
      return f as Finding;
    })();
    const cases: [string, Finding][] = [
      ["negative start", finding(-1, 5)],
      ["reversed", finding(10, 5)],
      ["empty", finding(5, 5)],
      ["beyond the end", finding(20, 27)],
      ["fractional start", finding(1.5, 5)],
      ["NaN end", finding(2, Number.NaN)],
      ["Infinity end", finding(2, Number.POSITIVE_INFINITY)],
      ["missing fields", missing],
    ];

    for (const [name, bad] of cases) {
      it(`${name}: isPlaced is false and no segment covers it`, () => {
        expect(isPlaced(bad, TEXT.length)).toBe(false);
        const segments = splitSpans(TEXT, [bad, finding(5, 10)]);
        expect(shape(segments)).toEqual([
          [0, 5, []],
          [5, 10, [1]],
          [10, 26, []],
        ]);
        expectTiling(TEXT, segments);
      });
    }

    it("only unplaced findings gives one unhighlighted segment", () => {
      const segments = splitSpans(
        TEXT,
        cases.map(([, f]) => f),
      );
      expect(shape(segments)).toEqual([[0, 26, []]]);
    });
  });

  it("isPlaced accepts boundary spans", () => {
    expect(isPlaced(finding(0, 26), 26)).toBe(true);
    expect(isPlaced(finding(25, 26), 26)).toBe(true);
    expect(isPlaced(finding(0, 1), 0)).toBe(false);
  });

  it("does not mutate a deep-frozen input", () => {
    const findings = deepFreeze([finding(5, 12), finding(8, 15), finding(-3, 2)]);
    const before = structuredClone(findings);
    expect(() => splitSpans(TEXT, findings)).not.toThrow();
    expect(findings).toEqual(before);
  });

  it("returns deep-equal results on repeated calls", () => {
    const findings = [finding(5, 12), finding(8, 15)];
    expect(splitSpans(TEXT, findings)).toEqual(splitSpans(TEXT, findings));
  });
});

describe("dominantIndex", () => {
  const findings = [
    finding(0, 5, "Vampire", "Curse"),
    finding(0, 5, "Zombie", "Killer"),
    finding(0, 5, "Phantom", "Haunting"),
    finding(0, 5, "Mummy", "Killer"),
    finding(0, 5, "easter-egg", "Curse"),
  ];

  it("returns -1 for no indexes", () => {
    expect(dominantIndex([], findings)).toBe(-1);
  });

  it("picks the highest severity", () => {
    expect(dominantIndex([0, 1, 2], findings)).toBe(1);
    expect(dominantIndex([0, 2], findings)).toBe(0);
  });

  it("breaks ties with the lowest index, whatever the input order", () => {
    expect(dominantIndex([1, 3], findings)).toBe(1);
    expect(dominantIndex([3, 1], findings)).toBe(1);
    expect(dominantIndex([4, 0], findings)).toBe(0);
  });

  it("returns the only index when there is one", () => {
    expect(dominantIndex([2], findings)).toBe(2);
  });
});

describe("segmentLabel", () => {
  const findings = [
    finding(0, 120, "Vampire", "Killer"),
    finding(0, 120, "Werewolf", "Curse"),
  ];
  const longText = "Landlord may also deduct " + "x".repeat(200);
  const segment: Segment = {
    start: 0,
    end: longText.length,
    text: longText,
    findingIndexes: [0, 1],
  };

  it("lists every covering monster and severity", () => {
    expect(segmentLabel(segment, findings, false)).toBe(
      `Vampire Killer and Werewolf Curse: ${longText.slice(0, 80)}`,
    );
  });

  it("mentions a perched ghost when asked", () => {
    const label = segmentLabel(segment, findings, true);
    expect(label).toBe(
      `Vampire Killer and Werewolf Curse, ghost still perched: ${longText.slice(0, 80)}`,
    );
  });

  it("uses the display name for the easter egg", () => {
    const egg = [finding(0, 5, "easter-egg", "Haunting")];
    const s: Segment = { start: 0, end: 5, text: "abcde", findingIndexes: [0] };
    expect(segmentLabel(s, egg, false)).toBe("Easter egg Haunting: abcde");
  });
});

describe("firstSegmentByFinding", () => {
  it("is empty for no segments or no highlights", () => {
    expect(firstSegmentByFinding([]).size).toBe(0);
    expect(firstSegmentByFinding(splitSpans(TEXT, [])).size).toBe(0);
  });

  it("maps each finding to the first segment it covers", () => {
    // Segments: [0,5) [], [5,8) [0], [8,12) [0,1], [12,15) [1], [15,26) []
    const segments = splitSpans(TEXT, [finding(5, 12), finding(8, 15)]);
    const first = firstSegmentByFinding(segments);
    expect([...first.entries()].sort((a, b) => a[0] - b[0])).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("leaves out Unplaced_Findings", () => {
    const segments = splitSpans(TEXT, [finding(-1, 3), finding(5, 10)]);
    const first = firstSegmentByFinding(segments);
    expect(first.has(0)).toBe(false);
    expect(first.get(1)).toBe(1);
  });
});

describe("one-connection rule for src/reckoning/", () => {
  const dir = fileURLToPath(new URL("../../../src/reckoning/", import.meta.url));

  function listFiles(root: string): string[] {
    return readdirSync(root).flatMap((name) => {
      const full = join(root, name);
      if (statSync(full).isDirectory()) return listFiles(full);
      return /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
  }

  function importSpecifiers(source: string): string[] {
    const specs: string[] = [];
    const patterns = [
      /\bfrom\s+["']([^"']+)["']/g,
      /\bimport\s+["']([^"']+)["']/g,
      /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
      /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    ];
    for (const re of patterns) {
      for (const m of source.matchAll(re)) specs.push(m[1]);
    }
    return specs;
  }

  const files = listFiles(dir);

  it("finds the reckoning source files", () => {
    expect(files.some((f) => f.endsWith("spans.ts"))).toBe(true);
  });

  it("no file imports from analysis, @google/genai or @/level", () => {
    const forbidden = /(^|[/@])analysis(\/|$)|^@google\/genai|^@\/level(\/|$)|(^|\/)level(\/|$)/;
    const offenders: string[] = [];
    for (const file of files) {
      for (const spec of importSpecifiers(readFileSync(file, "utf8"))) {
        if (forbidden.test(spec)) offenders.push(`${file}: ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("spans.ts imports only @/lib/types and @/lib/monsters", () => {
    const source = readFileSync(join(dir, "spans.ts"), "utf8");
    const specs = importSpecifiers(source);
    expect(specs.length).toBeGreaterThan(0);
    for (const spec of specs) {
      expect(["@/lib/types", "@/lib/monsters"]).toContain(spec);
    }
  });
});
