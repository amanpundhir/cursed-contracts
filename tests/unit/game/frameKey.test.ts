// Scene frame key: changes on each beat or room change, and only then (Requirement 30.2).

import { describe, it, expect } from "vitest";
import { sceneFrameKey } from "@/game/state/frameKey";
import { initialState, type PlaythroughState } from "@/game/state/playthrough";
import { getSample } from "@/lib/samples";

const level = getSample("hollow-pines").level;

describe("sceneFrameKey", () => {
  const start = initialState(level);

  it("names the beat and the room", () => {
    expect(sceneFrameKey(start)).toBe("arrival:-");
    expect(sceneFrameKey({ ...start, beat: "room", currentRoomIndex: 2 })).toBe("room:2");
  });

  it("changes when the room changes within the room beat", () => {
    const a: PlaythroughState = { ...start, beat: "room", currentRoomIndex: 0 };
    const b: PlaythroughState = { ...start, beat: "room", currentRoomIndex: 1 };
    expect(sceneFrameKey(a)).not.toBe(sceneFrameKey(b));
  });

  it("ignores state that does not change the place (clock, choices)", () => {
    const later: PlaythroughState = { ...start, playClockSec: 42, choices: { 0: { kind: "let-it-be" } } };
    expect(sceneFrameKey(later)).toBe(sceneFrameKey(start));
  });
});
