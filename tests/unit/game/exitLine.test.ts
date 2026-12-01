// Exit line: exact strings for 0 and 1 following ghosts (Requirement 17.2).
// The plural case is Property 11.

import { describe, it, expect } from "vitest";
import { buildExitLine } from "@/game/logic/exitLine";

describe("buildExitLine", () => {
  it("says the house lets you go when no ghost follows", () => {
    expect(buildExitLine(0)).toBe("No ghosts follow you. The house lets you go.");
  });

  it("uses the singular line for one ghost", () => {
    expect(buildExitLine(1)).toBe("1 ghost follows you out…");
  });
});
