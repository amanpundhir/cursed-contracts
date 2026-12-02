// Vampire costume: the candlelit dining hall (PC-horror Pass B; fine-print-manor
// Requirements 12.3, 12.4, 13.2, 22.1). Only the pure helpers are exercised;
// nothing is rendered, so the node environment is enough. The shared layout
// rules (ghost circle, parchment, plaques, glide, wall-text band, walkways,
// reachability) come from ./roomRules.

import { describe, expect, it } from "vitest";
import {
  CANDLE_FLICKER_MIN,
  CHAIR_SCALE,
  FANG,
  FANG_TRIANGLES,
  FEATURE_TRIANGLES,
  VAMPIRE_FRAME,
  VAMPIRE_MODEL_COPIES,
  VAMPIRE_SURFACES,
  advanceClock,
  candleFlicker,
  crimsonMistCount,
  fangEmissive,
  fangGeometry,
  fangGlint,
  pulseShare,
  vampireCostume,
  vampireFangPlacements,
  vampireLightColour,
  vampireLightSpots,
  vampireObstacles,
  vampirePlacements,
  vampirePropBoxes,
  vampireTriangleEstimate,
  yawedFootprint,
} from "@/game/rooms/VampireRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";
import { GHOST_SHAPE, ghostFrontZAt, ghostHalfWidthAt } from "@/game/ghost/shape";
import { severityGlow } from "@/game/logic/severityGlow";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import { CANDLESTICK_TRIANGLES } from "@/game/rooms/Candlestick";
import { checkRoomRules } from "./roomRules";

const L = ROOM_LAYOUT;
const P = vampirePlacements(L);
const boxes = vampirePropBoxes(L);
const boxNamed = (name: string) => {
  const b = boxes.find((x) => x.name === name);
  if (!b) throw new Error(`no prop box "${name}"`);
  return b;
};

describe("the dining hall layout", () => {
  it("passes the shared room rules", () => {
    checkRoomRules(L, boxes, vampireCostume.obstacles);
  });

  it("builds its static obstacles from the shared room size", () => {
    expect(VAMPIRE_FRAME).toEqual({ width: L.width, depth: L.depth, height: L.height });
    expect(vampireCostume.obstacles).toEqual(vampireObstacles(L));
  });

  it("keeps the table and its chairs left of the wraith, framing it", () => {
    const table = boxNamed("dining table");
    expect(table.maxX).toBeLessThan(L.ghostSpot[0] - 0.9);
    // Lengthwise along z, in the mid-ground between the spawn and the wraith.
    expect(table.maxZ - table.minZ).toBeGreaterThan(table.maxX - table.minX);
    expect(table.maxZ).toBeLessThan(1.3);
    expect(table.minZ).toBeGreaterThan(L.ghostSpot[2]);
    for (const b of boxes.filter((x) => x.name.startsWith("chair"))) expect(b.maxX, b.name).toBeLessThan(L.ghostSpot[0]);
  });

  it("turns every chair to face the table", () => {
    const [tx, , tz] = P.table.position;
    expect(P.chairs).toHaveLength(4);
    for (const c of P.chairs) {
      const yaw = typeof c.rotation === "number" ? c.rotation : NaN;
      const forward = [Math.sin(yaw), Math.cos(yaw)];
      const toTable = [tx - c.position[0], tz - c.position[2]];
      const len = Math.hypot(toTable[0], toTable[1]);
      // Side chairs are not level with the table centre, so allow a wide cone.
      expect((forward[0] * toTable[0] + forward[1] * toTable[1]) / len).toBeGreaterThan(0.5);
      expect(c.scale).toBe(CHAIR_SCALE);
    }
  });

  it("puts the goblets and two candlesticks on the cloth, inside the table top", () => {
    const table = boxNamed("dining table");
    const onTable = [boxNamed("goblets"), boxNamed("candlestick 1"), boxNamed("candlestick 2")];
    for (const b of onTable) {
      expect(b.minX, b.name).toBeGreaterThan(table.minX + 0.2);
      expect(b.maxX, b.name).toBeLessThan(table.maxX - 0.2);
      expect(b.minZ, b.name).toBeGreaterThan(table.minZ + 0.2);
      expect(b.maxZ, b.name).toBeLessThan(table.maxZ - 0.2);
      expect(b.minY, b.name).toBeGreaterThan(0.78);
      expect(b.minY, b.name).toBeLessThan(0.84);
    }
  });

  it("hangs the chandelier from the ceiling over the table, between the ceiling beams", () => {
    const ch = boxNamed("chandelier and rod");
    const table = boxNamed("dining table");
    expect(ch.maxY).toBe(L.height);
    expect(ch.minY).toBeGreaterThan(2.6);
    const cx = (ch.minX + ch.maxX) / 2;
    const cz = (ch.minZ + ch.maxZ) / 2;
    expect(cx).toBeGreaterThan(table.minX);
    expect(cx).toBeLessThan(table.maxX);
    expect(cz).toBeGreaterThan(table.minZ);
    expect(cz).toBeLessThan(table.maxZ);
    // RoomShell beams: every 2.4 m, 0.22 m wide, centred on the room depth (z -3.6, -1.2, 1.2, 3.6).
    for (const beamZ of [-3.6, -1.2, 1.2, 3.6]) {
      expect(ch.maxZ < beamZ - 0.11 || ch.minZ > beamZ + 0.11, `beam at z ${beamZ}`).toBe(true);
    }
  });

  it("stands the sideboard against the back wall, behind the wraith's circle", () => {
    const sb = boxNamed("sideboard");
    expect(sb.minZ).toBeGreaterThanOrEqual(-L.depth / 2);
    expect(sb.minZ).toBeLessThan(-L.depth / 2 + 0.05);
    expect(L.ghostSpot[2] - sb.maxZ).toBeGreaterThan(L.ghostClearRadius);
  });

  it("turns a yawed footprint the way three.js turns the model", () => {
    const quarter = yawedFootprint({ minX: -1, maxX: 2, minZ: -0.5, maxZ: 0.5 }, 0, 0, Math.PI / 2);
    // Yaw +90°: local +x goes to world -z, local +z to world +x.
    expect(quarter.minZ).toBeCloseTo(-2);
    expect(quarter.maxZ).toBeCloseTo(1);
    expect(quarter.minX).toBeCloseTo(-0.5);
    expect(quarter.maxX).toBeCloseTo(0.5);
  });
});

