import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateLevel } from "@/level/generate";
import type {
  AnalysisResult,
  Finding,
  MonsterType,
  Severity,
} from "@/lib/types";

let counter = 0;
function mk(monsterType: MonsterType, severity: Severity, tag?: string): Finding {
  counter += 1;
  return {
    quote: `quote ${tag ?? counter} ${monsterType} ${severity}`,
    startIndex: 0,
    endIndex: 10,
    monsterType,
    severity,
    explanation: "why",
    whoItHurts: "you",
    rewrites: ["a", "b"],
    curseLine: "boo",
  };
}

function analysis(findings: Finding[]): AnalysisResult {
  return {
    documentTitle: "Doc",
    documentType: "other",
    otherPartyName: "Them",
    findings,
    rejectionLog: [],
  };
}

describe("generateLevel", () => {
  it("empty findings give a sunrise level", () => {
    const l = generateLevel(analysis([]));
    expect(l.path).toBe("sunrise");
    expect(l.curseScore).toBe(0);
    expect(l.verdict).toBe("Safe to sign");
    expect(l.rooms).toEqual([]);
    expect(l.hallwayFindings).toEqual([]);
    expect(l.allFindings).toEqual([]);
    expect(l.estimatedDurationSec).toBe(90);
  });

  it("Haunting-only plus an easter egg is sunrise with both in the hallway", () => {
    const h = mk("Vampire", "Haunting");
    const egg = mk("easter-egg", "Killer");
    const l = generateLevel(analysis([egg, h]));
    expect(l.path).toBe("sunrise");
    expect(l.rooms).toEqual([]);
    expect(l.hallwayFindings).toEqual([h, egg]);
    expect(l.allFindings).toEqual([h, egg]);
    expect(l.estimatedDurationSec).toBe(90);
  });

  it("one Curse in one type gives one room and 75 seconds", () => {
    const c = mk("Zombie", "Curse");
    const l = generateLevel(analysis([c]));
    expect(l.path).toBe("haunted-house");
    expect(l.rooms).toHaveLength(1);
    expect(l.rooms[0].monsterType).toBe("Zombie");
    expect(l.rooms[0].bossFinding).toBe(c);
    expect(l.estimatedDurationSec).toBe(75);
  });

  it("five types give four rooms and the lowest-ranked type is demoted", () => {
    const fs = [
      mk("Vampire", "Killer"),
      mk("Zombie", "Killer"),
      mk("Mummy", "Killer"),
      mk("Phantom", "Curse"),
      mk("Werewolf", "Haunting"),
    ];
    const l = generateLevel(analysis(fs));
    expect(l.rooms.map((r) => r.monsterType)).toEqual([
      "Vampire",
      "Zombie",
      "Mummy",
      "Phantom",
    ]);
    expect(l.hallwayFindings).toEqual([fs[4]]);
    expect(l.allFindings).toContain(fs[4]);
    expect(l.estimatedDurationSec).toBe(165);
  });

  describe("tie-breaks", () => {
    it("equal severity and count resolve by fixed priority order", () => {
      const l = generateLevel(
        analysis([
          mk("Werewolf", "Curse"),
          mk("Phantom", "Curse"),
          mk("Mummy", "Curse"),
          mk("Zombie", "Curse"),
          mk("Vampire", "Curse"),
        ]),
      );
      expect(l.rooms.map((r) => r.monsterType)).toEqual([
        "Vampire",
        "Zombie",
        "Mummy",
        "Phantom",
      ]);
    });

    it("equal severity, larger count ranks first", () => {
      const l = generateLevel(
        analysis([
          mk("Vampire", "Curse"),
          mk("Werewolf", "Curse"),
          mk("Werewolf", "Haunting"),
        ]),
      );
      expect(l.rooms.map((r) => r.monsterType)).toEqual(["Werewolf", "Vampire"]);
    });

    it("a lower top severity never beats a higher one despite more findings", () => {
      const l = generateLevel(
        analysis([
          mk("Vampire", "Killer"),
          mk("Zombie", "Curse"),
          mk("Zombie", "Curse"),
          mk("Zombie", "Curse"),
        ]),
      );
      expect(l.rooms.map((r) => r.monsterType)).toEqual(["Vampire", "Zombie"]);
    });
  });

  it("boss tie: the earlier Killer in the input is the boss", () => {
    const first = mk("Mummy", "Killer");
    const second = mk("Mummy", "Killer");
    const l = generateLevel(analysis([first, second]));
    expect(l.rooms[0].bossFinding).toBe(first);
    expect(l.rooms[0].wallFindings).toEqual([second]);
  });

  it("SpectreSocial-shaped: a Killer easter egg gets no room and does not force haunted-house", () => {
    const egg = mk("easter-egg", "Killer");
    const sunrise = generateLevel(analysis([egg, mk("Phantom", "Haunting")]));
    expect(sunrise.path).toBe("sunrise");
    expect(sunrise.rooms).toEqual([]);

    const house = generateLevel(
      analysis([
        egg,
        mk("Phantom", "Killer"),
        mk("Werewolf", "Curse"),
        mk("Mummy", "Curse"),
      ]),
    );
    expect(house.path).toBe("haunted-house");
    expect(house.rooms.map((r) => r.monsterType)).toEqual([
      "Phantom",
      "Mummy",
      "Werewolf",
    ]);
    expect(house.hallwayFindings).toEqual([egg]);
  });

  describe("easter-egg ordering", () => {
    it("an egg listed first still sorts after every real finding", () => {
      const egg = mk("easter-egg", "Killer");
      const h = mk("Vampire", "Haunting");
      const c = mk("Zombie", "Curse");
      const k = mk("Mummy", "Killer");
      const l = generateLevel(analysis([egg, h, c, k]));
      expect(l.allFindings).toEqual([k, c, h, egg]);
    });

    it("an egg comes after demoted real findings in hallwayFindings", () => {
      const egg = mk("easter-egg", "Killer");
      const fs = [
        mk("Vampire", "Killer"),
        mk("Zombie", "Killer"),
        mk("Mummy", "Killer"),
        mk("Phantom", "Killer"),
        mk("Werewolf", "Haunting"),
      ];
      const l = generateLevel(analysis([egg, ...fs]));
      expect(l.hallwayFindings).toEqual([fs[4], egg]);
      expect(l.allFindings[l.allFindings.length - 1]).toBe(egg);
    });

    it("two eggs are ordered Killer, Curse, Haunting with input order on ties", () => {
      const h = mk("easter-egg", "Haunting");
      const c = mk("easter-egg", "Curse");
      const k1 = mk("easter-egg", "Killer");
      const k2 = mk("easter-egg", "Killer");
      const l = generateLevel(analysis([h, k1, c, k2]));
      expect(l.allFindings).toEqual([k1, k2, c, h]);
    });
  });

  it("does not mutate the input", () => {
    const a = analysis([
      mk("easter-egg", "Killer"),
      mk("Vampire", "Haunting"),
      mk("Zombie", "Killer"),
      mk("Zombie", "Curse"),
    ]);
    const before = structuredClone(a);
    generateLevel(a);
    expect(a).toEqual(before);
  });

  it("src/level imports nothing from analysis, game or reckoning", () => {
    const dir = resolve(__dirname, "../../../src/level");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(resolve(dir, file), "utf8");
      const importPaths = [...text.matchAll(/from\s+["']([^"']+)["']/g)].map(
        (m) => m[1],
      );
      for (const p of importPaths) {
        expect(p).not.toMatch(/analysis\/|game\/|reckoning\//);
      }
      expect(text).not.toContain("llm-adapter");
    }
  });
});
