// Zombie cellar costume (PC-horror Pass B; fine-print-manor Requirements
// 12.3, 12.5, 13.2): layout against the shared room rules, the creaking door,
// the swinging caged lamp, lights and flicker, the reaching arms and their
// glow, and the triangle budget. Only the pure helpers are exercised; no
// component is rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import {
  ARM_SHOULDER,
  BARREL,
  CAGED_LAMP,
  CELLAR_DOOR,
  DOOR_AJAR_ANGLE,
  DOOR_CYCLE_SEC,
  DOOR_GENTLE_OPEN_ANGLE,
  DOOR_OPEN_ANGLE,
  LAMP_FLICKER_MIN,
  LAMP_SWING,
  LIMB_EMISSIVE_BASE,
  LIMB_EMISSIVE_PER_GLOW,
  ZOMBIE_SPORE_COUNT,
  armJoints,
  armPose,
  cellarDoorAngle,
  doorFreeEdge,
  doorwayGlow,
  lampFlicker,
  lampSwing,
  limbEmissive,
  sporeBrightness,
  zombieCostume,
  zombieFeatureTriangles,
  zombieLightSpots,
  zombieObstacles,
  zombiePlacements,
  zombiePropBoxes,
  zombieTriangleEstimate,
} from "@/game/rooms/ZombieRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { ENCOUNTER_KEEP_CLEAR } from "@/game/ghost/encounterLayout";
import { GHOST_SHAPE, ghostHalfWidthAt } from "@/game/ghost/shape";
import { PARCHMENT_SIZE, ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";
import type { Vec3, WalkObstacle } from "@/game/rooms/costume";
import { checkRoomRules } from "./roomRules";

const L = ROOM_LAYOUT;
const boxes = zombiePropBoxes(L);
const SEVERITY_GLOWS = [0.4, 0.8, 1.4];

function insideBox(p: Vec3, b: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }): boolean {
  return p[0] > b.minX && p[0] < b.maxX && p[1] > b.minY && p[1] < b.maxY && p[2] > b.minZ && p[2] < b.maxZ;
}

function withinObstacle(b: { minX: number; maxX: number; minZ: number; maxZ: number }, o: WalkObstacle, slack = 0.02): boolean {
  return b.minX >= o.minX - slack && b.maxX <= o.maxX + slack && b.minZ >= o.minZ - slack && b.maxZ <= o.maxZ + slack;
}

const parchmentKeepOut = {
  minX: L.parchmentSpot[0] - PARCHMENT_SIZE.width / 2 - 0.1,
  maxX: L.parchmentSpot[0] + PARCHMENT_SIZE.width / 2 + 0.1,
  minY: L.parchmentSpot[1] - PARCHMENT_SIZE.height / 2 - 0.1,
  maxY: L.parchmentSpot[1] + PARCHMENT_SIZE.height / 2 + 0.1,
  minZ: L.parchmentSpot[2] - 0.35,
  maxZ: L.parchmentSpot[2] + 0.35,
};

