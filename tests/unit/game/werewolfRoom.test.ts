// Werewolf costume placement, light maths and the decorative word shuffle
// (fine-print-manor Requirements 12.3, 12.8, 12.9, 13.2, 22.4). Only the pure
// helpers are exercised; no component is rendered, so node is enough.

import { describe, expect, it } from "vitest";
import {
  MOON_DRIFT_DEPTH,
  WEREWOLF_LECTERN,
  moonDrift,
  werewolfLightSpots,
  werewolfPlacements,
  wolfEmissive,
  type Box,
} from "@/game/rooms/WerewolfRoom";
import {
  BOOK_PAGES,
  ROWS_PER_PAGE,
  WEREWOLF_WORDS,
  WORD_SHUFFLE_PERIOD_SEC,
  arrangeWords,
  shuffleStep,
  type WordSpot,
} from "@/game/rooms/werewolfWords";
import { roomWallPlaces } from "@/game/rooms/wallPlaces";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";

const L = ROOM_LAYOUT;
const placements = werewolfPlacements(L);
const boxes: { part: string; box: Box }[] = [
  ...placements.wood.map((box) => ({ part: "wood", box })),
  ...placements.books.map((box) => ({ part: "book", box })),
];

/** Axis-aligned extents of a box. */
function extents(b: Box) {
  const [x, y, z] = b.position;
  const [sx, sy, sz] = b.size;
  return { x0: x - sx / 2, x1: x + sx / 2, y0: y - sy / 2, y1: y + sy / 2, z0: z - sz / 2, z1: z + sz / 2 };
}

/** Horizontal distance from (px, pz) to the nearest point of a box footprint. */
function footprintDistance(b: Box, px: number, pz: number): number {
  const e = extents(b);
  const dx = Math.max(e.x0 - px, 0, px - e.x1);
  const dz = Math.max(e.z0 - pz, 0, pz - e.z1);
  return Math.hypot(dx, dz);
}

describe("werewolfPlacements", () => {
  it("keeps every box inside the room", () => {
    for (const { part, box } of boxes) {
      const e = extents(box);
      expect(e.x0, part).toBeGreaterThanOrEqual(-L.width / 2);
      expect(e.x1, part).toBeLessThanOrEqual(L.width / 2);
      expect(e.z0, part).toBeGreaterThanOrEqual(-L.depth / 2);
      expect(e.z1, part).toBeLessThanOrEqual(L.depth / 2);
      expect(e.y0, part).toBeGreaterThanOrEqual(0);
      expect(e.y1, part).toBeLessThanOrEqual(L.height);
    }
  });

  it("leaves the ghost circle, the parchment, the plaques and the camera corridor clear", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const { part, box } of boxes) {
      expect(footprintDistance(box, gx, gz), part).toBeGreaterThan(L.ghostClearRadius + 0.3);
      const e = extents(box);
      // Parchment (x 0.85–2.35, z -2.0) and plaques (x up to ±1.75, z -1.7).
      const inEncounterZone = e.x0 < 2.4 && e.x1 > -2.4 && e.z0 < -1.2 && e.z1 > -2.4;
      expect(inEncounterZone, part).toBe(false);
      // Glide corridor: |x| ≤ 0.6, y 1.5–2.0, z 0.2–4.7.
      const inCorridor = e.x0 < 0.6 && e.x1 > -0.6 && e.y0 < 2.0 && e.y1 > 1.5 && e.z0 < 4.7 && e.z1 > 0.2;
      expect(inCorridor, part).toBe(false);
    }
  });

  it("keeps everything near a side wall below the wall-text band", () => {
    for (const { part, box } of boxes) {
      const e = extents(box);
      if (Math.max(Math.abs(e.x0), Math.abs(e.x1)) > L.width / 2 - L.wallTextDepth) {
        expect(e.y1, part).toBeLessThan(L.wallTextMinY);
      }
    }
  });

  it("never covers a wall-clause place", () => {
    for (const place of roomWallPlaces(L)) {
      const [px, py, pz] = place.position;
      const p = { y0: py - place.height / 2, y1: py + place.height / 2, z0: pz - place.width / 2, z1: pz + place.width / 2 };
      for (const { part, box } of boxes) {
        const e = extents(box);
        const edge = L.width / 2 - L.wallTextDepth;
        const nearWall = px < 0 ? e.x0 < -edge : e.x1 > edge;
        const overlaps = e.y0 < p.y1 && e.y1 > p.y0 && e.z0 < p.z1 && e.z1 > p.z0;
        expect(nearWall && overlaps, part).toBe(false);
      }
    }
  });

  it("puts the lectern outside the ghost circle and the encounter zone", () => {
    const { x, z, reach } = WEREWOLF_LECTERN;
    const [gx, , gz] = L.ghostSpot;
    expect(Math.hypot(x - gx, z - gz) - reach).toBeGreaterThan(L.ghostClearRadius + 0.3);
    expect(z + reach).toBeLessThan(-2.4);
  });

  it("is deterministic and stays well under the triangle budget", () => {
    expect(werewolfPlacements(L)).toEqual(placements);
    expect(placements.books.length).toBeGreaterThan(300);
    // 12 triangles per box; the window, lectern and ghost feature add well under 1k.
    expect((placements.books.length + placements.wood.length) * 12).toBeLessThan(18_000);
  });
});

