// Answer-key integrity (no AI calls). Checks each sample's answer-key.json
// against its contract.txt. Validates: Requirements 2.1-2.9
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MONSTER_TYPES, SEVERITIES } from "@/lib/types";
import type { MonsterType, Severity } from "@/lib/types";

interface KeyClause {
  quote: string;
  monsterType: MonsterType;
  severity: Severity;
}
interface AnswerKey {
  slug: string;
  documentTitle: string;
  clauses: KeyClause[];
}

const SAMPLES_DIR = path.resolve(__dirname, "..", "..", "src", "samples");
const SLUGS = [
  "hollow-pines",
  "bloodbank-fitness",
  "spectresocial",
  "graveyard-shift",
  "sunny-side",
] as const;

const REQUIRED: Record<string, MonsterType[]> = {
  "hollow-pines": ["Vampire", "Zombie", "Werewolf"],
  "bloodbank-fitness": ["Zombie", "Vampire", "Mummy"],
  spectresocial: ["Phantom", "Werewolf", "Mummy"],
  "graveyard-shift": ["Mummy", "Vampire"],
  "sunny-side": [],
};

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
const wordCount = (s: string): number => norm(s).split(" ").filter(Boolean).length;

function load(slug: string): { contract: string; key: AnswerKey } {
  const dir = path.join(SAMPLES_DIR, slug);
  return {
    contract: readFileSync(path.join(dir, "contract.txt"), "utf8"),
    key: JSON.parse(readFileSync(path.join(dir, "answer-key.json"), "utf8")) as AnswerKey,
  };
}

describe.each(SLUGS)("answer key: %s", (slug) => {
  const { contract, key } = load(slug);

  it("slug matches folder name and has a title", () => {
    expect(key.slug).toBe(slug);
    expect(key.documentTitle.length).toBeGreaterThan(0);
  });

  it("every quote is an exact substring, >= 20 chars and >= 4 words", () => {
    for (const c of key.clauses) {
      expect(contract.includes(c.quote), `not found: ${c.quote}`).toBe(true);
      expect(norm(c.quote).length).toBeGreaterThanOrEqual(20);
      expect(wordCount(c.quote)).toBeGreaterThanOrEqual(4);
    }
  });

  it("every monsterType and severity is valid", () => {
    for (const c of key.clauses) {
      expect(MONSTER_TYPES).toContain(c.monsterType);
      expect(SEVERITIES).toContain(c.severity);
    }
  });

  it("includes every monster type required by Req 2.3-2.6", () => {
    const types = new Set(key.clauses.map((c) => c.monsterType));
    for (const t of REQUIRED[slug]) expect(types.has(t), `missing ${t}`).toBe(true);
  });

  it("quotes are unique", () => {
    const quotes = key.clauses.map((c) => norm(c.quote));
    expect(new Set(quotes).size).toBe(quotes.length);
  });

  it("contract is roughly 2-4 pages (800-2400 words)", () => {
    const n = wordCount(contract);
    expect(n).toBeGreaterThanOrEqual(800);
    expect(n).toBeLessThanOrEqual(2400);
  });
});

describe("special rules", () => {
  it("sunny-side has no Curse or Killer entries", () => {
    const { key } = load("sunny-side");
    expect(key.clauses.filter((c) => c.severity !== "Haunting")).toEqual([]);
  });

  it("spectresocial has exactly one easter-egg entry", () => {
    const { key } = load("spectresocial");
    expect(key.clauses.filter((c) => c.monsterType === "easter-egg")).toHaveLength(1);
  });

  it("only spectresocial uses easter-egg", () => {
    for (const slug of SLUGS.filter((s) => s !== "spectresocial")) {
      expect(load(slug).key.clauses.some((c) => c.monsterType === "easter-egg")).toBe(false);
    }
  });
});
