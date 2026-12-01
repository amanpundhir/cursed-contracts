// Feature: reckoning-and-flow, Property 9: Play time wording
// Property-based test for formatPlayTime in src/lib/format.ts.
// **Validates: Requirements 9.4**

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { formatPlayTime } from "@/lib/format";
import { playthroughSummary } from "@/reckoning/summary";
import { filterIndexes, filterOptions } from "@/reckoning/filter";
import { MONSTER_TYPES, type Finding, type LevelDescription, type MonsterType } from "@/lib/types";
import { buildChecklist, buildKitItems, buildNegotiationEmail } from "@/reckoning/kit";
import { buildOfflineNotes, OFFLINE_NO_KILLERS_INTRO } from "@/reckoning/offlineNotes";
import { DISCLAIMER_LINE } from "@/lib/constants";
import { arbEmailCase, arbKitCase, arbOfflineNotesLevel, arbSummaryCase } from "./arbitraries/reckoning";
import { arbFindings, arbLevelDescription } from "./arbitraries/level";

// Strict shape: "about M min", "about S sec" or "about M min S sec".
// No leading zeros, single spaces, nothing else.
const SHAPE = /^about (?:([1-9]\d*) min(?: ([1-9]|[1-5]\d) sec)?|(0|[1-9]|[1-5]\d) sec)$/;

/** Reads the wording back into a total number of seconds, or null if malformed. */
function parseBack(text: string): { total: number; secPart: number | null } | null {
  const m = SHAPE.exec(text);
  if (!m) return null;
  if (m[1] !== undefined) {
    const mins = Number(m[1]);
    const secs = m[2] !== undefined ? Number(m[2]) : null;
    return { total: mins * 60 + (secs ?? 0), secPart: secs };
  }
  const secs = Number(m[3]);
  return { total: secs, secPart: secs };
}

describe("formatPlayTime", () => {
  // Feature: reckoning-and-flow, Property 9: Play time wording
  it("Property 9: wording starts with 'about ', reads back to the same total, seconds part in 1..59 when present", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3600 }), (sec) => {
        const text = formatPlayTime(sec);
        expect(text.startsWith("about ")).toBe(true);
        const parsed = parseBack(text);
        expect(parsed).not.toBeNull();
        expect(parsed!.total).toBe(sec);
        // A seconds part only appears alone (0..59, with 0 only for a zero total)
        // or after minutes (1..59).
        if (parsed!.secPart !== null && sec >= 60) {
          expect(parsed!.secPart).toBeGreaterThanOrEqual(1);
          expect(parsed!.secPart).toBeLessThanOrEqual(59);
        }
        if (sec > 0 && parsed!.secPart !== null) {
          expect(parsed!.secPart).toBeGreaterThanOrEqual(1);
        }
      }),
      { numRuns: 200 },
    );
  });

  // Feature: reckoning-and-flow, Property 9: Play time wording
  it("Property 9 (rounding): fractional inputs in 0..180 read back to the rounded value", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 180, noNaN: true }), (sec) => {
        const parsed = parseBack(formatPlayTime(sec));
        expect(parsed).not.toBeNull();
        expect(parsed!.total).toBe(Math.round(sec));
      }),
      { numRuns: 200 },
    );
  });

  it("examples from the doc comment", () => {
    expect(formatPlayTime(135)).toBe("about 2 min 15 sec");
    expect(formatPlayTime(180)).toBe("about 3 min");
    expect(formatPlayTime(45)).toBe("about 45 sec");
    expect(formatPlayTime(0)).toBe("about 0 sec");
    expect(formatPlayTime(-5)).toBe("about 0 sec");
    expect(formatPlayTime(Number.NaN)).toBe("about 0 sec");
  });
});

// ── Property 10 and 11 ───────────────────────────────────────────

const SUMMARY_SHAPE = /^You banished (\d+) (ghosts?)\. (\d+) still (follows?) you\.$/;

