// Unit tests for the Verdict playthrough summary and the Curse_List filter helpers
// (design §10; Requirements 14.2, 14.3, 18.2, 18.3, 19.5, 30.7).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { filterIndexes, filterOptions } from "@/reckoning/filter";
import { playthroughSummary } from "@/reckoning/summary";
import type {
  Finding,
  LevelDescription,
  MonsterType,
  SampleSlug,
  Severity,
} from "@/lib/types";

function sample(slug: SampleSlug): LevelDescription {
  const path = resolve(process.cwd(), "src/samples", slug, "level.json");
  return JSON.parse(readFileSync(path, "utf8")) as LevelDescription;
}

function mk(monsterType: MonsterType, severity: Severity = "Curse"): Finding {
  return {
    quote: `${monsterType} ${severity} clause`,
    startIndex: 0,
    endIndex: 10,
    monsterType,
    severity,
    explanation: "Explanation.",
    whoItHurts: "You.",
    rewrites: ["Rewrite one.", "Rewrite two."],
    curseLine: "Boo.",
  };
}

function level(
  allFindings: Finding[],
  path: LevelDescription["path"] = "haunted-house",
): LevelDescription {
  return {
    documentTitle: "Test contract",
    documentType: "other",
    otherPartyName: "Other Party",
    path,
    curseScore: 50,
    verdict: "Negotiate first",
    rooms: [],
    hallwayFindings: [],
    allFindings,
    estimatedDurationSec: 120,
  };
}

describe("playthroughSummary", () => {
  const four = level([
    mk("Vampire", "Killer"),
    mk("Zombie"),
    mk("Mummy"),
    mk("Werewolf", "Haunting"),
  ]);

  it("uses plural wording for zero counts", () => {
    expect(playthroughSummary(four, true, {}, [])).toBe(
      "You banished 0 ghosts. 0 still follow you.",
    );
  });

  it("uses singular wording for counts of exactly 1", () => {
    expect(playthroughSummary(four, true, { 0: 1 }, [2])).toBe(
      "You banished 1 ghost. 1 still follows you.",
    );
  });

  it("counts 3 banished and 3 following", () => {
    expect(playthroughSummary(four, true, { 0: 0, 1: 1, 3: 0 }, [0, 1, 2])).toBe(
      "You banished 3 ghosts. 3 still follow you.",
    );
  });

  it("counts a repeated ignored index once", () => {
    expect(playthroughSummary(four, true, {}, [1, 1, 1])).toBe(
      "You banished 0 ghosts. 1 still follows you.",
    );
  });

  it("returns null when the game was not played", () => {
    expect(playthroughSummary(four, false, { 0: 1 }, [1])).toBeNull();
    expect(playthroughSummary(sample("hollow-pines"), false, {}, [])).toBeNull();
  });

  it("returns null on the sunrise path even if played", () => {
    expect(playthroughSummary(sample("sunny-side"), true, {}, [])).toBeNull();
    expect(
      playthroughSummary(level([mk("Vampire", "Haunting")], "sunrise"), true, { 0: 0 }, [0]),
    ).toBeNull();
  });

  it("does not count choices on an Easter_Egg_Finding", () => {
    const spectre = sample("spectresocial");
    const eggIndex = spectre.allFindings.findIndex((f) => f.monsterType === "easter-egg");
    expect(eggIndex).toBeGreaterThanOrEqual(0);
    expect(playthroughSummary(spectre, true, { [eggIndex]: 0 }, [eggIndex])).toBe(
      "You banished 0 ghosts. 0 still follow you.",
    );
    expect(playthroughSummary(spectre, true, { 0: 0, [eggIndex]: 1 }, [1, eggIndex])).toBe(
      "You banished 1 ghost. 1 still follows you.",
    );
  });

  it("does not count invalid or out-of-range indexes", () => {
    const n = four.allFindings.length;
    const banished: Record<number, number> = { [-1]: 0, [n]: 0, 99: 1 };
    expect(
      playthroughSummary(four, true, banished, [-1, n, 99, 1.5, Number.NaN, Infinity]),
    ).toBe("You banished 0 ghosts. 0 still follow you.");
  });
});

describe("filterOptions", () => {
  it("puts 'all' first and keeps MONSTER_TYPES order, present types only", () => {
    const findings = [mk("Werewolf"), mk("Vampire"), mk("Werewolf"), mk("Mummy")];
    expect(filterOptions(findings)).toEqual(["all", "Vampire", "Mummy", "Werewolf"]);
  });

  it("returns only 'all' for no findings", () => {
    expect(filterOptions([])).toEqual(["all"]);
  });

  it("matches the Hollow Pines sample", () => {
    expect(filterOptions(sample("hollow-pines").allFindings)).toEqual([
      "all",
      "Vampire",
      "Zombie",
      "Werewolf",
    ]);
  });

  it("includes an easter-egg option for SpectreSocial", () => {
    expect(filterOptions(sample("spectresocial").allFindings)).toEqual([
      "all",
      "Phantom",
      "Mummy",
      "Werewolf",
      "easter-egg",
    ]);
  });
});

describe("filterIndexes", () => {
  const findings = [mk("Vampire"), mk("Zombie"), mk("Vampire"), mk("Mummy"), mk("Vampire")];

  it("returns every index in order for 'all'", () => {
    expect(filterIndexes(findings, "all")).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps allFindings order for one type", () => {
    expect(filterIndexes(findings, "Vampire")).toEqual([0, 2, 4]);
    expect(filterIndexes(findings, "Mummy")).toEqual([3]);
  });

  it("returns nothing for a type that is absent", () => {
    expect(filterIndexes(findings, "Phantom")).toEqual([]);
  });

  it("selects the easter egg in SpectreSocial", () => {
    const spectre = sample("spectresocial").allFindings;
    const idx = filterIndexes(spectre, "easter-egg");
    expect(idx).toHaveLength(1);
    expect(spectre[idx[0]].monsterType).toBe("easter-egg");
  });
});
