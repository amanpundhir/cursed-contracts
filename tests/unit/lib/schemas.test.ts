// Tests for the zod schemas in src/lib/schemas.ts.
// Covers: the five pre-built sample levels pass LevelDescriptionSchema,
// malformed levels fail, and AnalyzeResponseSchema accepts a valid
// route-shaped body and rejects malformed ones.
// Requirements: 2.1, 8.6
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AnalyzeResponseSchema, LevelDescriptionSchema } from "@/lib/schemas";
import type { AnalysisResult, Finding, LevelDescription } from "@/lib/types";

const SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;

function loadLevel(slug: string): LevelDescription {
  return JSON.parse(
    readFileSync(resolve(__dirname, "../../../src/samples", slug, "level.json"), "utf8"),
  ) as LevelDescription;
}

/** A deep copy we can freely mutate per test. */
function baseLevel(): LevelDescription {
  return structuredClone(loadLevel("hollow-pines"));
}

const VALID_FINDING: Finding = {
  quote: "This agreement renews automatically each year.",
  startIndex: 0,
  endIndex: 47,
  monsterType: "Zombie",
  severity: "Curse",
  explanation: "The membership restarts every year unless you cancel.",
  whoItHurts: "Someone who forgets the deadline pays for another year.",
  rewrites: ["Renews monthly, cancel any time.", "We remind you before renewal."],
  curseLine: "Each year I rise again!",
};

describe("LevelDescriptionSchema — sample levels", () => {
  it.each(SLUGS)("%s/level.json passes", (slug) => {
    const result = LevelDescriptionSchema.safeParse(loadLevel(slug));
    expect(result.success, JSON.stringify(result.error?.issues)).toBe(true);
  });
});

describe("LevelDescriptionSchema — malformed levels fail", () => {
  it("rejects an unknown monsterType", () => {
    const level = baseLevel() as unknown as { allFindings: { monsterType: string }[] };
    level.allFindings[0].monsterType = "Banshee";
    expect(LevelDescriptionSchema.safeParse(level).success).toBe(false);
  });

  it("rejects a bad severity", () => {
    const level = baseLevel() as unknown as { allFindings: { severity: string }[] };
    level.allFindings[0].severity = "Apocalypse";
    expect(LevelDescriptionSchema.safeParse(level).success).toBe(false);
  });

  it.each([[["only one"]], [["a", "b", "c", "d"]]])(
    "rejects rewrites of length %#",
    (rewrites) => {
      const level = baseLevel() as unknown as { allFindings: { rewrites: string[] }[] };
      level.allFindings[0].rewrites = rewrites;
      expect(LevelDescriptionSchema.safeParse(level).success).toBe(false);
    },
  );

  it.each([101, 3.5])("rejects curseScore %s", (score) => {
    const level = baseLevel();
    level.curseScore = score;
    expect(LevelDescriptionSchema.safeParse(level).success).toBe(false);
  });

  it("rejects 5 rooms", () => {
    const level = baseLevel();
    expect(level.rooms.length).toBeGreaterThan(0);
    const room = level.rooms[0];
    level.rooms = [room, room, room, room, room];
    expect(LevelDescriptionSchema.safeParse(level).success).toBe(false);
  });
});

describe("AnalyzeResponseSchema", () => {
  const validResult: AnalysisResult = {
    documentTitle: "Sample Gym Membership Agreement",
    documentType: "membership",
    otherPartyName: "Sample Gym Ltd",
    findings: [VALID_FINDING],
    rejectionLog: [],
  };

  it("accepts a valid route-shaped body", () => {
    const body = { result: validResult, meta: { rejectedCount: 0 } };
    expect(AnalyzeResponseSchema.safeParse(body).success).toBe(true);
  });

  it("rejects the raw analyze-mock.json fixture wrapped as { result }", () => {
    // analyze-mock.json is the raw LLM output the e2e tests feed INTO the
    // validator. It has no startIndex/endIndex, no rejectionLog, and an
    // intentionally invalid "Banshee" finding, so it is not a valid
    // /api/analyze response body and the schema must reject it.
    const raw: unknown = JSON.parse(
      readFileSync(resolve(__dirname, "../../e2e/fixtures/analyze-mock.json"), "utf8"),
    );
    expect(AnalyzeResponseSchema.safeParse({ result: raw }).success).toBe(false);
  });

  it("rejects a body without result", () => {
    expect(AnalyzeResponseSchema.safeParse({ meta: { rejectedCount: 0 } }).success).toBe(false);
  });
});
