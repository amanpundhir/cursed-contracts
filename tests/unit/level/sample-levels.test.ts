import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateLevel } from "@/level/generate";
import type { AnalysisResult, LevelDescription } from "@/lib/types";

const SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;

function dir(slug: string): string {
  return resolve(__dirname, "../../../src/samples", slug);
}

function loadLevel(slug: string): LevelDescription {
  return JSON.parse(
    readFileSync(resolve(dir(slug), "level.json"), "utf8"),
  ) as LevelDescription;
}

function loadAnalysis(slug: string): AnalysisResult {
  return JSON.parse(
    readFileSync(resolve(dir(slug), "analysis.json"), "utf8"),
  ) as AnalysisResult;
}

describe("sample level.json files", () => {
  describe.each(SLUGS)("%s", (slug) => {
    it("exists, parses, and has every LevelDescription field with the right type", () => {
      expect(existsSync(resolve(dir(slug), "level.json"))).toBe(true);
      const level = loadLevel(slug) as unknown as Record<string, unknown>;
      expect(typeof level.documentTitle).toBe("string");
      expect(typeof level.documentType).toBe("string");
      expect(typeof level.otherPartyName).toBe("string");
      expect(["haunted-house", "sunrise"]).toContain(level.path);
      expect(typeof level.curseScore).toBe("number");
      expect(typeof level.verdict).toBe("string");
      expect(Array.isArray(level.rooms)).toBe(true);
      expect(Array.isArray(level.hallwayFindings)).toBe(true);
      expect(Array.isArray(level.allFindings)).toBe(true);
      expect(typeof level.estimatedDurationSec).toBe("number");
    });

    it("deep-equals generateLevel(analysis.json)", () => {
      expect(loadLevel(slug)).toEqual(generateLevel(loadAnalysis(slug)));
    });
  });

  it("hollow-pines: haunted house with 3 rooms", () => {
    const l = loadLevel("hollow-pines");
    expect(l.path).toBe("haunted-house");
    expect(l.rooms).toHaveLength(3);
  });

  it("bloodbank-fitness: haunted house with 3 rooms", () => {
    const l = loadLevel("bloodbank-fitness");
    expect(l.path).toBe("haunted-house");
    expect(l.rooms).toHaveLength(3);
  });

  it("spectresocial: Phantom, Werewolf, Mummy rooms and a last-placed easter egg", () => {
    const l = loadLevel("spectresocial");
    expect(l.path).toBe("haunted-house");
    expect(l.rooms.map((r) => r.monsterType).sort()).toEqual(
      ["Mummy", "Phantom", "Werewolf"],
    );
    const eggs = l.hallwayFindings.filter((f) => f.monsterType === "easter-egg");
    expect(eggs).toHaveLength(1);
    expect(l.allFindings[l.allFindings.length - 1].monsterType).toBe(
      "easter-egg",
    );
  });

  it("graveyard-shift: haunted house with 2 rooms", () => {
    const l = loadLevel("graveyard-shift");
    expect(l.path).toBe("haunted-house");
    expect(l.rooms).toHaveLength(2);
  });

  it("sunny-side: sunrise with 0 rooms", () => {
    const l = loadLevel("sunny-side");
    expect(l.path).toBe("sunrise");
    expect(l.rooms).toHaveLength(0);
  });
});
