// Zombie costume placement, door, light and arm maths (fine-print-manor
// Requirements 12.3, 12.5, 13.2). Only the pure helpers are exercised; no
// component is rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import {
  ARM_FORE_LENGTH,
  ARM_UPPER_LENGTH,
  BULB_FLICKER_DEPTH,
  CELLAR_DOOR,
  DOOR_AJAR_ANGLE,
  DOOR_CYCLE_SEC,
  DOOR_GENTLE_OPEN_ANGLE,
  DOOR_OPEN_ANGLE,
  ZOMBIE_PART_BOUNDS,
  ZOMBIE_SHELF,
  armPose,
  bulbFlicker,
  cellarDoorAngle,
  limbEmissive,
  zombieLightSpots,
  zombiePlacements,
  type ZombiePlacements,
} from "@/game/rooms/ZombieRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";

const L = ROOM_LAYOUT;
const placements = zombiePlacements(L);
const all = (Object.keys(placements) as (keyof ZombiePlacements)[]).flatMap((part) =>
  placements[part].map((p) => {
    const b = ZOMBIE_PART_BOUNDS[part];
    return { part, x: p.position[0], y: p.position[1], z: p.position[2], r: b.radius, lo: p.position[1] - b.below, hi: p.position[1] + b.above };
  }),
);
/** Anything whose bottom is under this height could touch the ghost or block the encounter. */
const ABOVE_EVERYTHING_Y = 3.0;
const sideWallStrip = L.width / 2 - L.wallTextDepth - 0.2;

describe("zombiePlacements", () => {
  it("keeps every prop inside the room", () => {
    for (const p of all) {
      expect(Math.abs(p.x), p.part).toBeLessThan(L.width / 2);
      expect(Math.abs(p.z), p.part).toBeLessThan(L.depth / 2);
      expect(p.lo, p.part).toBeGreaterThanOrEqual(0);
      expect(p.hi, p.part).toBeLessThanOrEqual(L.height);
    }
  });

  it("leaves the ghost circle, the parchment and the choice plaques clear", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const p of all.filter((q) => q.lo < ABOVE_EVERYTHING_Y)) {
      expect(Math.hypot(p.x - gx, p.z - gz) - p.r, p.part).toBeGreaterThan(L.ghostClearRadius + 0.3);
      // Parchment (x 0.85–2.35, z -2.0) and plaques (x up to ±1.75, z -1.7).
      const inEncounterZone = Math.abs(p.x) - p.r < 2.4 && p.z + p.r > -2.4 && p.z - p.r < -1.2;
      expect(inEncounterZone, p.part).toBe(false);
    }
  });

  it("keeps the camera's glide corridor clear", () => {
    for (const p of all) {
      const inCorridor =
        Math.abs(p.x) - p.r <= 0.6 && p.z + p.r >= 0.2 && p.z - p.r <= 4.7 && p.hi >= 1.5 && p.lo <= 2.0;
      expect(inCorridor, p.part).toBe(false);
    }
  });

  it("keeps everything near a side wall out of the wall-text band", () => {
    for (const p of all) {
      if (Math.abs(p.x) + p.r > sideWallStrip) {
        expect(p.hi < L.wallTextMinY || p.lo > L.wallTextMaxY, p.part).toBe(true);
      }
    }
  });

  it("puts the door, shelf and bulb on the back wall left of the ghost", () => {
    expect(CELLAR_DOOR.hingeX + CELLAR_DOOR.width).toBeLessThan(ZOMBIE_SHELF.x - ZOMBIE_SHELF.width / 2);
    expect(ZOMBIE_SHELF.x + ZOMBIE_SHELF.width / 2).toBeLessThan(0);
    expect(placements.bulb[0].position[0]).toBeLessThan(0);
  });
});