describe("Zombie cellar layout", () => {
  it("passes the shared room rules (inside the room, keep-outs clear, walkways, reachable clauses)", () => {
    checkRoomRules(L, boxes, zombieCostume.obstacles);
  });

  it("builds its obstacles from the same floor size as ROOM_LAYOUT", () => {
    expect(zombieCostume.obstacles).toEqual(zombieObstacles(L));
  });

  it("puts every barrel, crate and the door's swing inside an obstacle, so the player never walks through them", () => {
    const solid = boxes.filter((b) => /barrel|crate|door swing/.test(b.name));
    expect(solid.length).toBe(7 + 4 + 1);
    for (const b of solid) {
      expect(zombieCostume.obstacles.some((o) => withinObstacle(b, o)), b.name).toBe(true);
    }
  });

  it("keeps barrels and crates from overlapping each other", () => {
    const solid = boxes.filter((b) => /barrel|crate/.test(b.name));
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i];
        const b = solid[j];
        const overlap =
          a.minX < b.maxX - 0.01 && a.maxX > b.minX + 0.01 && a.minY < b.maxY - 0.01 && a.maxY > b.minY + 0.01 && a.minZ < b.maxZ - 0.01 && a.maxZ > b.minZ + 0.01;
        // A crate stacked on another shares only its footprint.
        expect(overlap, `${a.name} and ${b.name}`).toBe(false);
      }
    }
  });

  it("keeps the barrels under the wall-text band (they stand against the side walls)", () => {
    expect(BARREL.height).toBeLessThan(L.wallTextMinY);
    const p = zombiePlacements(L);
    expect(p.cornerBarrels.length + p.sideBarrels.length).toBe(7);
  });

  it("dresses the room as a cellar: brick to the ceiling, flagstones, plaster and beams", () => {
    const s = zombieCostume.surfaces;
    expect(s.wall.texture).toBe("dark_brick_wall");
    expect(s.wainscot).toBeNull();
    expect(s.floor.texture).toBe("old_stone_wall");
    expect(s.ceiling.texture).toBe("damaged_plaster");
    expect(s.beams?.texture).toBe("dark_wooden_planks");
    expect(zombieCostume.monsterType).toBe("Zombie");
    expect(zombieCostume.ambientDrone).toBe("zombie");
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
    expect(cellarDoorAngle(3.3, false, false)).toBeCloseTo(cellarDoorAngle(3.3 + DOOR_CYCLE_SEC, false, false), 9);
  });

  it("opens less far under reduced scares and stays still under reduced motion", () => {
    expect(Math.max(...samples(false, true))).toBeCloseTo(DOOR_GENTLE_OPEN_ANGLE, 6);
    expect(DOOR_GENTLE_OPEN_ANGLE).toBeLessThan(DOOR_OPEN_ANGLE);
    expect(new Set(samples(true, false))).toEqual(new Set([DOOR_AJAR_ANGLE]));
    expect(new Set(samples(true, true))).toEqual(new Set([DOOR_AJAR_ANGLE]));
  });

  it("never swings into the ghost circle, the choice plaques, the side-wall strip or out of its obstacle", () => {
    const [gx, , gz] = L.ghostSpot;
    const doorObstacle = zombieCostume.obstacles.find((o) => o.minX <= CELLAR_DOOR.hingeX && o.maxX >= CELLAR_DOOR.hingeX + CELLAR_DOOR.width);
    expect(doorObstacle).toBeDefined();
    for (let k = 0; k <= 40; k += 1) {
      const angle = (DOOR_OPEN_ANGLE * k) / 40;
      for (let f = 0; f <= 1; f += 0.25) {
        const edge = doorFreeEdge(angle);
        const x = CELLAR_DOOR.hingeX + f * (edge.x - CELLAR_DOOR.hingeX);
        // The leaf's room-side face, a thickness in front of its centre line.
        const z = CELLAR_DOOR.z + f * (edge.z - CELLAR_DOOR.z) + CELLAR_DOOR.thickness / 2;
        expect(Math.hypot(x - gx, z - gz)).toBeGreaterThan(L.ghostClearRadius);
        expect(Math.abs(x)).toBeLessThan(L.width / 2 - L.wallTextDepth);
        expect(z).toBeLessThan(ENCOUNTER_KEEP_CLEAR.minZ);
        expect(x >= doorObstacle!.minX && x <= doorObstacle!.maxX && z <= doorObstacle!.maxZ, `door at ${angle.toFixed(2)} rad`).toBe(true);
      }
    }
  });

  it("lets the green seep grow as the door opens, never above full strength", () => {
    expect(doorwayGlow(0)).toBeCloseTo(0.4, 9);
    expect(doorwayGlow(DOOR_OPEN_ANGLE)).toBeCloseTo(1, 9);
    for (const a of [0, 0.1, 0.3, 0.5, 0.8, 1.2]) {
      expect(doorwayGlow(a)).toBeGreaterThanOrEqual(0.4);
      expect(doorwayGlow(a)).toBeLessThanOrEqual(1);
    }
  });
});

