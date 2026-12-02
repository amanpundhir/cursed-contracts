// Mummy costume placement, dust and light maths (fine-print-manor Requirements
// 12.3, 12.7, 13.2, 22.1). Only the pure helpers are exercised; no component
// is rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import {
  DUST_COUNT,
  GHOST_PADLOCK,
  GHOST_WRAPS,
  TORCH_FLICKER_DEPTH,
  bandageEmissive,
  dustBounds,
  dustMotes,
  dustPosition,
  ghostBodyRadius,
  ghostChainLinks,
  inDustKeepOut,
  mummyCobwebs,
  mummyLightSpots,
  mummyPlacements,
  torchFlicker,
  type Placement,
} from "@/game/rooms/MummyRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { GHOST_SHAPE } from "@/game/ghost/shape";

const L = ROOM_LAYOUT;
const parts: [string, Placement[]][] = Object.entries(mummyPlacements(L));
const all = [
  ...parts.flatMap(([part, list]) => list.map((p) => ({ part, x: p.position[0], y: p.position[1], z: p.position[2] }))),
  ...mummyCobwebs(L).map((w) => ({ part: "cobweb", x: w.position[0], y: w.position[1], z: w.position[2] })),
];

describe("mummyPlacements", () => {
  it("keeps every prop inside the room", () => {
    for (const p of all) {
      expect(Math.abs(p.x), p.part).toBeLessThan(L.width / 2);
      expect(Math.abs(p.z), p.part).toBeLessThan(L.depth / 2);
      expect(p.y, p.part).toBeGreaterThanOrEqual(0);
      expect(p.y, p.part).toBeLessThan(L.height);
    }
  });

  it("leaves the ghost circle, the parchment, the plaques and the camera path clear", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const p of all) {
      expect(Math.hypot(p.x - gx, p.z - gz), p.part).toBeGreaterThan(L.ghostClearRadius + 0.3);
      // Parchment (x 0.85–2.35, z -2.0) and plaques (x ±0.5…±1.75, z -1.7).
      const inEncounterZone = Math.abs(p.x) < 2.4 && p.z < -1.2 && p.z > -2.4;
      expect(inEncounterZone, p.part).toBe(false);
      // The camera glides along x ≈ 0…0.3 at eye height from the doorway in.
      const inCameraPath = Math.abs(p.x) < 0.9 && p.y > 1.3 && p.y < 2.3 && p.z > -0.5;
      expect(inCameraPath, p.part).toBe(false);
    }
  });

  it("keeps everything near a side wall out of the wall-text band", () => {
    for (const p of all) {
      if (Math.abs(p.x) > L.width / 2 - L.wallTextDepth - 0.2) {
        const inBand = p.y >= L.wallTextMinY && p.y <= L.wallTextMaxY;
        expect(inBand, p.part).toBe(false);
      }
    }
  });

  it("keeps the sarcophagi, with their effigies, below the wall-text band", () => {
    const p = mummyPlacements(L);
    for (const e of [...p.lids, ...p.effigies, ...p.effigyHeads]) expect(e.position[1]).toBeLessThan(0.8);
  });
});

describe("dust motes", () => {
  it("uses fewer motes on Low, a few hundred on High", () => {
    expect(DUST_COUNT.Low).toBeLessThan(DUST_COUNT.High);
    expect(DUST_COUNT.High).toBeGreaterThanOrEqual(200);
    expect(dustMotes(DUST_COUNT.High, L)).toHaveLength(DUST_COUNT.High);
  });

  it("is the same on every visit", () => {
    expect(dustMotes(50, L)).toEqual(dustMotes(50, L));
  });

  it("stays in the room and out of the keep-out zones at any time", () => {
    const b = dustBounds(L);
    const motes = dustMotes(DUST_COUNT.High, L);
    for (const t of [0, 1.7, 13, 95.5, 600]) {
      for (const m of motes) {
        const [x, y, z] = dustPosition(m, t, L);
        expect(y).toBeGreaterThanOrEqual(b.minY);
        expect(y).toBeLessThanOrEqual(b.maxY);
        expect(Math.abs(x)).toBeLessThan(L.width / 2);
        expect(Math.abs(z)).toBeLessThan(L.depth / 2);
        expect(inDustKeepOut(x, z)).toBe(false);
      }
    }
  });

  it("drifts over time and wraps back to the top", () => {
    const [m] = dustMotes(1, L);
    expect(dustPosition(m, 2, L)).not.toEqual(dustPosition(m, 0, L));
    const b = dustBounds(L);
    const cycle = (b.maxY - b.minY) / m.speed;
    expect(dustPosition(m, cycle, L)[1]).toBeCloseTo(dustPosition(m, 0, L)[1], 6);
  });
});

describe("mummyLightSpots and torchFlicker", () => {
  it("uses fewer lights on Low than on High, and at most three", () => {
    expect(mummyLightSpots("Low").length).toBeLessThan(mummyLightSpots("High").length);
    expect(mummyLightSpots("High").length).toBeLessThanOrEqual(3);
  });

  it("is exactly 1 when steady and stays within the flicker depth otherwise", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(torchFlicker(t, 1.3, true)).toBe(1);
    const values = Array.from({ length: 600 }, (_, i) => torchFlicker(i / 60, 2.1, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - TORCH_FLICKER_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + TORCH_FLICKER_DEPTH + 1e-9);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

describe("the ghost's bandages and chain", () => {
  it("leaves the eye holes uncovered and gags the mouth", () => {
    const eyeTop = GHOST_SHAPE.eyeY + 0.09;
    const eyeBottom = GHOST_SHAPE.eyeY - 0.09;
    for (const w of GHOST_WRAPS) {
      // Highest and lowest point of a tilted band at the eyes' x (about ±0.14).
      const r = Math.max(w.radiusTop, w.radiusBottom);
      const drop = Math.abs(Math.sin(w.tiltZ)) * 0.2 + Math.abs(Math.sin(w.tiltX)) * r;
      const top = w.y + w.height / 2 + drop;
      const bottom = w.y - w.height / 2 - drop;
      expect(top < eyeBottom || bottom > eyeTop, `wrap at y ${w.y}`).toBe(true);
    }
    const mouthY = GHOST_SHAPE.mouth[1];
    expect(GHOST_WRAPS.some((w) => Math.abs(w.y - mouthY) < 0.01)).toBe(true);
  });

  it("puts every chain link and the padlock just outside the body", () => {
    const links = ghostChainLinks();
    expect(links.length).toBeGreaterThanOrEqual(10);
    for (const l of [...links, { position: GHOST_PADLOCK.position }]) {
      const [x, y, z] = l.position;
      const r = Math.hypot(x, z);
      expect(r).toBeGreaterThan(ghostBodyRadius(y));
      expect(r).toBeLessThan(ghostBodyRadius(y) + 0.1);
      expect(z).toBeGreaterThan(0); // on the front, facing the player
    }
  });

  it("keeps the bandage glow steady when not pulsing and in range when pulsing", () => {
    const glow = 1.4;
    expect(bandageEmissive(glow, false, 0)).toBe(bandageEmissive(glow, false, 3.3));
    for (let i = 0; i < 100; i += 1) {
      const v = bandageEmissive(glow, true, i / 20);
      expect(v).toBeGreaterThanOrEqual(0.05 + 0.12 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.05 + 0.12 * glow + 1e-9);
    }
  });
});
