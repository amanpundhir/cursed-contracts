// Encounter choices shared by the HUD and the 3D scene (Requirements 14.4, 14.5, 20.1).
import { describe, it, expect } from "vitest";
import { encounterMenu } from "@/game/state/encounter";

describe("encounterMenu", () => {
  it('offers "Banish it" (opens the rewrites) and "Let it be"', () => {
    expect(encounterMenu(2, false)).toEqual([
      { label: "Banish it", effect: { kind: "open-rewrites" } },
      { label: "Let it be", effect: { kind: "action", action: { type: "let-it-be" } } },
    ]);
  });

  it('lists "Rewrite 1", "Rewrite 2" and "Back" for two rewrites', () => {
    expect(encounterMenu(2, true)).toEqual([
      { label: "Rewrite 1", effect: { kind: "action", action: { type: "banish", rewriteNumber: 1 } } },
      { label: "Rewrite 2", effect: { kind: "action", action: { type: "banish", rewriteNumber: 2 } } },
      { label: "Back", effect: { kind: "back" } },
    ]);
  });

  it('adds "Rewrite 3" only when there are three rewrites', () => {
    expect(encounterMenu(3, true).map((i) => i.label)).toEqual(["Rewrite 1", "Rewrite 2", "Rewrite 3", "Back"]);
    expect(encounterMenu(2, true).map((i) => i.label)).not.toContain("Rewrite 3");
  });
});
