// Werewolf library costume (PC-horror Pass B): placements against the shared
// room rules, lights, moonlight maths, the wolf crest, the triangle budget and
// the decorative word shuffle (fine-print-manor Requirements 12.3, 12.8, 12.9,
// 13.2, 22.4). Only the pure helpers are exercised; no component is rendered,
// so node is enough.

import { describe, expect, it } from "vitest";
import { Group } from "three";
import {
  ARMCHAIR,
  BOOKSHELF,
  BOOK_RUNS,
  BOOK_SET,
  LECTERN_SPOT,
  MOON_DISC,
  MOON_DRIFT_DEPTH,
  MOON_WINDOW,
  SHELF_XS,
  WEREWOLF_SURFACES,
  WOLF_CREST,
  WOLF_CREST_HALF,
  WOLF_EYES,
  candleFlameY,
  crestHalfWidthAt,
  crestRim,
  keepBooks,
  moonDrift,
  moonShaft,
  spineExtents,
  werewolfCostume,
  werewolfFeatureTriangles,
  werewolfLightSpots,
  werewolfObstacles,
  werewolfPlacements,
  werewolfPropBoxes,
  werewolfTriangleEstimate,
  wolfCrestOutline,
  wolfEyeIntensity,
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
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import { ROOM_FLOOR } from "@/game/camera/walk";
import { ROOM_VIEWPOINT } from "@/game/camera/viewpoints";
import { ENCOUNTER_KEEP_CLEAR } from "@/game/ghost/encounterLayout";
import { GHOST_OUTLINE, GHOST_SHAPE, ghostHalfWidthAt } from "@/game/ghost/shape";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { PARCHMENT_SIZE, ROOM_GLIDE_CORRIDOR, ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";
import { checkRoomRules } from "./roomRules";

const L = ROOM_LAYOUT;
const placements = werewolfPlacements(L);

interface Box3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function overlaps(a: Box3, b: Box3): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

describe("Werewolf library layout", () => {
  it("passes the shared room rules (inside, keep-clear, wall band, walkways, reach)", () => {
    checkRoomRules(L, werewolfPropBoxes(L), werewolfCostume.obstacles);
  });

  it("uses the same obstacles as the floor in camera/walk.ts", () => {
    expect(ROOM_FLOOR.width).toBe(L.width);
    expect(ROOM_FLOOR.depth).toBe(L.depth);
    expect(werewolfCostume.obstacles).toEqual(werewolfObstacles(L));
  });

  it("dresses the room as an old library", () => {
    expect(WEREWOLF_SURFACES.floor.texture).toBe("old_wood_floor");
    expect(WEREWOLF_SURFACES.wall.texture).toBe("decrepit_wallpaper");
    expect(WEREWOLF_SURFACES.wainscot?.texture).toBe("dark_wooden_planks");
    expect(WEREWOLF_SURFACES.ceiling.texture).toBe("damaged_plaster");
    expect(WEREWOLF_SURFACES.beams?.texture).toBe("dark_wooden_planks");
    expect(werewolfCostume.ambientDrone).toBe("werewolf");
  });

  it("stands the bookshelves against the back wall, clear of the ghost circle", () => {
    const backZ = -L.depth / 2;
    const [gx, , gz] = L.ghostSpot;
    for (const x of SHELF_XS) {
      const near = Math.max(Math.abs(x) - BOOKSHELF.halfWidth, 0);
      const dz = Math.abs(backZ + 2 * BOOKSHELF.halfDepth - gz);
      expect(Math.hypot(near - Math.abs(gx), dz)).toBeGreaterThan(L.ghostClearRadius);
    }
    for (const s of placements.shelves) expect(s.position[2] - BOOKSHELF.halfDepth).toBeGreaterThanOrEqual(backZ);
  });

  it("keeps every procedural book inside its case, standing on a board under the next one", () => {
    expect(placements.spines.length).toBeGreaterThan(120);
    for (const b of placements.spines) {
      const e = spineExtents(b);
      const cx = SHELF_XS[b.shelf];
      const cz = placements.shelves[b.shelf].position[2];
      expect(e.minX, "inside the case").toBeGreaterThanOrEqual(cx - BOOKSHELF.innerHalfWidth - 1e-6);
      expect(e.maxX, "inside the case").toBeLessThanOrEqual(cx + BOOKSHELF.innerHalfWidth + 1e-6);
      expect(e.minZ).toBeGreaterThanOrEqual(cz - BOOKSHELF.innerHalfDepth);
      expect(e.maxZ).toBeLessThanOrEqual(cz + BOOKSHELF.innerHalfDepth);
      // The board it stands on (or the board under the stack it lies in).
      const opening = BOOKSHELF.boardTops.findLastIndex((top) => e.minY >= top - 0.004);
      if (opening < 0 || e.minY >= BOOKSHELF.height - 1e-6) {
        // A stack lying on top of a case.
        expect(e.minY).toBeGreaterThanOrEqual(BOOKSHELF.height - 1e-6);
        continue;
      }
      const onBoard = Math.abs(e.minY - BOOKSHELF.boardTops[opening]) < 0.004;
      const onBook = placements.spines.some((o) => {
        const f = spineExtents(o);
        return o !== b && o.shelf === b.shelf && Math.abs(f.maxY - e.minY) < 1e-6 && f.minX < e.maxX && f.maxX > e.minX;
      });
      expect(onBoard || onBook, `a book at y ${e.minY.toFixed(3)} rests on a board or a book`).toBe(true);
      expect(e.maxY).toBeLessThanOrEqual(BOOKSHELF.boardUndersides[opening]);
    }
  });

  it("puts the real books on boards tall enough for them, with no procedural book in their place", () => {
    for (const run of placements.bookRunExtents) {
      const opening = BOOKSHELF.boardUndersides[run.opening] - BOOKSHELF.boardTops[run.opening];
      expect(opening).toBeGreaterThan(BOOK_SET.height);
      const cx = SHELF_XS[run.shelf];
      expect(run.minX).toBeGreaterThanOrEqual(cx - BOOKSHELF.innerHalfWidth);
      expect(run.maxX).toBeLessThanOrEqual(cx + BOOKSHELF.innerHalfWidth);
      for (const b of placements.spines.filter((s) => s.shelf === run.shelf)) {
        const e = spineExtents(b);
        const sameBoard = Math.abs(e.minY - run.baseY) < 0.004;
        expect(sameBoard && e.minX < run.maxX && e.maxX > run.minX).toBe(false);
      }
    }
  });

  it("leans books on a neighbour and leaves some gaps, deterministically", () => {
    expect(placements.spines.some((b) => b.roll > 0)).toBe(true);
    expect(placements.spines.some((b) => b.size[0] > b.size[1])).toBe(true); // books lying flat
    expect(werewolfPlacements(L)).toEqual(placements);
  });

  it("turns the lectern towards the player and frames the wraith from both sides of the view", () => {
    const [cx, , cz] = ROOM_VIEWPOINT.position;
    const towardsSpawn = Math.atan2(cx - LECTERN_SPOT.x, cz - LECTERN_SPOT.z);
    expect(Math.abs(towardsSpawn - LECTERN_SPOT.yaw)).toBeLessThan(0.05);
    // Horizontal half field of view at 16:9 with fov 60 is about 45.7°: keep both props inside it.
    const halfFov = Math.atan(Math.tan(Math.PI / 6) * (16 / 9));
    for (const [x, z] of [
      [LECTERN_SPOT.x, LECTERN_SPOT.z],
      [placements.armchair.position[0], placements.armchair.position[2]],
    ]) {
      const angle = Math.abs(Math.atan2(x - cx, cz - z));
      expect(angle).toBeLessThan(halfFov);
      expect(angle).toBeGreaterThan(0.35); // well off the line to the wraith
    }
    expect(Math.sign(LECTERN_SPOT.x)).toBe(-1);
    expect(Math.sign(placements.armchair.position[0])).toBe(1);
  });

  it("keeps the armchair under the parchment's bottom edge", () => {
    const parchmentBottom = L.parchmentSpot[1] - PARCHMENT_SIZE.height / 2;
    expect(ARMCHAIR.height).toBeLessThan(parchmentBottom - 0.1);
  });

  it("hangs the moon inside the window's arch", () => {
    const W = MOON_WINDOW;
    expect(Math.abs(MOON_DISC.x - W.x) + MOON_DISC.radius).toBeLessThan(W.halfWidth);
    const archTop = W.springY + Math.sqrt(W.halfWidth ** 2 - (MOON_DISC.x - W.x) ** 2);
    expect(MOON_DISC.y + MOON_DISC.radius).toBeLessThan(archTop);
    expect(W.springY + W.halfWidth + W.frame).toBeLessThanOrEqual(L.height);
  });

  it("keeps the moonlight shaft in the room and off the parchment, the plaques and the camera's glide", () => {
    const s = moonShaft(L);
    const box: Box3 = { minX: s.minX, maxX: s.maxX, minY: 0, maxY: s.highY, minZ: s.windowZ, maxZ: s.highFloorZ };
    expect(box.minZ).toBeGreaterThan(-L.depth / 2);
    expect(box.maxZ).toBeLessThan(L.depth / 2);
    expect(box.minX).toBeGreaterThan(-L.width / 2);
    expect(box.maxX).toBeLessThan(L.width / 2);
    const [px, py, pz] = L.parchmentSpot;
    const parchment: Box3 = {
      minX: px - PARCHMENT_SIZE.width / 2,
      maxX: px + PARCHMENT_SIZE.width / 2,
      minY: py - PARCHMENT_SIZE.height / 2,
      maxY: py + PARCHMENT_SIZE.height / 2,
      minZ: pz - 0.35,
      maxZ: pz + 0.35,
    };
    expect(overlaps(box, parchment)).toBe(false);
    expect(overlaps(box, ENCOUNTER_KEEP_CLEAR)).toBe(false);
    expect(overlaps(box, ROOM_GLIDE_CORRIDOR)).toBe(false);
    // It lands on the floor in front of the wraith, towards the player.
    expect(s.lowFloorZ).toBeLessThan(L.ghostSpot[2] + 0.5);
    expect(s.highFloorZ).toBeGreaterThan(L.ghostSpot[2] + 1.5);
  });
});

describe("werewolfLightSpots", () => {
  it("uses at most three lights on High and fewer on Low, the moon always", () => {
    const high = werewolfLightSpots("High");
    const low = werewolfLightSpots("Low");
    expect(high.length).toBeLessThanOrEqual(3);
    expect(low.length).toBeLessThan(high.length);
    for (const set of [high, low]) {
      expect(set.filter((l) => l.kind === "moon")).toHaveLength(1);
      expect(set.filter((l) => l.kind === "candle")).toHaveLength(1);
    }
  });

  it("puts the candle light at the flame on the lectern and the moon in front of the window", () => {
    const candle = werewolfLightSpots("High").find((l) => l.kind === "candle");
    expect(candle).toBeDefined();
    expect(candle!.position[1]).toBeCloseTo(candleFlameY() + 0.04, 6);
    expect(Math.hypot(candle!.position[0] - LECTERN_SPOT.x, candle!.position[2] - LECTERN_SPOT.z)).toBeLessThan(0.4);
    const moon = werewolfLightSpots("High").find((l) => l.kind === "moon")!;
    expect(moon.position[2]).toBeGreaterThan(-L.depth / 2);
    expect(moon.target![1]).toBe(0);
    expect(moon.target![2]).toBeGreaterThan(moon.position[2]);
  });
});

describe("moonDrift", () => {
  it("is exactly 1 when steady", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(moonDrift(t, true)).toBe(1);
  });

  it("only dims, slowly and smoothly, within the drift depth", () => {
    const values = Array.from({ length: 900 }, (_, i) => moonDrift(i / 30, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - MOON_DRIFT_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
    // No steps: neighbouring frames (1/30 s apart) differ by well under 1 %.
    for (let i = 1; i < values.length; i += 1) expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.01);
  });
});

describe("wolf crest (ghost feature)", () => {
  it("sits behind the veil, its hunched shoulders close to the robe and its head about twice the hood", () => {
    const outline = wolfCrestOutline();
    const ys = outline.map(([, y]) => y);
    // Behind the body at every height the crest covers.
    for (const [y, , , backZ] of GHOST_OUTLINE) {
      if (y >= Math.min(...ys) && y <= Math.max(...ys)) expect(WOLF_CREST.z).toBeLessThan(backZ);
    }
    expect(WOLF_CREST.rimZ).toBeLessThan(WOLF_CREST.z);
    // Shoulders: at most 0.2 m wider than the robe on each side.
    for (let y = WOLF_CREST.fadeFromY; y <= 2.0; y += 0.05) {
      expect(crestHalfWidthAt(y)).toBeLessThanOrEqual(ghostHalfWidthAt(y) + 0.2);
    }
    // Head: wider than the hood, rising above the crown but not absurdly far.
    expect(crestHalfWidthAt(GHOST_SHAPE.headCentre[1])).toBeGreaterThan(GHOST_SHAPE.headRadius);
    expect(crestHalfWidthAt(GHOST_SHAPE.headCentre[1])).toBeLessThan(GHOST_SHAPE.headRadius * 2.2);
    expect(Math.max(...ys)).toBeGreaterThan(GHOST_SHAPE.height);
    expect(Math.max(...ys)).toBeLessThan(GHOST_SHAPE.height + 0.6);
    // Mirror symmetric, a closed polygon of the half outline and its mirror.
    expect(outline.length).toBe(WOLF_CREST_HALF.length * 2 - 1);
    for (const [x] of outline) expect(Math.abs(x)).toBeLessThanOrEqual(0.55);
  });

  it("has pinprick eyes inside the wolf's head, above the wraith's own eyes and the crown", () => {
    expect(2 * WOLF_EYES.radius).toBeGreaterThanOrEqual(0.015);
    expect(2 * WOLF_EYES.radius).toBeLessThanOrEqual(0.025);
    expect(WOLF_EYES.y).toBeGreaterThan(GHOST_SHAPE.height);
    expect(WOLF_EYES.y).toBeGreaterThan(GHOST_SHAPE.eyeY);
    expect(WOLF_EYES.halfSpacing + WOLF_EYES.radius).toBeLessThan(crestHalfWidthAt(WOLF_EYES.y));
    expect(WOLF_EYES.z).toBeGreaterThan(WOLF_CREST.z); // in front of the shadow, so they show
    expect(WOLF_EYES.z).toBeLessThan(GHOST_SHAPE.headCentre[2] - GHOST_SHAPE.headRadius); // behind the head
  });

  it("keeps the rim and eyes steady when not pulsing", () => {
    for (const glow of [0.4, 0.8, 1.4]) {
      expect(crestRim(glow, false, 0)).toBe(crestRim(glow, false, 3.3));
      expect(wolfEyeIntensity(glow, false, 0)).toBe(wolfEyeIntensity(glow, false, 7.1));
    }
    // Stronger severities burn brighter.
    expect(wolfEyeIntensity(0.4, false, 0)).toBeLessThan(wolfEyeIntensity(0.8, false, 0));
    expect(wolfEyeIntensity(0.8, false, 0)).toBeLessThan(wolfEyeIntensity(1.4, false, 0));
  });

  it("pulses within range at the Killer rate when pulsing, never above the steady glow", () => {
    const glow = 1.4;
    const rims = Array.from({ length: 200 }, (_, i) => crestRim(glow, true, i / 40));
    const eyes = Array.from({ length: 200 }, (_, i) => wolfEyeIntensity(glow, true, i / 40));
    for (const v of rims) {
      expect(v).toBeGreaterThanOrEqual(0.08 + 0.22 * glow * 0.8 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.08 + 0.22 * glow + 1e-9);
    }
    for (const v of eyes) {
      expect(v).toBeGreaterThanOrEqual(0.9 + 1.6 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.9 + 1.6 * glow + 1e-9);
    }
    expect(Math.max(...eyes) - Math.min(...eyes)).toBeGreaterThan(0.1);
    // One period later the pulse repeats.
    expect(wolfEyeIntensity(glow, true, 0.3)).toBeCloseTo(wolfEyeIntensity(glow, true, 0.3 + 1 / KILLER_PULSE_HZ), 9);
  });
});

describe("triangle budget", () => {
  it("uses at most six real books and stays under ROOM_PROP_TRIANGLE_BUDGET", () => {
    const books = BOOK_RUNS.reduce((n, r) => n + r.names.length, 0);
    expect(books).toBeLessThanOrEqual(6);
    // The measured per-book count matches the set's total (20 books).
    expect(BOOK_SET.trianglesPerBook * 20).toBeLessThanOrEqual(MODEL_TRIANGLES.book_encyclopedia_set_01);
    expect(BOOK_SET.trianglesPerBook * 20).toBeGreaterThan(MODEL_TRIANGLES.book_encyclopedia_set_01 * 0.99);
    const estimate = werewolfTriangleEstimate();
    expect(estimate).toBeLessThanOrEqual(ROOM_PROP_TRIANGLE_BUDGET);
    expect(estimate).toBeGreaterThan(
      2 * MODEL_TRIANGLES.wooden_bookshelf_worn + books * BOOK_SET.trianglesPerBook + MODEL_TRIANGLES.ArmChair_01,
    );
    expect(werewolfFeatureTriangles()).toBeLessThan(4_000);
  });

  it("keeps only the named books of the set in a clone", () => {
    const root = new Group();
    for (let i = 1; i <= 20; i += 1) {
      const node = new Group();
      node.name = `book_encyclopedia_set_01_book${String(i).padStart(2, "0")}`;
      root.add(node);
    }
    keepBooks(root, new Set(BOOK_RUNS[0].names));
    expect(root.children.map((c) => c.name)).toEqual([...BOOK_RUNS[0].names]);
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
