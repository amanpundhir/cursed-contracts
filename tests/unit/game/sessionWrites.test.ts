// Unit tests for sessionWriteFor (Requirements 4.7, 5.1, 5.2, 29.2).
import { describe, it, expect } from "vitest";
import type { Finding, LevelDescription } from "@/lib/types";
import { getSample } from "@/lib/samples";
import { rewriteNumberToIndex } from "@/game/logic/rewrite";
import { initialState } from "@/game/state/playthrough";
import type { BossChoice } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import type { GameAction } from "@/game/state/actions";
import { sessionWriteFor } from "@/game/state/sessionWrites";

const hollowPines = getSample("hollow-pines").level;

/** The level as the game sees it after the sessionStorage round trip. */
function sessionCopy(level: LevelDescription): LevelDescription {
  return JSON.parse(JSON.stringify(level)) as LevelDescription;
}

function banishWith(rewriteNumber: number): BossChoice {
  return { kind: "banish", rewriteIndex: rewriteNumberToIndex(rewriteNumber) };
}

const letItBe: BossChoice = { kind: "let-it-be" };

function bossIndex(level: LevelDescription, roomIndex: number): number {
  const boss = level.rooms[roomIndex].bossFinding;
  return level.allFindings.findIndex(
    (f) => f.startIndex === boss.startIndex && f.endIndex === boss.endIndex && f.quote === boss.quote,
  );
}

describe("sessionWriteFor", () => {
  it("the Hollow Pines sample has rooms whose bosses are in allFindings", () => {
    expect(hollowPines.rooms.length).toBeGreaterThan(0);
    expect(bossIndex(hollowPines, 0)).toBeGreaterThanOrEqual(0);
  });

  it("Rewrite 1 banishes the boss with rewrite index 0", () => {
    expect(sessionWriteFor(hollowPines, 0, banishWith(1))).toEqual({
      kind: "banish",
      findingIndex: bossIndex(hollowPines, 0),
      rewriteIndex: 0,
    });
  });

  it("Rewrite 2 banishes the boss with rewrite index 1", () => {
    expect(sessionWriteFor(hollowPines, 0, banishWith(2))).toEqual({
      kind: "banish",
      findingIndex: bossIndex(hollowPines, 0),
      rewriteIndex: 1,
    });
  });

  it("let it be records the boss's index in allFindings", () => {
    expect(sessionWriteFor(hollowPines, 0, letItBe)).toEqual({
      kind: "let-it-be",
      findingIndex: bossIndex(hollowPines, 0),
    });
  });

  it("warns when the boss finding is missing from allFindings", () => {
    const boss = hollowPines.rooms[0].bossFinding;
    const level: LevelDescription = {
      ...hollowPines,
      allFindings: hollowPines.allFindings.filter(
        (f) => !(f.startIndex === boss.startIndex && f.endIndex === boss.endIndex && f.quote === boss.quote),
      ),
    };
    expect(sessionWriteFor(level, 0, banishWith(1))).toEqual({ kind: "warn" });
    expect(sessionWriteFor(level, 0, letItBe)).toEqual({ kind: "warn" });
  });

  it("warns when the room index is out of range", () => {
    expect(sessionWriteFor(hollowPines, hollowPines.rooms.length, letItBe)).toEqual({ kind: "warn" });
    expect(sessionWriteFor(hollowPines, -1, banishWith(1))).toEqual({ kind: "warn" });
  });

  it("finds every room's boss in a JSON copy of Hollow Pines by key, not identity", () => {
    const copy = sessionCopy(hollowPines);
    copy.rooms.forEach((room, roomIndex) => {
      const write = sessionWriteFor(copy, roomIndex, letItBe);
      expect(write.kind).toBe("let-it-be");
      if (write.kind !== "let-it-be") return;
      const found = copy.allFindings[write.findingIndex];
      expect(found).not.toBe(room.bossFinding); // distinct objects after the round trip
      expect(found.startIndex).toBe(room.bossFinding.startIndex);
      expect(found.endIndex).toBe(room.bossFinding.endIndex);
      expect(found.quote).toBe(room.bossFinding.quote);
    });
  });

  it("picks the right finding when the same quote appears at two positions", () => {
    const base = hollowPines.rooms[0].bossFinding;
    const first: Finding = { ...base, startIndex: 10, endIndex: 10 + base.quote.length };
    const second: Finding = { ...base, startIndex: 500, endIndex: 500 + base.quote.length };
    const level = sessionCopy({
      ...hollowPines,
      rooms: [{ ...hollowPines.rooms[0], bossFinding: second }],
      allFindings: [first, second],
    });
    expect(sessionWriteFor(level, 0, letItBe)).toEqual({ kind: "let-it-be", findingIndex: 1 });

    const levelFirst = sessionCopy({
      ...hollowPines,
      rooms: [{ ...hollowPines.rooms[0], bossFinding: first }],
      allFindings: [first, second],
    });
    expect(sessionWriteFor(levelFirst, 0, letItBe)).toEqual({ kind: "let-it-be", findingIndex: 0 });
  });

  it("turns the reducer's recorded banish into recordBanish(bossIndex, 0)", () => {
    const level = sessionCopy(hollowPines);
    const actions: GameAction[] = [
      { type: "skip-intro" },
      { type: "enter-room", roomIndex: 0 },
      { type: "banish", rewriteNumber: 1 },
    ];
    const state = actions.reduce(playthroughReducer, initialState(level));
    const choice = state.choices[0];
    expect(choice).toBeDefined();
    expect(sessionWriteFor(level, 0, choice)).toEqual({
      kind: "banish",
      findingIndex: bossIndex(level, 0),
      rewriteIndex: 0,
    });
  });
});
