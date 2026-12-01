// Property 13: scripted time never exceeds the 3-minute cap.
// Levels come from the generator, then get 0 to 4 rooms of any shape, so the
// property is checked for any LevelDescription with at most 4 rooms.

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { LevelDescription, RoomMonsterType, RoomPlan } from "@/lib/types";
import { scriptedTime, TIME_CAP_SEC } from "@/game/logic/scriptedTime";
import { arbFinding, arbLevelDescription } from "../arbitraries/level";

const ROOM_TYPES: RoomMonsterType[] = ["Vampire", "Zombie", "Phantom", "Mummy", "Werewolf"];

const arbRoom: fc.Arbitrary<RoomPlan> = fc.record({
  monsterType: fc.constantFrom(...ROOM_TYPES),
  bossFinding: arbFinding(0),
  wallFindings: fc.array(arbFinding(1), { maxLength: 5 }),
});

const arbLevelUpTo4Rooms: fc.Arbitrary<LevelDescription> = fc
  .tuple(arbLevelDescription, fc.array(arbRoom, { maxLength: 4 }))
  .map(([level, rooms]) => ({ ...level, rooms }));

describe("scriptedTime", () => {
  /**
   * Property 13: Scripted time never exceeds the 3-minute cap
   * **Validates: Requirements 18.2**
   */
  it("Property 13: is at most TIME_CAP_SEC for any level with at most 4 rooms", () => {
    fc.assert(
      fc.property(arbLevelUpTo4Rooms, (level) => {
        expect(scriptedTime(level)).toBeLessThanOrEqual(TIME_CAP_SEC);
      }),
      { numRuns: 100 },
    );
  });
});
