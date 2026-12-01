import { describe, expect, it } from "vitest";
import { computeCurseScore, computeVerdict } from "@/level/score";
import type { Finding, MonsterType, Severity } from "@/lib/types";

function make(
  severity: Severity,
  monsterType: MonsterType = "Vampire",
): Finding {
  return {
    quote: "q",
    startIndex: 0,
    endIndex: 1,
    monsterType,
    severity,
    explanation: "e",
    whoItHurts: "w",
    rewrites: ["a", "b"],
    curseLine: "c",
  };
}

const many = (n: number, severity: Severity): Finding[] =>
  Array.from({ length: n }, () => make(severity));

function verdictOf(findings: Finding[]) {
  return computeVerdict(findings, computeCurseScore(findings));
}

describe("computeCurseScore", () => {
  it("empty list is 0", () => {
    expect(computeCurseScore([])).toBe(0);
  });
  it("one Haunting is 3", () => {
    expect(computeCurseScore([make("Haunting")])).toBe(3);
  });
  it("one Curse is 10", () => {
    expect(computeCurseScore([make("Curse")])).toBe(10);
  });
  it("one Killer is 25", () => {
    expect(computeCurseScore([make("Killer")])).toBe(25);
  });
  it("five Killers clamp to 100", () => {
    expect(computeCurseScore(many(5, "Killer"))).toBe(100);
  });
  it("10 Hauntings are capped at 20", () => {
    expect(computeCurseScore(many(10, "Haunting"))).toBe(20);
  });
  it("an easter egg with severity Killer adds 0", () => {
    expect(computeCurseScore([make("Killer", "easter-egg")])).toBe(0);
  });
});

describe("computeVerdict", () => {
  it("Haunting only is Safe to sign", () => {
    expect(verdictOf(many(3, "Haunting"))).toBe("Safe to sign");
  });
  it("one Curse is Negotiate first", () => {
    expect(verdictOf([make("Curse")])).toBe("Negotiate first");
  });
  it("one Killer is Don't sign as written", () => {
    expect(verdictOf([make("Killer")])).toBe("Don't sign as written");
  });
  it("seven Curses (score 70) is Don't sign as written", () => {
    const f = many(7, "Curse");
    expect(computeCurseScore(f)).toBe(70);
    expect(verdictOf(f)).toBe("Don't sign as written");
  });
  it("six Curses (score 60) is Negotiate first", () => {
    const f = many(6, "Curse");
    expect(computeCurseScore(f)).toBe(60);
    expect(verdictOf(f)).toBe("Negotiate first");
  });
  it("an easter-egg Killer alone is Safe to sign", () => {
    expect(verdictOf([make("Killer", "easter-egg")])).toBe("Safe to sign");
  });
});