describe("the caged lamp", () => {
  const times = Array.from({ length: 1200 }, (_, i) => i / 30);

  it("is perfectly still under reduced motion and swings gently otherwise", () => {
    for (const t of times) expect(lampSwing(t, true)).toEqual({ x: 0, z: 0 });
    const moving = times.map((t) => lampSwing(t, false));
    for (const s of moving) {
      expect(Math.abs(s.x)).toBeLessThanOrEqual(LAMP_SWING.amplitudeX + 1e-12);
      expect(Math.abs(s.z)).toBeLessThanOrEqual(LAMP_SWING.amplitudeZ + 1e-12);
    }
    expect(new Set(moving.map((s) => s.x)).size).toBeGreaterThan(1);
    // Slow: under 0.1 rad/s at any moment (no jolts).
    for (let i = 1; i < moving.length; i++) expect(Math.abs(moving[i].x - moving[i - 1].x) * 30).toBeLessThan(0.1);
  });

  it("swings inside its prop box, clear of the ghost circle and above the plaques", () => {
    const lampBox = boxes.find((b) => b.name === "caged lamp")!;
    const [px, py, pz] = CAGED_LAMP.pivot;
    const [gx] = L.ghostSpot;
    for (const t of times) {
      const s = lampSwing(t, false);
      for (const cx of [-CAGED_LAMP.halfWidth, CAGED_LAMP.halfWidth]) {
        for (const cz of [-CAGED_LAMP.halfDepth, CAGED_LAMP.halfDepth]) {
          // The lamp's lowest corners, turned about the pivot (small-angle offsets).
          const x = px + cx + CAGED_LAMP.drop * Math.sin(s.z);
          const z = pz + cz - CAGED_LAMP.drop * Math.sin(s.x);
          const y = py - CAGED_LAMP.drop * Math.cos(s.x) * Math.cos(s.z);
          expect(x).toBeGreaterThanOrEqual(lampBox.minX);
          expect(x).toBeLessThanOrEqual(lampBox.maxX);
          expect(z).toBeGreaterThanOrEqual(lampBox.minZ);
          expect(z).toBeLessThanOrEqual(lampBox.maxZ);
          expect(y).toBeGreaterThanOrEqual(lampBox.minY - 1e-9);
          expect(Math.abs(x - gx)).toBeGreaterThan(L.ghostClearRadius);
          expect(y).toBeGreaterThan(ENCOUNTER_KEEP_CLEAR.maxY);
        }
      }
    }
  });

  it("flickers by dimming only, and is exactly steady when asked", () => {
    for (const t of [0, 0.37, 5, 123.4]) expect(lampFlicker(t, true)).toBe(1);
    const values = Array.from({ length: 3000 }, (_, i) => lampFlicker(i / 60, false));
    for (const v of values) {
      expect(v).toBeGreaterThanOrEqual(LAMP_FLICKER_MIN);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(Math.min(...values)).toBeLessThan(0.9);
    // Smooth: no step bigger than 0.06 between frames (no flashes).
    for (let i = 1; i < values.length; i++) expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.06);
  });
});

describe("zombieLightSpots", () => {
  it("uses fewer lights on Low than on High, at least one and at most three", () => {
    const high = zombieLightSpots("High");
    const low = zombieLightSpots("Low");
    expect(low.length).toBeLessThan(high.length);
    expect(low.length).toBeGreaterThanOrEqual(1);
    expect(high.length).toBeLessThanOrEqual(3);
    expect(low.map((s) => s.kind)).toEqual(["lamp"]);
  });

  it("hangs the lamp light under the lamp's pivot and keeps every light inside the room and dim", () => {
    for (const q of ["High", "Low"] as const) {
      for (const s of zombieLightSpots(q)) {
        expect(Math.abs(s.position[0])).toBeLessThan(L.width / 2);
        expect(Math.abs(s.position[2])).toBeLessThan(L.depth / 2);
        expect(s.position[1]).toBeGreaterThan(0);
        expect(s.position[1]).toBeLessThan(L.height);
        expect(s.intensity).toBeLessThanOrEqual(8);
        if (s.kind === "lamp") {
          expect(s.position[0]).toBe(CAGED_LAMP.pivot[0]);
          expect(s.position[1]).toBeLessThan(CAGED_LAMP.pivot[1]);
          expect(s.position[1]).toBeGreaterThan(CAGED_LAMP.pivot[1] - CAGED_LAMP.drop);
        }
      }
    }
  });
});

