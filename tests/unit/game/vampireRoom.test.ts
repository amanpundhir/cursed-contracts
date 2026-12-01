// Vampire costume placement and light maths (fine-print-manor Requirements
// 12.3, 12.4, 13.2, 22.1). Only the pure helpers are exercised; no component
// is rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import {
  CANDLE_FLICKER_DEPTH,
  candleFlicker,
  fangEmissive,
  vampireLightSpots,
  vampirePlacements,
  type Placement,
} from "@/game/rooms/VampireRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";

const L = ROOM_LAYOUT;
const parts: [string, Placement[]][] = Object.entries(vampirePlacements(L));
const all = parts.flatMap(([part, list]) =>
  list.map((p) => ({ part, x: p.position[0], y: p.position[1], z: p.position[2] })),
);

describe("vampirePlacements", () => {
  it("keeps every prop inside the room", () => {
    for (const p of all) {
      expect(Math.abs(p.x), p.part).toBeLessThan(L.width / 2);
      expect(Math.abs(p.z), p.part).toBeLessThan(L.depth / 2);
      expect(p.y, p.part).toBeGreaterThanOrEqual(0);
      expect(p.y, p.part).toBeLessThan(L.height);
    }
  });

  it("leaves the ghost circle, the parchment and the choice plaques clear", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const p of all) {
      expect(Math.hypot(p.x - gx, p.z - gz), p.part).toBeGreaterThan(L.ghostClearRadius + 0.3);
      // Parchment (x 0.85–2.35, z -2.0) and plaques (x ±0.5…±1.75, z -1.7).
      const inEncounterZone = Math.abs(p.x) < 2.4 && p.z < -1.2 && p.z > -2.4;
      expect(inEncounterZone, p.part).toBe(false);
    }
  });

  it("keeps everything near a side wall below the wall-text band", () => {
    for (const p of all) {
      if (Math.abs(p.x) > L.width / 2 - L.wallTextDepth - 0.2) {
        expect(p.y, p.part).toBeLessThan(L.wallTextMinY);
      }
    }
  });
});

describe("vampireLightSpots", () => {
  it("uses fewer lights on Low than on High, and at most three", () => {
    expect(vampireLightSpots("Low").length).toBeLessThan(vampireLightSpots("High").length);
    expect(vampireLightSpots("High").length).toBeLessThanOrEqual(3);
  });
});

describe("candleFlicker", () => {
  it("is exactly 1 when steady", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(candleFlicker(t, 1.3, true)).toBe(1);
  });

  it("varies gently within the flicker depth", () => {
    const values = Array.from({ length: 600 }, (_, i) => candleFlicker(i / 60, 2.1, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - CANDLE_FLICKER_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + CANDLE_FLICKER_DEPTH + 1e-9);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

describe("fangEmissive", () => {
  it("is steady when not pulsing and stays in range when pulsing", () => {
    const glow = 1.4;
    expect(fangEmissive(glow, false, 0)).toBe(fangEmissive(glow, false, 3.3));
    for (let i = 0; i < 100; i += 1) {
      const v = fangEmissive(glow, true, i / 20);
      expect(v).toBeGreaterThanOrEqual(0.3 + 0.5 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.3 + 0.5 * glow + 1e-9);
    }
  });
});
