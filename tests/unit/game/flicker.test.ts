// Room-light flicker (Requirement 14.1, 22.1, 22.5).

import { describe, it, expect } from "vitest";
import { flickerSchedule, type FlickerStep } from "@/game/logic/flicker";

/** Start times of each flash (a light-off step). */
function flashTimes(steps: readonly FlickerStep[]): number[] {
  return steps.filter((s) => !s.lightOn).map((s) => s.atSec);
}

describe("flickerSchedule", () => {
  const steps = flickerSchedule({ reducedScares: false });

  it("flickers when reduced scares is off", () => {
    expect(flashTimes(steps).length).toBeGreaterThan(0);
  });

  it("lasts at most 1 second, in time order, and ends with the light on", () => {
    const times = steps.map((s) => s.atSec);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThanOrEqual(0);
    expect(times[times.length - 1]).toBeLessThanOrEqual(1);
    expect(steps[steps.length - 1]?.lightOn).toBe(true);
  });

  it("has at most 3 flashes in any 1-second window", () => {
    const flashes = flashTimes(steps);
    for (const start of flashes) {
      const inWindow = flashes.filter((t) => t >= start && t < start + 1);
      expect(inWindow.length).toBeLessThanOrEqual(3);
    }
  });

  it("is empty when reduced scares is on", () => {
    expect(flickerSchedule({ reducedScares: true })).toEqual([]);
  });
});
