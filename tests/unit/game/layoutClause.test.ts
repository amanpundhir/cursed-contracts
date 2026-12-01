// Clause layout and scripted time: concrete examples (Requirements 15.3, 15.5, 18.1).

import { describe, it, expect } from "vitest";
import {
  layoutClauseLines,
  overflowNote,
  WALL_QUOTE_MAX_CHARS,
} from "@/game/logic/layoutClause";
import { PART_BUDGET, scriptedTime, TIME_CAP_SEC } from "@/game/logic/scriptedTime";
import type { LevelDescription, RoomPlan } from "@/lib/types";

const wide = { maxChars: WALL_QUOTE_MAX_CHARS, maxCharsPerLine: 40, maxLines: 20 };

describe("layoutClauseLines", () => {
  it("wraps on word boundaries and collapses whitespace", () => {
    const { lines, truncated } = layoutClauseLines("The  tenant\nshall pay\tall fees.", {
      ...wide,
      maxCharsPerLine: 12,
    });
    expect(lines).toEqual(["The tenant", "shall pay", "all fees."]);
    expect(truncated).toBe(false);
  });

  it("hard-breaks a word longer than a line", () => {
    const { lines } = layoutClauseLines("abcdefghij xy", { ...wide, maxCharsPerLine: 4 });
    expect(lines).toEqual(["abcd", "efgh", "ij", "xy"]);
  });

  it("keeps the first 240 characters and adds …", () => {
    const quote = "a".repeat(300);
    const { lines, truncated } = layoutClauseLines(quote, wide);
    expect(truncated).toBe(true);
    expect(lines.join("")).toBe("a".repeat(240) + "…");
  });

  it("does not truncate a 240-character quote", () => {
    const { lines, truncated } = layoutClauseLines("a".repeat(240), wide);
    expect(truncated).toBe(false);
    expect(lines.join("")).toBe("a".repeat(240));
  });

  it("counts an emoji as one character and never splits it", () => {
    const { lines } = layoutClauseLines("ab😉cd", { ...wide, maxCharsPerLine: 3 });
    expect(lines).toEqual(["ab😉", "cd"]);
  });

  it("cuts the last line to fit … when lines run out", () => {
    const { lines, truncated } = layoutClauseLines("one two three four", {
      ...wide,
      maxCharsPerLine: 5,
      maxLines: 2,
    });
    expect(truncated).toBe(true);
    expect(lines).toEqual(["one", "two…"]);
  });

  it("returns no lines for an empty quote", () => {
    expect(layoutClauseLines("  \n ", wide)).toEqual({ lines: [], truncated: false });
  });
});

describe("overflowNote", () => {
  it("names how many clauses are in Read the walls", () => {
    expect(overflowNote(3)).toBe("+3 more in Read the walls");
  });
});

describe("scriptedTime", () => {
  const level = (n: number): LevelDescription =>
    ({ rooms: Array.from({ length: n }, () => ({}) as RoomPlan) }) as LevelDescription;

  it("is 30 s with no rooms and 74 s with 4 rooms", () => {
    expect(PART_BUDGET).toEqual({ arrival: 15, glide: 3, rise: 3, resolve: 2, exit: 15 });
    expect(scriptedTime(level(0))).toBe(30);
    expect(scriptedTime(level(4))).toBe(74);
    expect(TIME_CAP_SEC).toBe(180);
  });
});
