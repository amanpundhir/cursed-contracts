// Mouse_Look clamp (fine-print-manor Requirements 9.4, 9.5). Pure helpers
// only, so the node environment is enough.

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  MAX_PITCH_DEG,
  MAX_YAW_DEG,
  POINTER_IDLE_MS,
  activePointer,
  followLook,
  mouseLookAngles,
  type MouseLookAngles,
} from "@/game/camera/mouseLook";

const ON = { reducedMotion: false };
const REDUCED = { reducedMotion: true };

describe("mouseLookAngles", () => {
  it("turns by exactly the limit at the screen edges and corners", () => {
    expect(mouseLookAngles({ x: 1, y: 0 }, ON)).toEqual({ yawDeg: MAX_YAW_DEG, pitchDeg: 0 });
    expect(mouseLookAngles({ x: -1, y: 0 }, ON)).toEqual({ yawDeg: -MAX_YAW_DEG, pitchDeg: 0 });
    expect(mouseLookAngles({ x: 0, y: 1 }, ON)).toEqual({ yawDeg: 0, pitchDeg: MAX_PITCH_DEG });
    expect(mouseLookAngles({ x: 0, y: -1 }, ON)).toEqual({ yawDeg: 0, pitchDeg: -MAX_PITCH_DEG });
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        expect(mouseLookAngles({ x, y }, ON)).toEqual({ yawDeg: x * 20, pitchDeg: y * 10 });
      }
    }
  });

  it("clamps positions beyond the screen, including ±Infinity", () => {
    expect(mouseLookAngles({ x: 3.5, y: -7 }, ON)).toEqual({ yawDeg: 20, pitchDeg: -10 });
    expect(mouseLookAngles({ x: -Infinity, y: Infinity }, ON)).toEqual({ yawDeg: -20, pitchDeg: 10 });
  });

  it("treats NaN as the centre", () => {
    expect(mouseLookAngles({ x: Number.NaN, y: Number.NaN }, ON)).toEqual({ yawDeg: 0, pitchDeg: 0 });
    expect(mouseLookAngles({ x: Number.NaN, y: 1 }, ON)).toEqual({ yawDeg: 0, pitchDeg: 10 });
  });

  it("is centred with no pointer (outside the Scene)", () => {
    expect(mouseLookAngles(null, ON)).toEqual({ yawDeg: 0, pitchDeg: 0 });
  });

  it("is off under reduced motion, even at the edges", () => {
    expect(mouseLookAngles({ x: 1, y: 1 }, REDUCED)).toEqual({ yawDeg: 0, pitchDeg: 0 });
    expect(mouseLookAngles({ x: -1, y: -1 }, REDUCED)).toEqual({ yawDeg: 0, pitchDeg: 0 });
  });

  it("never exceeds ±20° / ±10° for any x, y (finite, infinite or NaN)", () => {
    const coord = fc.oneof(
      fc.double({ min: -1, max: 1, noNaN: true }),
      fc.double(), // any double, including ±Infinity and NaN
      fc.constantFrom(Infinity, -Infinity, Number.NaN),
    );
    fc.assert(
      fc.property(coord, coord, fc.boolean(), (x, y, reducedMotion) => {
        const { yawDeg, pitchDeg } = mouseLookAngles({ x, y }, { reducedMotion });
        expect(Number.isFinite(yawDeg)).toBe(true);
        expect(Number.isFinite(pitchDeg)).toBe(true);
        expect(Math.abs(yawDeg)).toBeLessThanOrEqual(MAX_YAW_DEG);
        expect(Math.abs(pitchDeg)).toBeLessThanOrEqual(MAX_PITCH_DEG);
      }),
    );
  });
});

describe("activePointer", () => {
  const sample = { x: 0.8, y: -0.4, movedAtMs: 1000 };

  it("passes a recently moved pointer through", () => {
    expect(activePointer(sample, 1000)).toEqual({ x: 0.8, y: -0.4 });
    expect(activePointer(sample, 1000 + POINTER_IDLE_MS - 1)).toEqual({ x: 0.8, y: -0.4 });
  });

  it("returns null once the pointer is idle, so the look centres", () => {
    for (const now of [1000 + POINTER_IDLE_MS, 1000 + POINTER_IDLE_MS + 5000]) {
      const pointer = activePointer(sample, now);
      expect(pointer).toBeNull();
      expect(mouseLookAngles(pointer, ON)).toEqual({ yawDeg: 0, pitchDeg: 0 });
    }
  });

  it("returns null with no sample", () => {
    expect(activePointer(null, 0)).toBeNull();
  });
});

describe("followLook", () => {
  const target: MouseLookAngles = { yawDeg: 20, pitchDeg: -10 };

  it("converges towards the target without overshooting", () => {
    let current: MouseLookAngles = { yawDeg: 0, pitchDeg: 0 };
    let lastGap = Infinity;
    for (let i = 0; i < 120; i += 1) {
      current = followLook(current, target, 1 / 60);
      expect(current.yawDeg).toBeGreaterThanOrEqual(0);
      expect(current.yawDeg).toBeLessThanOrEqual(20);
      expect(current.pitchDeg).toBeLessThanOrEqual(0);
      expect(current.pitchDeg).toBeGreaterThanOrEqual(-10);
      const gap = Math.abs(target.yawDeg - current.yawDeg) + Math.abs(target.pitchDeg - current.pitchDeg);
      expect(gap).toBeLessThan(lastGap);
      lastGap = gap;
    }
    expect(lastGap).toBeLessThan(0.01);
  });

  it("does not overshoot even with a huge time step, and stays put with none", () => {
    const start: MouseLookAngles = { yawDeg: -5, pitchDeg: 4 };
    const big = followLook(start, target, 1000);
    expect(big.yawDeg).toBeLessThanOrEqual(20);
    expect(big.pitchDeg).toBeGreaterThanOrEqual(-10);
    expect(followLook(start, target, 0)).toEqual(start);
    expect(followLook(start, target, Number.NaN)).toEqual(start);
  });
});
