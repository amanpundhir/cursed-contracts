// Quality_Setting: what High and Low turn on (fine-print-manor task 9.5,
// Requirements 10.4, 11.1, 11.2; Decision D4).
import { describe, expect, it } from "vitest";
import { INITIAL_QUALITY, QUALITY_OPTIONS, qualitySettings } from "@/game/effects/quality";

describe("qualitySettings", () => {
  it("starts every playthrough at High, and offers High then Low", () => {
    expect(INITIAL_QUALITY).toBe("High");
    expect(QUALITY_OPTIONS).toEqual(["High", "Low"]);
  });

  it("High mounts the composer, allows a device pixel ratio up to 2 and enables the shadow map", () => {
    expect(qualitySettings("High")).toEqual({ composer: true, dpr: [1, 2], shadows: true });
  });

  it("Low has no composer, a device pixel ratio of exactly 1 and no shadows", () => {
    const low = qualitySettings("Low");
    expect(low).toEqual({ composer: false, dpr: 1, shadows: false });
  });

  it("returns the same object for the same quality, so the Canvas props stay stable", () => {
    expect(qualitySettings("Low")).toBe(qualitySettings("Low"));
    expect(qualitySettings("High")).toBe(qualitySettings("High"));
  });
});