describe("vampireLightSpots", () => {
  it("uses at most three lights on High and fewer (one or two) on Low", () => {
    const high = vampireLightSpots("High");
    const low = vampireLightSpots("Low");
    expect(high.length).toBeLessThanOrEqual(3);
    expect(low.length).toBeLessThan(high.length);
    expect(low.length).toBeGreaterThanOrEqual(1);
    expect(low.length).toBeLessThanOrEqual(2);
  });

  it("keeps every light dim, inside the room and tinted only partly towards crimson", () => {
    for (const q of ["High", "Low"] as const) {
      for (const s of vampireLightSpots(q, L)) {
        expect(s.intensity, s.name).toBeGreaterThan(0);
        expect(s.intensity, s.name).toBeLessThanOrEqual(4);
        expect(Math.abs(s.position[0]), s.name).toBeLessThan(L.width / 2);
        expect(Math.abs(s.position[2]), s.name).toBeLessThan(L.depth / 2);
        expect(s.position[1], s.name).toBeGreaterThan(0);
        expect(s.position[1], s.name).toBeLessThan(L.height);
        expect(s.crimson, s.name).toBeGreaterThan(0);
        expect(s.crimson, s.name).toBeLessThan(1);
      }
    }
  });

  it("mixes warm candlelight with the Vampire colour", () => {
    const warm = vampireLightColour("#A4161A", 0);
    const tinted = vampireLightColour("#A4161A", 0.6);
    // More crimson: green drops faster than red.
    expect(tinted.g / tinted.r).toBeLessThan(warm.g / warm.r);
  });
});