describe("playthroughSummary", () => {
  // Feature: reckoning-and-flow, Property 10: Playthrough summary
  // **Validates: Requirements 14.2, 14.3, 19.5**
  it("Property 10: null unless played on the haunted-house path; otherwise counts Real_Findings only, with correct singular/plural", () => {
    fc.assert(
      fc.property(arbSummaryCase, (c) => {
        const text = playthroughSummary(c.level, c.playedGame, c.banishedChoices, c.ignoredIndices);
        if (!c.playedGame || c.level.path !== "haunted-house") {
          expect(text).toBeNull();
          return;
        }

        // Independent oracle: valid choices whose finding is not an easter egg.
        const isEgg = (i: number) => c.level.allFindings[i].monsterType === "easter-egg";
        const realBanished = Object.keys(c.validBanished).map(Number).filter((i) => !isEgg(i));
        const realIgnored = c.validIgnored.filter((i) => !isEgg(i));
        const expectedB = realBanished.length;
        const expectedF = realIgnored.length;

        expect(text).not.toBeNull();
        const m = SUMMARY_SHAPE.exec(text!);
        expect(m).not.toBeNull();
        expect(Number(m![1])).toBe(expectedB);
        expect(m![2]).toBe(expectedB === 1 ? "ghost" : "ghosts");
        expect(Number(m![3])).toBe(expectedF);
        expect(m![4]).toBe(expectedF === 1 ? "follows" : "follow");

        // Choices for easter eggs (and the junk indexes) do not change the text.
        const realOnly: Record<number, number> = {};
        for (const i of realBanished) realOnly[i] = c.validBanished[i];
        expect(playthroughSummary(c.level, true, realOnly, realIgnored)).toBe(text);
      }),
      { numRuns: 200 },
    );
  });

  it("examples", () => {
    const egg = { ...base(), monsterType: "easter-egg" as const };
    const level = { path: "haunted-house", allFindings: [base(), base(), egg] } as unknown as LevelDescription;
    expect(playthroughSummary(level, true, { 0: 1, 2: 0 }, [1, 2])).toBe(
      "You banished 1 ghost. 1 still follows you.",
    );
    expect(playthroughSummary(level, true, {}, [])).toBe("You banished 0 ghosts. 0 still follow you.");
    expect(playthroughSummary(level, false, { 0: 1 }, [])).toBeNull();
    expect(playthroughSummary({ ...level, path: "sunrise" }, true, { 0: 1 }, [])).toBeNull();
  });
});

function base(): Finding {
  return {
    quote: "q",
    startIndex: 0,
    endIndex: 1,
    monsterType: "Vampire",
    severity: "Curse",
    explanation: "e",
    whoItHurts: "w",
    rewrites: ["a", "b"],
    curseLine: "c",
  };
}

