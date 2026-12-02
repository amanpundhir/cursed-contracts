// Flashlight aim (fine-print-manor task 9.5, Requirement 10.2): the beam
// points under the pointer, and at the centre while the pointer is outside
// the Scene or has not moved (the same idle rule as Mouse_Look).
import { describe, expect, it } from "vitest";
import { POINTER_IDLE_MS } from "@/game/camera/mouseLook";
import { flashlightAimNdc, followAim } from "@/game/effects/flashlightAim";

describe("flashlightAimNdc", () => {
  it("points at the centre when there is no pointer (outside, or not moved since the Beat started)", () => {
    expect(flashlightAimNdc(null, 1000)).toEqual({ x: 0, y: 0 });
  });

  it("points under a recently moved pointer", () => {
    expect(flashlightAimNdc({ x: 0.4, y: -0.25, movedAtMs: 1000 }, 1500)).toEqual({ x: 0.4, y: -0.25 });
  });

  it("returns to the centre once the pointer has been idle for POINTER_IDLE_MS", () => {
    const sample = { x: 0.7, y: 0.6, movedAtMs: 0 };
    expect(flashlightAimNdc(sample, POINTER_IDLE_MS - 1)).toEqual({ x: 0.7, y: 0.6 });
    expect(flashlightAimNdc(sample, POINTER_IDLE_MS)).toEqual({ x: 0, y: 0 });
  });

  it("points straight down the view (the crosshair) while the pointer is locked (Requirement 31.7)", () => {
    expect(flashlightAimNdc({ x: 0.4, y: -0.25, movedAtMs: 1000 }, 1500, true)).toEqual({ x: 0, y: 0 });
    expect(flashlightAimNdc(null, 1500, true)).toEqual({ x: 0, y: 0 });
  });

  it("clamps to the canvas and treats NaN as the centre", () => {
    expect(flashlightAimNdc({ x: 3, y: -Infinity, movedAtMs: 0 }, 0)).toEqual({ x: 1, y: -1 });
    expect(flashlightAimNdc({ x: Number.NaN, y: 0.5, movedAtMs: 0 }, 0)).toEqual({ x: 0, y: 0.5 });
  });
});

describe("followAim", () => {
  it("eases towards the target without overshooting", () => {
    const next = followAim({ x: 0, y: 0 }, { x: 1, y: -1 }, 1 / 60, false);
    expect(next.x).toBeGreaterThan(0);
    expect(next.x).toBeLessThan(1);
    expect(next.y).toBeLessThan(0);
    expect(next.y).toBeGreaterThan(-1);
    const later = followAim({ x: 0, y: 0 }, { x: 1, y: -1 }, 10, false);
    expect(later.x).toBeLessThanOrEqual(1);
    expect(later.x).toBeCloseTo(1, 5);
  });

  it("jumps straight to the target when snapping (reduced motion), and holds still for a bad delta", () => {
    expect(followAim({ x: 0, y: 0 }, { x: 0.5, y: 0.2 }, 0, true)).toEqual({ x: 0.5, y: 0.2 });
    expect(followAim({ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.2 }, Number.NaN, false)).toEqual({ x: 0.1, y: 0.1 });
  });
});