describe("candleFlicker", () => {
  it("is exactly 1 when steady", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(candleFlicker(t, 1.3, true)).toBe(1);
  });

  it("only dims, within CANDLE_FLICKER_MIN … 1, and varies", () => {
    const values = Array.from({ length: 1200 }, (_, i) => candleFlicker(i / 60, 2.1, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(CANDLE_FLICKER_MIN - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(new Set(values).size).toBeGreaterThan(100);
  });

  it("freezes its clock while steady or under reduced motion", () => {
    expect(advanceClock(2.5, 0.016, true)).toBe(2.5);
    expect(advanceClock(2.5, 0.016, false)).toBeCloseTo(2.516);
    // A long frame (a frozen tab) never jumps the clock.
    expect(advanceClock(0, 5, false)).toBeLessThanOrEqual(0.1);
    expect(advanceClock(1, -1, false)).toBe(1);
  });
});

describe("the fangs and glint", () => {
  it("are steady when not pulsing", () => {
    for (const glow of [0.4, 0.8, 1.4]) {
      expect(fangGlint(glow, false, 0)).toBe(fangGlint(glow, false, 3.3));
      expect(fangEmissive(glow, false, 0)).toBe(fangEmissive(glow, false, 7.1));
      expect(pulseShare(false, 0.6)).toBe(1);
    }
  });

  it("pulse within 75–100 % of steady when pulsing (dims only)", () => {
    const glow = severityGlow("Killer");
    const steady = fangGlint(glow, false, 0);
    const values = Array.from({ length: 200 }, (_, i) => fangGlint(glow, true, i / 40));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(0.75 * steady - 1e-9);
      expect(v).toBeLessThanOrEqual(steady + 1e-9);
    }
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.2 * steady);
  });

  it("burn stronger with severity", () => {
    const [h, c, k] = (["Haunting", "Curse", "Killer"] as const).map((s) => fangGlint(severityGlow(s), false, 0));
    expect(h).toBeLessThan(c);
    expect(c).toBeLessThan(k);
    // A faint accent: even a Killer stays under 2 (no neon).
    expect(k).toBeLessThan(2);
  });

  it("sit on the face, just below the eyes and in front of the veil", () => {
    const fangs = vampireFangPlacements();
    expect(fangs).toHaveLength(2);
    for (const f of fangs) {
      const [x, y, z] = f.position;
      const tipY = y - FANG.length;
      expect(Math.abs(x) + FANG.baseRadius).toBeLessThan(ghostHalfWidthAt(y));
      expect(y).toBeLessThan(GHOST_SHAPE.eyeY - GHOST_SHAPE.eyeRadius - 0.05);
      expect(tipY).toBeGreaterThan(GHOST_SHAPE.mouth[1] - 0.08);
      expect(z).toBeGreaterThan(ghostFrontZAt(y));
      expect(z).toBeLessThan(ghostFrontZAt(y) + 0.09);
    }
    // Mirror images, leaning inwards.
    expect(fangs[0].position[0]).toBeCloseTo(-fangs[1].position[0]);
    expect(Math.sign(fangs[0].lean)).toBe(-Math.sign(fangs[0].position[0]));
  });

  it("are slender curved fangs of 5–7 cm", () => {
    expect(FANG.length).toBeGreaterThanOrEqual(0.05);
    expect(FANG.length).toBeLessThanOrEqual(0.07);
    const g = fangGeometry();
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.max.y).toBeCloseTo(0, 5);
    expect(box.min.y).toBeCloseTo(-FANG.length, 5);
    // The tip curves back: its z is behind the root's centre.
    const pos = g.getAttribute("position");
    let tipZ = 0;
    let lowest = Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < lowest) {
        lowest = pos.getY(i);
        tipZ = pos.getZ(i);
      }
    }
    expect(tipZ).toBeCloseTo(-FANG.curve, 5);
    expect(g.index!.count / 3).toBe(FANG_TRIANGLES);
    g.dispose();
  });
});

describe("the crimson mist", () => {
  it("has fewer puffs on Low", () => {
    expect(crimsonMistCount("Low")).toBeGreaterThan(0);
    expect(crimsonMistCount("Low")).toBeLessThan(crimsonMistCount("High"));
    expect(crimsonMistCount("High")).toBeLessThanOrEqual(64);
  });
});

describe("vampireTriangleEstimate", () => {
  it("adds the models, candlesticks, boxes and the feature, and stays in the room budget", () => {
    const models = VAMPIRE_MODEL_COPIES.reduce((sum, [id, n]) => sum + MODEL_TRIANGLES[id] * n, 0);
    const estimate = vampireTriangleEstimate();
    expect(estimate).toBeGreaterThan(models + P.candlesticks.length * CANDLESTICK_TRIANGLES + FEATURE_TRIANGLES);
    expect(estimate).toBeLessThanOrEqual(ROOM_PROP_TRIANGLE_BUDGET);
    expect(FEATURE_TRIANGLES).toBeLessThanOrEqual(4_000);
  });

  it("never draws the dense candlestick or book models", () => {
    const ids = VAMPIRE_MODEL_COPIES.map(([id]) => id);
    expect(ids).not.toContain("wooden_candlestick");
    expect(ids).not.toContain("book_encyclopedia_set_01");
    expect(VAMPIRE_MODEL_COPIES.find(([id]) => id === "ArmChair_01")?.[1]).toBe(P.chairs.length);
  });
});

describe("vampireCostume", () => {
  it("is the Vampire's costume with its drone", () => {
    expect(vampireCostume.monsterType).toBe("Vampire");
    expect(vampireCostume.ambientDrone).toBe("vampire");
  });

  it("dresses the room as a dining hall", () => {
    expect(vampireCostume.surfaces).toBe(VAMPIRE_SURFACES);
    expect(VAMPIRE_SURFACES.floor.texture).toBe("old_wood_floor");
    expect(VAMPIRE_SURFACES.wall.texture).toBe("decrepit_wallpaper");
    expect(VAMPIRE_SURFACES.wainscot?.texture).toBe("dark_wooden_planks");
    expect(VAMPIRE_SURFACES.trim.texture).toBe("dark_wooden_planks");
    expect(VAMPIRE_SURFACES.ceiling.texture).toBe("damaged_plaster");
    expect(VAMPIRE_SURFACES.beams?.texture).toBe("dark_wooden_planks");
  });
});
