// Play-time wording (design §9; Requirement 13.5) and the Choice page
// house summary (Requirement 9.2).

import { describe, expect, it } from "vitest";
import { formatHouseSummary, formatPlayTime } from "@/lib/format";
import type { Finding, MonsterType, RoomPlan } from "@/lib/types";

describe("formatPlayTime", () => {
  it.each([
    [90, "about 1 min 30 sec"],
    [105, "about 1 min 45 sec"],
    [135, "about 2 min 15 sec"],
    [180, "about 3 min"],
    [45, "about 45 sec"],
    [0, "about 0 sec"],
  ])("%i seconds → %s", (sec, wording) => {
    expect(formatPlayTime(sec)).toBe(wording);
  });
});

function finding(monsterType: MonsterType): Finding {
  return {
    quote: "some clause text here",
    startIndex: 0,
    endIndex: 21,
    monsterType,
    severity: "Curse",
    explanation: "e",
    whoItHurts: "w",
    rewrites: ["a", "b"],
    curseLine: "c",
  };
}

function room(monsterType: RoomPlan["monsterType"]): RoomPlan {
  return { monsterType, bossFinding: finding(monsterType), wallFindings: [] };
}

describe("formatHouseSummary", () => {
  it("counts rooms and real findings, leaving out the easter egg", () => {
    const level = {
      rooms: [room("Phantom"), room("Werewolf"), room("Mummy")],
      allFindings: [
        finding("Phantom"),
        finding("Phantom"),
        finding("Werewolf"),
        finding("Mummy"),
        finding("easter-egg"),
      ],
    };
    expect(formatHouseSummary(level)).toBe("3 rooms, 4 ghosts");
  });

  it("uses the singular for one room and one ghost", () => {
    expect(formatHouseSummary({ rooms: [room("Vampire")], allFindings: [finding("Vampire")] })).toBe(
      "1 room, 1 ghost",
    );
  });

  it("says 0 rooms, 0 ghosts for an empty level", () => {
    expect(formatHouseSummary({ rooms: [], allFindings: [] })).toBe("0 rooms, 0 ghosts");
  });
});
