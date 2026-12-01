// Unit tests for the Offline_Notes builder in src/reckoning/offlineNotes.ts.
// Uses the real bundled samples. No network request may be made.
// Requirements: 25.2, 25.3
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { buildOfflineNotes, OFFLINE_NO_KILLERS_INTRO } from "@/reckoning/offlineNotes";
import { getSample } from "@/lib/samples";
import { DISCLAIMER_LINE } from "@/lib/constants";
import type { Finding, LevelDescription } from "@/lib/types";

function isRealKiller(f: Finding): boolean {
  return f.severity === "Killer" && f.monsterType !== "easter-egg";
}

/** The expected items, computed independently from allFindings order. */
function expectedItems(level: LevelDescription) {
  return level.allFindings.filter(isRealKiller).map((f) => ({
    quote: f.quote,
    explanation: f.explanation,
    monsterType: f.monsterType,
  }));
}

let fetchSpy: MockInstance;

beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    throw new Error("fetch must not be called");
  });
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

describe("buildOfflineNotes", () => {
  it("hollow-pines: lists every Killer Real_Finding in allFindings order", () => {
    const { level } = getSample("hollow-pines");
    const expected = expectedItems(level);
    expect(expected.length).toBeGreaterThan(0);

    const notes = buildOfflineNotes(level);
    expect(notes.items).toEqual(expected);
    expect(notes.intro).not.toBe(OFFLINE_NO_KILLERS_INTRO);
    expect(notes.intro).toContain(
      expected.length === 1 ? "1 deal-breaker" : `${expected.length} deal-breakers`,
    );
    expect(notes.closing).toBe(DISCLAIMER_LINE);
  });

  it("sunny-side: no Killers gives the no-deal-breakers intro and no items", () => {
    const { level } = getSample("sunny-side");
    expect(level.allFindings.some(isRealKiller)).toBe(false);

    const notes = buildOfflineNotes(level);
    expect(notes.items).toEqual([]);
    expect(notes.intro).toBe(OFFLINE_NO_KILLERS_INTRO);
    expect(notes.closing).toBe(DISCLAIMER_LINE);
  });

  it("spectresocial: the Killer-severity easter egg is left out", () => {
    const { level } = getSample("spectresocial");
    const egg = level.allFindings.find((f) => f.monsterType === "easter-egg");
    expect(egg?.severity).toBe("Killer");

    const notes = buildOfflineNotes(level);
    expect(notes.items).toEqual(expectedItems(level));
    expect(notes.items.map((i) => i.quote)).not.toContain(egg?.quote);
    expect(notes.items.every((i) => (i.monsterType as string) !== "easter-egg")).toBe(true);
    expect(notes.closing).toBe(DISCLAIMER_LINE);
  });

  it("a Level whose only Killer is an easter egg counts as having no deal-breakers", () => {
    const base = getSample("spectresocial").level;
    const egg = base.allFindings.find((f) => f.monsterType === "easter-egg");
    if (!egg) throw new Error("spectresocial has no easter egg");
    const level: LevelDescription = {
      ...base,
      allFindings: [
        ...base.allFindings.filter((f) => f.monsterType !== "easter-egg" && f.severity !== "Killer"),
        egg,
      ],
    };

    const notes = buildOfflineNotes(level);
    expect(notes.items).toEqual([]);
    expect(notes.intro).toBe(OFFLINE_NO_KILLERS_INTRO);
    expect(notes.closing).toBe(DISCLAIMER_LINE);
  });

  it("keeps allFindings order even when it is not severity order", () => {
    const base = getSample("hollow-pines").level;
    const reversed: LevelDescription = { ...base, allFindings: [...base.allFindings].reverse() };
    const expected = expectedItems(reversed);
    expect(buildOfflineNotes(reversed).items).toEqual(expected);
  });

  it("uses the singular intro for exactly one Killer", () => {
    const base = getSample("hollow-pines").level;
    const killer = base.allFindings.find(isRealKiller);
    if (!killer) throw new Error("hollow-pines has no Killer");
    const level: LevelDescription = {
      ...base,
      allFindings: [killer, ...base.allFindings.filter((f) => !isRealKiller(f))],
    };
    const notes = buildOfflineNotes(level);
    expect(notes.items).toHaveLength(1);
    expect(notes.intro).toBe("I see 1 deal-breaker in this contract. Do not sign it as written:");
  });

  it("does not mutate the Level", () => {
    const { level } = getSample("hollow-pines");
    const before = JSON.stringify(level);
    buildOfflineNotes(level);
    expect(JSON.stringify(level)).toBe(before);
  });
});
