import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Finding, LevelDescription, RoomPlan } from "@/lib/types";

const finding = {
  quote: "We may change these terms at any time.",
  startIndex: 0,
  endIndex: 38,
  monsterType: "Werewolf",
  severity: "Curse",
  explanation: "They can rewrite the deal whenever they like.",
  whoItHurts: "The signer",
  rewrites: ["Changes need 30 days notice.", "Changes need your consent."],
  curseLine: "Your words shall shift!",
} satisfies Finding;

const room = {
  monsterType: "Werewolf",
  bossFinding: finding,
  wallFindings: [],
} satisfies RoomPlan;

const level = {
  documentTitle: "Sample",
  documentType: "lease",
  otherPartyName: "Landlord",
  path: "haunted-house",
  curseScore: 10,
  verdict: "Negotiate first",
  rooms: [room],
  hallwayFindings: [],
  allFindings: [finding],
  estimatedDurationSec: 75,
} satisfies LevelDescription;

describe("LevelDescription types", () => {
  it("accepts a valid LevelDescription literal", () => {
    expect(level.rooms).toHaveLength(1);
    expect(level.rooms[0].bossFinding).toBe(finding);
  });

  it("RoomPlan monsterType rejects easter-egg", () => {
    // @ts-expect-error "easter-egg" is not a valid room monster type
    const bad: RoomPlan["monsterType"] = "easter-egg";
    expect(bad).toBe("easter-egg"); // runtime has no check; the compiler does
  });

  it("src/lib/types.ts has no import path containing analysis/", () => {
    const text = readFileSync(
      resolve(process.cwd(), "src/lib/types.ts"),
      "utf8",
    );
    const importPaths = [
      ...text.matchAll(/(?:from\s+|import\s*\(?\s*)["']([^"']+)["']/g),
    ].map((m) => m[1]);
    expect(importPaths.filter((p) => p.includes("analysis/"))).toEqual([]);
  });
});