describe("cellarDoorAngle", () => {
  const samples = (rm: boolean, rs: boolean) =>
    Array.from({ length: 2 * DOOR_CYCLE_SEC * 60 }, (_, i) => cellarDoorAngle(i / 60, rm, rs));

  it("keeps creaking open and shut, never slamming", () => {
    const a = samples(false, false);
    expect(Math.max(...a)).toBeCloseTo(DOOR_OPEN_ANGLE, 6);
    expect(Math.min(...a)).toBeGreaterThan(0);
    // At 60 fps no frame moves the door more than 0.02 rad (about 1.2 rad/s at most).
    for (let i = 1; i < a.length; i += 1) expect(Math.abs(a[i] - a[i - 1])).toBeLessThan(0.02);
    // It repeats every cycle.
    expect(cellarDoorAngle(3.3, false, false)).toBeCloseTo(cellarDoorAngle(3.3 + DOOR_CYCLE_SEC, false, false), 9);
  });

  it("opens less far under reduced scares and stays still under reduced motion", () => {
    expect(Math.max(...samples(false, true))).toBeCloseTo(DOOR_GENTLE_OPEN_ANGLE, 6);
    expect(new Set(samples(true, false))).toEqual(new Set([DOOR_AJAR_ANGLE]));
    expect(new Set(samples(true, true))).toEqual(new Set([DOOR_AJAR_ANGLE]));
  });

  it("swings clear of the ghost, the encounter zone, the shelf and the side-wall strip", () => {
    const d = CELLAR_DOOR;
    const [gx, , gz] = L.ghostSpot;
    for (let k = 0; k <= 20; k += 1) {
      const angle = (DOOR_OPEN_ANGLE * k) / 20;
      for (let f = 0; f <= 1; f += 0.25) {
        // Free edge moves into the room (+z) as the door opens.
        const x = d.hingeX + f * d.width * Math.cos(angle);
        const z = d.z + f * d.width * Math.sin(angle);
        expect(Math.hypot(x - gx, z - gz)).toBeGreaterThan(L.ghostClearRadius + 0.3);
        expect(Math.abs(x)).toBeLessThan(sideWallStrip);
        expect(z).toBeLessThan(-2.4);
        const inShelf =
          Math.abs(x - ZOMBIE_SHELF.x) < ZOMBIE_SHELF.width / 2 && Math.abs(z - ZOMBIE_SHELF.z) < ZOMBIE_SHELF.depth / 2;
        expect(inShelf).toBe(false);
      }
    }
  });
});

describe("zombieLightSpots", () => {
  it("uses fewer lights on Low than on High, and at most three", () => {
    expect(zombieLightSpots("Low").length).toBeLessThan(zombieLightSpots("High").length);
    expect(zombieLightSpots("High").length).toBeLessThanOrEqual(3);
  });
});

describe("bulbFlicker", () => {
  it("is exactly 1 when steady and varies gently otherwise", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(bulbFlicker(t, 1.3, true)).toBe(1);
    const values = Array.from({ length: 600 }, (_, i) => bulbFlicker(i / 60, 0.4, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(1 - BULB_FLICKER_DEPTH - 1e-9);
      expect(v).toBeLessThanOrEqual(1 + BULB_FLICKER_DEPTH + 1e-9);
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

describe("armPose", () => {
  it("is fixed under reduced motion and sways otherwise", () => {
    expect(armPose(1, 0, true)).toEqual(armPose(1, 2.7, true));
    expect(armPose(-1, 0.4, false)).not.toEqual(armPose(-1, 1.9, false));
  });

  it("hangs the hands low, near the floor under the hovering ghost", () => {
    // The arm reaches at most its full length below the shoulder; with the
    // base pose's bends it still ends within 0.25 m of the hem (y 0).
    const pose = armPose(1, 0, true);
    const upperDrop = ARM_UPPER_LENGTH * Math.cos(pose.shoulderX) * Math.cos(pose.shoulderZ);
    const foreDrop =
      ARM_FORE_LENGTH * Math.cos(pose.shoulderX + pose.elbowX) * Math.cos(pose.shoulderZ + pose.elbowZ);
    const wristY = 1.22 - upperDrop - foreDrop;
    expect(wristY).toBeLessThan(0.1);
    expect(wristY).toBeGreaterThan(-0.35);
  });
});

describe("limbEmissive", () => {
  it("is steady when not pulsing and stays in range when pulsing", () => {
    const glow = 1.4;
    expect(limbEmissive(glow, false, 0)).toBe(limbEmissive(glow, false, 3.3));
    for (let i = 0; i < 100; i += 1) {
      const v = limbEmissive(glow, true, i / 20);
      expect(v).toBeGreaterThanOrEqual(0.2 + 0.35 * glow * 0.75 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.2 + 0.35 * glow + 1e-9);
    }
  });
});
