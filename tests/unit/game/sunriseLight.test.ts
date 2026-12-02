// Sunrise light timing (fine-print-manor task 12.1, Requirements 19.3, 22.3):
// the room fills with the Sunrise_Colour light within 3 s of opening the
// curtains (0.5 s under reduced motion), and the ghost silhouettes are fully
// dissolved by then.
import { describe, expect, it } from "vitest";
import {
  CURTAIN_OPEN_SEC,
  SILHOUETTE_OPACITY,
  SILHOUETTE_OPACITY_REDUCED_SCARES,
  SUNBEAM_PEAK,
  SUNRISE_FILL_REDUCED_SEC,
  SUNRISE_FILL_SEC,
  curtainOpenFraction,
  lightLevel,
  presencesStill,
  silhouetteOpacity,
  silhouetteRise,
  sunbeamStrength,
} from "@/game/sunrise/sunriseLight";

describe("lightLevel", () => {
  it("stays dim while the curtains are closed", () => {
    for (const t of [0, 1, 10, Number.POSITIVE_INFINITY]) {
      expect(lightLevel(t, false, false)).toBe(0);
      expect(lightLevel(t, false, true)).toBe(0);
    }
  });

  it("fills the room within 3 s, rising all the way", () => {
    expect(SUNRISE_FILL_SEC).toBeLessThanOrEqual(3);
    expect(lightLevel(0, true, false)).toBe(0);
    expect(lightLevel(SUNRISE_FILL_SEC / 2, true, false)).toBeCloseTo(0.5, 5);
    expect(lightLevel(3, true, false)).toBe(1);
    expect(lightLevel(Number.POSITIVE_INFINITY, true, false)).toBe(1);
    let last = 0;
    for (let t = 0; t <= 3; t += 0.1) {
      const level = lightLevel(t, true, false);
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
  });

  it("is a quick fade of at most 0.5 s under reduced motion", () => {
    expect(SUNRISE_FILL_REDUCED_SEC).toBeLessThanOrEqual(0.5);
    expect(lightLevel(0.5, true, true)).toBe(1);
  });
});

describe("curtainOpenFraction", () => {
  it("slides open after the click, and cuts open under reduced motion", () => {
    expect(curtainOpenFraction(5, false, false)).toBe(0);
    expect(curtainOpenFraction(0, true, false)).toBe(0);
    expect(curtainOpenFraction(CURTAIN_OPEN_SEC, true, false)).toBe(1);
    expect(curtainOpenFraction(0, true, true)).toBe(1);
  });
});

describe("silhouettes", () => {
  it("are faint in the dim room and fainter under reduced scares", () => {
    expect(silhouetteOpacity(0, false)).toBe(SILHOUETTE_OPACITY);
    expect(silhouetteOpacity(0, true)).toBe(SILHOUETTE_OPACITY_REDUCED_SCARES);
    expect(SILHOUETTE_OPACITY).toBeLessThan(0.5);
  });

  it("dissolve to 0 before the light has filled the room", () => {
    for (const reducedMotion of [false, true]) {
      const fill = reducedMotion ? SUNRISE_FILL_REDUCED_SEC : SUNRISE_FILL_SEC;
      for (const reducedScares of [false, true]) {
        expect(silhouetteOpacity(lightLevel(fill, true, reducedMotion), reducedScares)).toBe(0);
      }
    }
    expect(silhouetteOpacity(1, false)).toBe(0);
  });

  it("drift up while dissolving, but not under reduced motion", () => {
    expect(silhouetteRise(0, false)).toBe(0);
    expect(silhouetteRise(1, false)).toBeGreaterThan(0);
    expect(silhouetteRise(1, true)).toBe(0);
  });

  it("only fade (never brighten) as the light rises", () => {
    for (const reducedScares of [false, true]) {
      let last = silhouetteOpacity(0, reducedScares);
      for (let level = 0; level <= 1.0001; level += 0.05) {
        const o = silhouetteOpacity(level, reducedScares);
        expect(o).toBeLessThanOrEqual(last + 1e-12);
        last = o;
      }
    }
  });

  it("hold still under reduced motion or reduced scares, and swirl otherwise", () => {
    expect(presencesStill(false, false)).toBe(false);
    expect(presencesStill(true, false)).toBe(true);
    expect(presencesStill(false, true)).toBe(true);
    expect(presencesStill(true, true)).toBe(true);
  });
});

describe("sunbeams", () => {
  it("are off in the dim room and reach SUNBEAM_PEAK in full light, well below the 1.4 bloom threshold", () => {
    expect(sunbeamStrength(0)).toBe(0);
    expect(sunbeamStrength(lightLevel(0, false, false))).toBe(0);
    expect(sunbeamStrength(1)).toBe(SUNBEAM_PEAK);
    expect(SUNBEAM_PEAK).toBeGreaterThan(0);
    expect(SUNBEAM_PEAK).toBeLessThan(0.5);
  });

  it("follow the light up and never jump (no flash, no flicker)", () => {
    let last = 0;
    for (const reducedMotion of [false, true]) {
      last = 0;
      for (let t = 0; t <= 3; t += 0.02) {
        const s = sunbeamStrength(lightLevel(t, true, reducedMotion));
        expect(s).toBeGreaterThanOrEqual(last);
        expect(s).toBeLessThanOrEqual(SUNBEAM_PEAK);
        last = s;
      }
      expect(last).toBe(SUNBEAM_PEAK);
    }
  });
});