describe("the reaching arms", () => {
  const times = Array.from({ length: 300 }, (_, i) => i / 15);

  it("is fixed under reduced motion and sways otherwise, the two arms mirrored", () => {
    expect(armPose(1, 0, true)).toEqual(armPose(1, 7.3, true));
    expect(armPose(-1, 0.4, false)).not.toEqual(armPose(-1, 1.9, false));
    expect(armPose(-1, 0, true).shoulderZ).toBeCloseTo(-armPose(1, 0, true).shoulderZ, 12);
  });

  it("starts inside the robe at the shoulders and reaches forward close to the body", () => {
    expect(ARM_SHOULDER[0]).toBeLessThan(ghostHalfWidthAt(ARM_SHOULDER[1]));
    expect(Math.abs(ARM_SHOULDER[1] - GHOST_SHAPE.shoulderY)).toBeLessThan(0.1);
    for (const side of [-1, 1] as const) {
      for (const rm of [true, false]) {
        for (const t of times) {
          const j = armJoints(side, armPose(side, t, rm));
          for (const p of [j.elbow, j.wrist, j.tip]) {
            expect(Math.sign(p[0])).toBe(side);
            expect(Math.abs(p[0])).toBeLessThanOrEqual(ghostHalfWidthAt(p[1]) + 0.25);
            expect(p[1]).toBeGreaterThan(1.0);
            expect(p[1]).toBeLessThan(GHOST_SHAPE.shoulderY + 0.1);
            expect(p[2]).toBeGreaterThan(0);
            expect(p[2]).toBeLessThan(1.3);
          }
          // Reaching: the hands are well in front of the elbows, which are in front of the shoulders.
          expect(j.tip[2]).toBeGreaterThan(j.wrist[2]);
          expect(j.wrist[2]).toBeGreaterThan(j.elbow[2]);
          expect(j.elbow[2]).toBeGreaterThan(j.shoulder[2]);
          expect(j.tip[2]).toBeGreaterThan(0.8);
        }
      }
    }
  });

  it("never reaches into the choice plaques or the boss parchment", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const side of [-1, 1] as const) {
      for (const t of times) {
        const j = armJoints(side, armPose(side, t, false));
        for (const p of [j.elbow, j.wrist, j.tip]) {
          const room: Vec3 = [gx + p[0], p[1] + GHOST_SHAPE.hoverHeight, gz + p[2]];
          expect(insideBox(room, ENCOUNTER_KEEP_CLEAR)).toBe(false);
          expect(insideBox(room, parchmentKeepOut)).toBe(false);
        }
      }
    }
  });

  it("glows steadily when not pulsing and swells within range when pulsing", () => {
    for (const glow of SEVERITY_GLOWS) {
      const steady = LIMB_EMISSIVE_BASE + LIMB_EMISSIVE_PER_GLOW * glow;
      expect(limbEmissive(glow, false, 0)).toBeCloseTo(steady, 12);
      expect(limbEmissive(glow, false, 3.3)).toBe(limbEmissive(glow, false, 0));
      for (let i = 0; i < 200; i += 1) {
        const v = limbEmissive(glow, true, i / 40);
        expect(v).toBeGreaterThanOrEqual(LIMB_EMISSIVE_BASE + LIMB_EMISSIVE_PER_GLOW * glow * 0.75 - 1e-9);
        expect(v).toBeLessThanOrEqual(steady + 1e-9);
      }
    }
    // Haunting < Curse < Killer.
    const byGlow = SEVERITY_GLOWS.map((g) => limbEmissive(g, false, 0));
    expect(byGlow[0]).toBeLessThan(byGlow[1]);
    expect(byGlow[1]).toBeLessThan(byGlow[2]);
    // Faint: far from the bloom threshold.
    expect(byGlow[2]).toBeLessThan(0.5);
  });

  it("keeps the spores faint, steady unless pulsing, and fewer on Low", () => {
    for (const glow of SEVERITY_GLOWS) {
      expect(sporeBrightness(glow, false, 0)).toBe(sporeBrightness(glow, false, 9.1));
      for (let i = 0; i < 100; i += 1) {
        const v = sporeBrightness(glow, true, i / 20);
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThanOrEqual(sporeBrightness(glow, false, 0) + 1e-9);
        expect(v).toBeLessThan(1.4);
      }
    }
    expect(ZOMBIE_SPORE_COUNT.Low).toBeLessThan(ZOMBIE_SPORE_COUNT.High);
    expect(ZOMBIE_SPORE_COUNT.Low).toBeGreaterThan(0);
  });
});

describe("triangle budget", () => {
  it("keeps props and the ghost feature within the room budget", () => {
    expect(zombieTriangleEstimate()).toBeLessThanOrEqual(ROOM_PROP_TRIANGLE_BUDGET);
    expect(zombieTriangleEstimate(L)).toBe(zombieTriangleEstimate());
    expect(zombieFeatureTriangles()).toBeLessThanOrEqual(4000);
    expect(zombieFeatureTriangles()).toBeGreaterThan(0);
  });
});
