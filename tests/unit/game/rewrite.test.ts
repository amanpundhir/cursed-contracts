// "Rewrite n" button -> zero-based rewrite index (Requirement 5.1).

import { describe, it, expect } from "vitest";
import { rewriteNumberToIndex } from "@/game/logic/rewrite";

describe("rewriteNumberToIndex", () => {
  it.each([
    [1, 0],
    [2, 1],
    [3, 2],
  ])("maps Rewrite %i to index %i", (n, index) => {
    expect(rewriteNumberToIndex(n)).toBe(index);
  });
});
