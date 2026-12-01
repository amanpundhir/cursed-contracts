// Unit tests for the front door swing timing (src/game/logic/doorSwing.ts).
// Requirements 7.1, 22.3.
import { describe, expect, it } from "vitest";
import {
  DOOR_AUTO_OPEN_DELAY_SEC,
  DOOR_OPEN_ANGLE,
  DOOR_SWING_SEC,
  easeOutCubic,
  openFraction,
  startSwing,
  swingAngleAt,
  wantsOpen,
} from "@/game/logic/doorSwing";

describe("door swing", () => {
  it("a full swing takes DOOR_SWING_SEC, eases out, and ends exactly open", () => {
    const swing = startSwing(0, DOOR_OPEN_ANGLE, false);
    expect(swing.durationSec).toBeCloseTo(DOOR_SWING_SEC);
    expect(swingAngleAt(swing, 0)).toBe(0);
    // Ease-out: more than half way at the half-time mark.
    expect(swingAngleAt(swing, DOOR_SWING_SEC / 2)).toBeGreaterThan(DOOR_OPEN_ANGLE / 2);
    expect(swingAngleAt(swing, DOOR_SWING_SEC)).toBe(DOOR_OPEN_ANGLE);
    expect(swingAngleAt(swing, DOOR_SWING_SEC + 5)).toBe(DOOR_OPEN_ANGLE);
  });

  it("the angle never moves backwards during a swing", () => {
    const swing = startSwing(0, DOOR_OPEN_ANGLE, false);
    let last = -Infinity;
    for (let t = 0; t <= DOOR_SWING_SEC + 0.1; t += 0.05) {
      const a = swingAngleAt(swing, t);
      expect(a).toBeGreaterThanOrEqual(last);
      expect(a).toBeLessThanOrEqual(DOOR_OPEN_ANGLE);
      last = a;
    }
  });

  it("a partial swing is proportionally shorter", () => {
    const swing = startSwing(DOOR_OPEN_ANGLE / 2, 0, false);
    expect(swing.durationSec).toBeCloseTo(DOOR_SWING_SEC / 2);
  });

  it("reduced motion is a cut: no swing", () => {
    const swing = startSwing(0, DOOR_OPEN_ANGLE, true);
    expect(swing.durationSec).toBe(0);
    expect(swingAngleAt(swing, 0)).toBe(DOOR_OPEN_ANGLE);
  });

  it("'auto' opens after the delay, or at once under reduced motion", () => {
    expect(wantsOpen("auto", 0, false)).toBe(false);
    expect(wantsOpen("auto", DOOR_AUTO_OPEN_DELAY_SEC, false)).toBe(true);
    expect(wantsOpen("auto", 0, true)).toBe(true);
    expect(wantsOpen(false, 100, true)).toBe(false);
    expect(wantsOpen(true, 0, false)).toBe(true);
  });

  it("easeOutCubic and openFraction clamp to 0 … 1", () => {
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
    expect(openFraction(0)).toBe(0);
    expect(openFraction(DOOR_OPEN_ANGLE * 2)).toBe(1);
  });
});
