// Encounter timing (Requirements 14.1, 14.6, 14.7, 22.1, 22.2, 22.4).
import { describe, it, expect } from "vitest";
import {
  lightOnAt,
  outroDurationSec,
  outroPhaseFor,
  riseDurationSec,
  type ComfortTiming,
} from "@/game/state/encounter";
import { flickerSchedule } from "@/game/logic/flicker";

const ALL_COMFORT: ComfortTiming[] = [
  { reducedScares: false, reducedMotion: false },
  { reducedScares: true, reducedMotion: false },
  { reducedScares: false, reducedMotion: true },
  { reducedScares: true, reducedMotion: true },
];

describe("riseDurationSec", () => {
  it("is the 3 s rise budget with default comfort settings", () => {
    expect(riseDurationSec({ reducedScares: false, reducedMotion: false })).toBe(3);
  });

  it("is positive and at most 3 s in every setting", () => {
    for (const c of ALL_COMFORT) {
      expect(riseDurationSec(c)).toBeGreaterThan(0);
      expect(riseDurationSec(c)).toBeLessThanOrEqual(3);
    }
  });

  it("is a gentle fade of at least 1 s whenever reduced scares is on", () => {
    expect(riseDurationSec({ reducedScares: true, reducedMotion: false })).toBeGreaterThanOrEqual(1);
    expect(riseDurationSec({ reducedScares: true, reducedMotion: true })).toBeGreaterThanOrEqual(1);
  });

  it("is at most 1 s under reduced motion alone", () => {
    expect(riseDurationSec({ reducedScares: false, reducedMotion: true })).toBeLessThanOrEqual(1);
  });
});

describe("outroDurationSec", () => {
  it("is positive and at most 2 s for both outros in every setting", () => {
    for (const c of ALL_COMFORT) {
      for (const kind of ["banish", "let-it-be"] as const) {
        expect(outroDurationSec(kind, c)).toBeGreaterThan(0);
        expect(outroDurationSec(kind, c)).toBeLessThanOrEqual(2);
      }
    }
  });

  it("is shorter under reduced motion", () => {
    for (const kind of ["banish", "let-it-be"] as const) {
      expect(outroDurationSec(kind, { reducedScares: false, reducedMotion: true })).toBeLessThan(
        outroDurationSec(kind, { reducedScares: false, reducedMotion: false }),
      );
    }
  });

  it("maps banish to dissolving and let-it-be to attaching", () => {
    expect(outroPhaseFor("banish")).toBe("dissolving");
    expect(outroPhaseFor("let-it-be")).toBe("attaching");
  });
});

describe("lightOnAt", () => {
  const steps = flickerSchedule({ reducedScares: false });

  it("follows the flicker steps and ends with the light on", () => {
    expect(lightOnAt(steps, 0)).toBe(false);
    expect(lightOnAt(steps, 0.15)).toBe(true);
    expect(lightOnAt(steps, 0.35)).toBe(false);
    expect(lightOnAt(steps, 1)).toBe(true);
    expect(lightOnAt(steps, 2.5)).toBe(true);
  });

  it("is always on under reduced scares (no flicker)", () => {
    const calm = flickerSchedule({ reducedScares: true });
    for (const t of [0, 0.05, 0.3, 0.7, 1, 3]) expect(lightOnAt(calm, t)).toBe(true);
  });
});