describe("Curse_List filter", () => {
  // Feature: reckoning-and-flow, Property 11: Curse list filter
  // **Validates: Requirements 18.2, 18.3**
  it("Property 11: options are 'all' then present types in MONSTER_TYPES order; indexes are that type's findings, ascending", () => {
    fc.assert(
      fc.property(arbFindings, (findings) => {
        const options = filterOptions(findings);
        const present = MONSTER_TYPES.filter((t) => findings.some((f) => f.monsterType === t));
        expect(options).toEqual(["all", ...present]);

        const all = filterIndexes(findings, "all");
        expect(all).toEqual(findings.map((_, i) => i));

        for (const t of MONSTER_TYPES as readonly MonsterType[]) {
          const expected: number[] = [];
          for (let i = 0; i < findings.length; i++) {
            if (findings[i].monsterType === t) expected.push(i);
          }
          expect(filterIndexes(findings, t)).toEqual(expected);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// ── Property 13 ──────────────────────────────────────────────────

describe("negotiation email", () => {
  // Feature: reckoning-and-flow, Property 13: Negotiation email
  // **Validates: Requirements 20.4, 20.5, 20.10, 31.9**
  it("Property 13: subject, greeting, one numbered item per kit item in order, chosen real rewrites only, ends with [Your name], deterministic", () => {
    // Independent of kit.ts.
    const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

    fc.assert(
      fc.property(arbEmailCase, ({ level, banishedChoices }) => {
        // Oracle kit items: banished Real_Findings in allFindings order.
        const expected = level.allFindings.flatMap((f, i) => {
          if (f.monsterType === "easter-egg" || !(i in banishedChoices)) return [];
          return [{ quote: collapse(f.quote), rewrite: collapse(f.rewrites[banishedChoices[i]]) }];
        });

        const items = buildKitItems(level, banishedChoices);
        expect(items.map(({ quote, rewrite }) => ({ quote, rewrite }))).toEqual(expected);
        expect(items.every((it) => level.allFindings[it.findingIndex].monsterType !== "easter-egg")).toBe(true);

        const email = buildNegotiationEmail(level, items);
        const { text } = email;
        const lines = text.split("\n");

        // Subject line.
        const title = collapse(level.documentTitle);
        expect(lines[0].startsWith("Subject: ")).toBe(true);
        expect(lines[0]).toBe(`Subject: ${email.subject}`);
        expect(email.subject).toContain(title === "" ? "the agreement" : title);

        // Greeting, after one blank line.
        const party = collapse(level.otherPartyName);
        expect(lines[1]).toBe("");
        expect(lines[2]).toBe(party === "" ? "Dear Sir or Madam," : `Dear ${party},`);

        // Numbered items: only item lines start with "<n>. ".
        const itemLines = lines
          .map((line, at) => ({ line, at }))
          .filter(({ line }) => /^\d+\. /.test(line));
        expect(itemLines.length).toBe(expected.length);
        itemLines.forEach(({ line, at }, k) => {
          expect(line.startsWith(`${k + 1}. `)).toBe(true);
          expect(line).toContain(`"${expected[k].quote}"`);
          expect(lines[at + 1]).toContain(`"${expected[k].rewrite}"`);
          expect(lines[at + 1]).toMatch(/^\s+I propose: /);
        });

        // Every chosen real rewrite is in the text.
        for (const e of expected) expect(text).toContain(e.rewrite);

        // No item quotes an easter egg.
        const eggQuotes = level.allFindings
          .filter((f) => f.monsterType === "easter-egg")
          .map((f) => `"${collapse(f.quote)}"`);
        for (const { line } of itemLines) {
          for (const q of eggQuotes) expect(line).not.toContain(q);
        }

        expect(text.endsWith("[Your name]")).toBe(true);

        // Deterministic.
        expect(buildKitItems(level, banishedChoices)).toEqual(items);
        expect(buildNegotiationEmail(level, items).text).toBe(text);
      }),
      { numRuns: 200 },
    );
  });
});

// ── Property 12 ──────────────────────────────────────────────────

describe("kit items", () => {
  // Feature: reckoning-and-flow, Property 12: Kit items
  // **Validates: Requirements 20.1, 19.5**
  it("Property 12: one item per validly banished Real_Finding, ascending index, chosen rewrite collapsed, no easter eggs, invalid choices ignored", () => {
    // Independent of kit.ts.
    const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

    fc.assert(
      fc.property(arbKitCase, ({ level, validBanished, banishedChoices }) => {
        const expected: { findingIndex: number; monsterType: string; quote: string; rewrite: string }[] = [];
        for (let i = 0; i < level.allFindings.length; i++) {
          const f = level.allFindings[i];
          if (f.monsterType === "easter-egg" || !(i in validBanished)) continue;
          expected.push({
            findingIndex: i,
            monsterType: f.monsterType,
            quote: collapse(f.quote),
            rewrite: collapse(f.rewrites[validBanished[i]]),
          });
        }

        const items = buildKitItems(level, banishedChoices);
        expect(items).toEqual(expected);

        // Junk entries change nothing.
        expect(buildKitItems(level, validBanished)).toEqual(items);
      }),
      { numRuns: 200 },
    );
  });

  it("examples", () => {
    const egg: Finding = { ...base(), monsterType: "easter-egg", rewrites: ["egg a", "egg b"] };
    const level = {
      allFindings: [{ ...base(), quote: " q \n x ", rewrites: ["a\t\tb", "c"] }, egg, base()],
    } as unknown as LevelDescription;
    expect(buildKitItems(level, { 0: 0, 1: 1, 2: 5 })).toEqual([
      { findingIndex: 0, monsterType: "Vampire", quote: "q x", rewrite: "a b" },
    ]);
    expect(buildKitItems(level, {})).toEqual([]);
  });
});

// ── Property 14 ──────────────────────────────────────────────────

const ROOM_TYPES = MONSTER_TYPES.filter((t) => t !== "easter-egg");

describe("checklist", () => {
  // Feature: reckoning-and-flow, Property 14: Checklist
  // **Validates: Requirements 20.6**
  it("Property 14: three general items first, then one per type with a Curse/Killer Real_Finding in MONSTER_TYPES order; 3..8 items, no duplicates", () => {
    // Oracle pieces built from minimal Levels, so the test does not copy kit.ts wording.
    const withFindings = (findings: Finding[]) => ({ allFindings: findings }) as unknown as LevelDescription;
    const general = buildChecklist(withFindings([]));
    const typeItem = Object.fromEntries(
      ROOM_TYPES.map((t) => [t, buildChecklist(withFindings([{ ...base(), monsterType: t, severity: "Killer" }]))[3]]),
    ) as Record<string, string>;

    expect(general.length).toBe(3);
    const pieces = [...general, ...ROOM_TYPES.map((t) => typeItem[t])];
    expect(pieces.every((p) => typeof p === "string" && p.length > 0)).toBe(true);
    expect(new Set(pieces).size).toBe(8);

    fc.assert(
      fc.property(arbLevelDescription, (level) => {
        const serious = ROOM_TYPES.filter((t) =>
          level.allFindings.some((f) => f.monsterType === t && (f.severity === "Curse" || f.severity === "Killer")),
        );
        const list = buildChecklist(level);
        expect(list).toEqual([...general, ...serious.map((t) => typeItem[t])]);
        expect(list.length).toBeGreaterThanOrEqual(3);
        expect(list.length).toBeLessThanOrEqual(8);
        expect(new Set(list).size).toBe(list.length);

        // Easter eggs never add items: removing them changes nothing.
        const noEggs = { ...level, allFindings: level.allFindings.filter((f) => f.monsterType !== "easter-egg") };
        expect(buildChecklist(noEggs)).toEqual(list);
      }),
      { numRuns: 200 },
    );
  });

  it("examples: Haunting-only and easter-egg-only Levels give the general items only", () => {
    const lvl = (findings: Finding[]) => ({ allFindings: findings }) as unknown as LevelDescription;
    const general = buildChecklist(lvl([]));
    expect(buildChecklist(lvl([{ ...base(), severity: "Haunting" }]))).toEqual(general);
    expect(buildChecklist(lvl([{ ...base(), monsterType: "easter-egg", severity: "Killer" }]))).toEqual(general);
    expect(buildChecklist(lvl(ROOM_TYPES.map((t) => ({ ...base(), monsterType: t }))))).toHaveLength(8);
  });
});

// ── Property 20 ──────────────────────────────────────────────────

describe("offline notes", () => {
  // Feature: reckoning-and-flow, Property 20: Offline notes
  // **Validates: Requirements 25.2, 25.3**
  it("Property 20: items are exactly the Killer Real_Findings in allFindings order, no-deal-breakers intro iff none, closing is DISCLAIMER_LINE, deterministic", () => {
    fc.assert(
      fc.property(arbOfflineNotesLevel, (level) => {
        const input = structuredClone(level);
        const notes = buildOfflineNotes(level);

        const expected = level.allFindings
          .filter((f) => f.severity === "Killer" && f.monsterType !== "easter-egg")
          .map((f) => ({ quote: f.quote, explanation: f.explanation, monsterType: f.monsterType }));
        expect(notes.items).toEqual(expected);
        expect(notes.items.every((it) => (it.monsterType as MonsterType) !== "easter-egg")).toBe(true);

        if (expected.length === 0) {
          expect(notes.intro).toBe(OFFLINE_NO_KILLERS_INTRO);
        } else {
          expect(notes.intro).not.toBe(OFFLINE_NO_KILLERS_INTRO);
          expect(notes.intro.toLowerCase()).not.toContain("no deal-breakers");
        }
        expect(notes.closing).toBe(DISCLAIMER_LINE);

        // Deterministic, Level untouched.
        expect(buildOfflineNotes(level)).toEqual(notes);
        expect(level).toEqual(input);
      }),
      { numRuns: 200 },
    );
  });

  it("examples: an easter-egg Killer alone gives the no-deal-breakers intro", () => {
    const egg: Finding = { ...base(), monsterType: "easter-egg", severity: "Killer" };
    const lvl = (findings: Finding[]) => ({ allFindings: findings }) as unknown as LevelDescription;
    expect(buildOfflineNotes(lvl([egg])).intro).toBe(OFFLINE_NO_KILLERS_INTRO);
    expect(buildOfflineNotes(lvl([egg])).items).toEqual([]);
    const killer: Finding = { ...base(), severity: "Killer" };
    expect(buildOfflineNotes(lvl([egg, killer])).items).toEqual([
      { quote: "q", explanation: "e", monsterType: "Vampire" },
    ]);
  });
});
