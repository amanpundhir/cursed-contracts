// Unit tests for the triangle budget probe's write schedule (Requirement 28.1, task 15.2).
import { describe, expect, it } from "vitest";
import {
  TRIANGLE_COUNTER_PRIORITY,
  TRIANGLE_PUBLISH_INTERVAL_FRAMES,
  shouldPublishTriangles,
} from "@/game/effects/triangleCount";

describe("shouldPublishTriangles", () => {
  it("writes the first frame of a place at once", () => {
    expect(shouldPublishTriangles(1, "hallway:-", null)).toBe(true);
    expect(shouldPublishTriangles(1, "room:0", "hallway:-")).toBe(true);
  });

  it("waits for the interval while the place stays the same", () => {
    expect(shouldPublishTriangles(1, "room:0", "room:0")).toBe(false);
    expect(shouldPublishTriangles(TRIANGLE_PUBLISH_INTERVAL_FRAMES - 1, "room:0", "room:0")).toBe(false);
    expect(shouldPublishTriangles(TRIANGLE_PUBLISH_INTERVAL_FRAMES, "room:0", "room:0")).toBe(true);
  });

  it("writes at a low rate and resets before every other frame callback", () => {
    expect(TRIANGLE_PUBLISH_INTERVAL_FRAMES).toBeGreaterThanOrEqual(10);
    // Negative: R3F still renders by itself (only priorities above 0 take over).
    expect(TRIANGLE_COUNTER_PRIORITY).toBeLessThan(0);
  });
});
