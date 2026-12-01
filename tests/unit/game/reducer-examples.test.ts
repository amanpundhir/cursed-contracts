// Example tests for the playthrough reducer (Requirements 5.6, 6.7, 7.4, 7.5, 18.4, 18.5, 19.4).
import { describe, it, expect } from "vitest";
import type { LevelDescription } from "@/lib/types";
import { getSample } from "@/lib/samples";
import type { GameAction } from "@/game/state/actions";
import { initialState, timeCapReached, type PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { PART_BUDGET, TIME_CAP_SEC } from "@/game/logic/scriptedTime";

function run(level: LevelDescription, actions: GameAction[]): PlaythroughState {
  return actions.reduce(playthroughReducer, initialState(level));
}

const hollowPines = getSample("hollow-pines").level;
const sunnySide = getSample("sunny-side").level;
const zeroRoomHaunted: LevelDescription = { ...hollowPines, rooms: [] };

describe("playthroughReducer examples", () => {
  it("starts at the Arrival on the haunted path and the dim bedroom on the sunrise path", () => {
    expect(initialState(hollowPines).beat).toBe("arrival");
    expect(initialState(hollowPines).roomStatus).toEqual(["not-visited", "not-visited", "not-visited"]);
    expect(initialState(sunnySide).beat).toBe("bedroomDim");
  });

  it("zero-room haunted house: the empty hallway ends at the Exit, then the run ends", () => {
    const afterIntro = run(zeroRoomHaunted, [{ type: "skip-intro" }]);
    expect(afterIntro.beat).toBe("exit");
    expect(playthroughReducer(afterIntro, { type: "enter-room", roomIndex: 0 })).toBe(afterIntro);
    expect(run(zeroRoomHaunted, [{ type: "arrival-timeout" }]).beat).toBe("exit");
    expect(run(zeroRoomHaunted, [{ type: "skip-intro" }, { type: "exit-timeout" }]).ended).toBe(true);
  });

  it("skip intro and the 15 s arrival timeout both reach the hallway", () => {
    expect(PART_BUDGET.arrival).toBe(15);
    expect(run(hollowPines, [{ type: "skip-intro" }]).beat).toBe("hallway");
    expect(run(hollowPines, [{ type: "arrival-timeout" }]).beat).toBe("hallway");
    // Once in the hallway, a late timer is a no-op.
    const hallway = run(hollowPines, [{ type: "skip-intro" }]);
    expect(playthroughReducer(hallway, { type: "arrival-timeout" })).toBe(hallway);
  });

  it("the time cap never ends the run and leaves every choice to the player", () => {
    const capped = run(hollowPines, [
      { type: "skip-intro" },
      { type: "enter-room", roomIndex: 0 },
      { type: "tick", seconds: TIME_CAP_SEC - 1 },
    ]);
    expect(timeCapReached(capped)).toBe(false);
    const over = run(hollowPines, [
      { type: "skip-intro" },
      { type: "enter-room", roomIndex: 0 },
      { type: "tick", seconds: TIME_CAP_SEC },
      { type: "tick", seconds: 600 },
    ]);
    expect(timeCapReached(over)).toBe(true);
    expect(over.ended).toBe(false);
    expect(over.beat).toBe("room");
    expect(over.choices).toEqual({});
    expect(playthroughReducer(over, { type: "leave-early" }).beat).toBe("exit");
  });

  it("plays a full haunted house: banish, let it be, skip, then the Exit", () => {
    const s = run(hollowPines, [
      { type: "skip-intro" },
      { type: "enter-room", roomIndex: 0 },
      { type: "banish", rewriteNumber: 1 },
      { type: "enter-room", roomIndex: 0 }, // finished room: no-op
      { type: "enter-room", roomIndex: 2 },
      { type: "let-it-be" },
      { type: "enter-room", roomIndex: 1 },
      { type: "skip-room" },
    ]);
    expect(s.beat).toBe("exit");
    expect(s.roomStatus).toEqual(["finished", "skipped", "finished"]);
    expect(s.choices).toEqual({ 0: { kind: "banish", rewriteIndex: 0 }, 2: { kind: "let-it-be" } });
  });

  it("rejects a rewrite number outside the boss's rewrites", () => {
    const inRoom = run(hollowPines, [{ type: "skip-intro" }, { type: "enter-room", roomIndex: 0 }]);
    const count = hollowPines.rooms[0].bossFinding.rewrites.length;
    expect(playthroughReducer(inRoom, { type: "banish", rewriteNumber: 0 })).toBe(inRoom);
    expect(playthroughReducer(inRoom, { type: "banish", rewriteNumber: count + 1 })).toBe(inRoom);
    expect(playthroughReducer(inRoom, { type: "banish", rewriteNumber: count }).choices[0]).toEqual({
      kind: "banish",
      rewriteIndex: count - 1,
    });
  });

  it("sunrise: coffee is optional, the computer needs open curtains, approve only at the computer", () => {
    const dim = initialState(sunnySide);
    expect(playthroughReducer(dim, { type: "go-to-computer" })).toBe(dim);
    expect(playthroughReducer(dim, { type: "approve" })).toBe(dim);

    const withoutCoffee = run(sunnySide, [{ type: "open-curtains" }, { type: "go-to-computer" }]);
    expect(withoutCoffee.beat).toBe("computer");
    expect(withoutCoffee.coffeeDrunk).toBe(false);

    const withCoffee = run(sunnySide, [
      { type: "open-curtains" },
      { type: "drink-coffee" },
      { type: "go-to-computer" },
      { type: "approve" },
    ]);
    expect(withCoffee.coffeeDrunk).toBe(true);
    expect(withCoffee.ended).toBe(true);
  });

  it("a second end action is a no-op", () => {
    const ended = run(hollowPines, [{ type: "leave-early" }, { type: "end" }]);
    expect(ended.ended).toBe(true);
    expect(playthroughReducer(ended, { type: "end" })).toBe(ended);
    expect(playthroughReducer(ended, { type: "exit-timeout" })).toBe(ended);
    expect(playthroughReducer(ended, { type: "tick", seconds: 1 })).toBe(ended);

    const sunriseEnded = run(sunnySide, [{ type: "end" }]);
    expect(sunriseEnded.ended).toBe(true);
    expect(playthroughReducer(sunriseEnded, { type: "end" })).toBe(sunriseEnded);
  });
});