describe("werewolfLightSpots", () => {
  it("uses fewer lights on Low than on High, and at most three", () => {
    expect(werewolfLightSpots("Low").length).toBeLessThan(werewolfLightSpots("High").length);
    expect(werewolfLightSpots("High").length).toBeLessThanOrEqual(3);
    expect(werewolfLightSpots("Low").some((s) => s.kind === "spot")).toBe(true);
  });
});

describe("moonDrift", () => {
  it("is exactly 1 when steady", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(moonDrift(t, true)).toBe(1);
  });

  it("dims slowly and gently within the drift depth", () => {
    const values = Array.from({ length: 600 }, (_, i) => moonDrift(i / 30, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - MOON_DRIFT_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
    // No steps: neighbouring frames (1/30 s apart) differ by well under 1 %.
    for (let i = 1; i < values.length; i += 1) expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.01);
  });
});

describe("wolfEmissive", () => {
  it("is steady when not pulsing and stays in range when pulsing", () => {
    const glow = 1.4;
    expect(wolfEmissive(glow, false, 0)).toBe(wolfEmissive(glow, false, 3.3));
    for (let i = 0; i < 100; i += 1) {
      const v = wolfEmissive(glow, true, i / 20);
      expect(v).toBeGreaterThanOrEqual(0.3 + 0.5 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.3 + 0.5 * glow + 1e-9);
    }
  });
});

describe("arrangeWords (decorative words only)", () => {
  const readingOrder = (spots: readonly WordSpot[]) =>
    [...spots].sort((a, b) => a.page - b.page || a.row - b.row).map((s) => s.word);

  it("always shows each fixed decorative word exactly once, on its own row", () => {
    for (const reduced of [false, true]) {
      for (let seed = 0; seed < 5; seed += 1) {
        for (let step = 0; step < 40; step += 1) {
          const spots = arrangeWords(step, seed, reduced);
          expect([...spots.map((s) => s.word)].sort()).toEqual([...WEREWOLF_WORDS].sort());
          const rows = new Set(spots.map((s) => s.page * ROWS_PER_PAGE + s.row));
          expect(rows.size).toBe(spots.length);
          for (const s of spots) {
            expect(s.page).toBeGreaterThanOrEqual(0);
            expect(s.page).toBeLessThan(BOOK_PAGES);
            expect(s.row).toBeGreaterThanOrEqual(0);
            expect(s.row).toBeLessThan(ROWS_PER_PAGE);
            expect(s.indent).toBeGreaterThanOrEqual(0);
            expect(s.indent).toBeLessThan(1);
          }
        }
      }
    }
  });

  it("is deterministic per step and seed, and actually rearranges between steps", () => {
    expect(arrangeWords(3, 7, false)).toEqual(arrangeWords(3, 7, false));
    const orders = new Set(Array.from({ length: 12 }, (_, step) => readingOrder(arrangeWords(step, 7, false)).join(" ")));
    expect(orders.size).toBeGreaterThan(1);
  });

  it("keeps the original order, still, under reduced motion", () => {
    const still = arrangeWords(0, 7, true);
    expect(readingOrder(still)).toEqual([...WEREWOLF_WORDS]);
    for (const s of still) expect(s.indent).toBe(0);
    expect(arrangeWords(9, 3, true)).toEqual(still);
  });
});

describe("shuffleStep", () => {
  it("advances once per shuffle period and starts at 0", () => {
    expect(shuffleStep(0)).toBe(0);
    expect(shuffleStep(-1)).toBe(0);
    expect(shuffleStep(WORD_SHUFFLE_PERIOD_SEC - 0.01)).toBe(0);
    expect(shuffleStep(WORD_SHUFFLE_PERIOD_SEC)).toBe(1);
    expect(shuffleStep(WORD_SHUFFLE_PERIOD_SEC * 4.5)).toBe(4);
    expect(WORD_SHUFFLE_PERIOD_SEC).toBeGreaterThanOrEqual(2);
    expect(WORD_SHUFFLE_PERIOD_SEC).toBeLessThanOrEqual(3);
  });
});
