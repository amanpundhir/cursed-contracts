// The Phantom portrait gallery (PC-horror Pass B): layout, watching eyes,
// lighting, the moonbeam, the ghost's halo of eyes and the triangle budget.
// Only the pure helpers are exercised; nothing is rendered, so the node
// environment is enough.

import { describe, expect, it } from "vitest";
import {
  GLINT_BLINK_PERIOD_SEC,
  GLINT_HALF_OPEN,
  GLINT_HALF_SPACING,
  GLINT_PULSE_DEPTH,
  GLINT_RADIUS,
  HALO_AXIS,
  HALO_MIST_COUNT,
  HALO_PAIR_COUNT,
  MOON_DRIFT_MIN,
  PHANTOM_ARMCHAIR,
  PHANTOM_CLOCK,
  PORTRAIT_EYE_MAX_ANGLE,
  canvasSize,
  easeGaze,
  eyeLookDirection,
  frameHalfSize,
  glintBrightness,
  glintOpenness,
  haloGlints,
  moonDrift,
  moonShaft,
  phantomCostume,
  phantomLightSpots,
  phantomPortraits,
  phantomPropBoxes,
  phantomTriangleEstimate,
  portraitEyes,
  portraitGaze,
  portraitSitter,
  pupilCentre,
  type PortraitEye,
} from "@/game/rooms/PhantomRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { roomWallPlaces } from "@/game/rooms/wallPlaces";
import { ROOM_GLIDE_CORRIDOR, ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";
import { ENCOUNTER_KEEP_CLEAR } from "@/game/ghost/encounterLayout";
import { GHOST_SHAPE, ghostHalfWidthAt } from "@/game/ghost/shape";
import { ROOM_VIEWPOINT } from "@/game/camera/viewpoints";
import { checkRoomRules } from "./roomRules";

const L = ROOM_LAYOUT;
const portraits = phantomPortraits(L);
const eyes = portraitEyes(L);
const boxes = phantomPropBoxes(L);

describe("the gallery layout", () => {
  it("passes the shared room rules", () => {
    checkRoomRules(L, boxes, phantomCostume.obstacles);
  });

  it("is dressed as an old gallery: wallpaper over oak wainscot, plaster ceiling, wooden floor", () => {
    const s = phantomCostume.surfaces;
    expect(s.floor.texture).toBe("old_wood_floor");
    expect(s.wall.texture).toBe("decrepit_wallpaper");
    expect(s.wainscot?.texture).toBe("dark_wooden_planks");
    expect(s.ceiling.texture).toBe("damaged_plaster");
    expect(phantomCostume.monsterType).toBe("Phantom");
    expect(phantomCostume.ambientDrone).toBe("phantom");
  });

  it("hangs portraits on the back wall and on both side walls", () => {
    const by = (w: string) => portraits.filter((p) => p.wall === w).length;
    expect(by("back")).toBeGreaterThanOrEqual(5);
    expect(by("left")).toBeGreaterThanOrEqual(2);
    expect(by("right")).toBeGreaterThanOrEqual(2);
    for (const p of portraits.filter((q) => q.wall === "back")) {
      expect(p.scale).toBeGreaterThanOrEqual(1.3);
      expect(p.scale).toBeLessThanOrEqual(2.5);
    }
  });

  it("hangs side-wall portraits wholly above the wall-text band and never over a wall clause", () => {
    const places = roomWallPlaces(L);
    for (const p of portraits) {
      if (p.wall === "back") continue;
      const { halfWidth, halfHeight } = frameHalfSize(p);
      const bottom = p.position[1] - halfHeight;
      const top = p.position[1] + halfHeight;
      expect(bottom).toBeGreaterThan(L.wallTextMaxY);
      expect(top).toBeLessThan(L.height);
      for (const place of places.filter((pl) => pl.side === p.wall)) {
        const zOverlap = Math.abs(place.position[2] - p.position[2]) < place.width / 2 + halfWidth;
        const yOverlap = bottom < place.position[1] + place.height / 2 && top > place.position[1] - place.height / 2;
        expect(zOverlap && yOverlap, `portrait ${p.index} covers a wall clause`).toBe(false);
      }
    }
  });

  it("never lets two frames overlap", () => {
    const frames = boxes.filter((b) => b.name.startsWith("portrait"));
    expect(frames).toHaveLength(portraits.length);
    for (let i = 0; i < frames.length; i++) {
      for (let j = i + 1; j < frames.length; j++) {
        const a = frames[i];
        const b = frames[j];
        const overlap = a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;
        expect(overlap, `${a.name} overlaps ${b.name}`).toBe(false);
      }
    }
  });

  it("makes the armchair, the clock and the bench walk obstacles", () => {
    expect(phantomCostume.obstacles).toHaveLength(3);
    for (const name of ["armchair", "grandfather clock", "gallery bench"]) {
      const b = boxes.find((x) => x.name === name);
      expect(b, name).toBeDefined();
      const covered = phantomCostume.obstacles.some(
        (o) => o.minX <= b!.minX + 1e-9 && o.maxX >= b!.maxX - 1e-9 && o.minZ <= b!.minZ + 1e-9 && o.maxZ >= b!.maxZ - 1e-9,
      );
      expect(covered, `${name} is inside an obstacle`).toBe(true);
    }
    // The chair faces the back wall (its front, +z, turned towards -z); the clock stands against the back wall.
    expect(Math.cos(PHANTOM_ARMCHAIR.yaw)).toBeLessThan(0);
    const clock = boxes.find((x) => x.name === "grandfather clock")!;
    expect(clock.minZ - -L.depth / 2).toBeLessThan(0.08);
    expect(PHANTOM_CLOCK.yaw).toBe(0);
  });

  it("keeps the triangle estimate within the room budget", () => {
    const tris = phantomTriangleEstimate(L);
    expect(tris).toBeGreaterThan(20_000);
    expect(tris).toBeLessThanOrEqual(ROOM_PROP_TRIANGLE_BUDGET);
  });
});

describe("the painted sitters", () => {
  it("are deterministic and not all alike", () => {
    expect(portraitSitter(portraits[3])).toEqual(portraitSitter(portraits[3]));
    const looks = new Set(portraits.map((p) => {
      const s = portraitSitter(p);
      return `${s.hair}-${s.collar}-${s.coat}-${s.skin}`;
    }));
    expect(looks.size).toBeGreaterThanOrEqual(6);
  });

  it("paints the head and both eye almonds inside the canvas", () => {
    for (const p of portraits) {
      const { width, height } = canvasSize(p);
      const f = portraitSitter(p).face;
      expect(Math.abs(f.head[0]) + f.headRx).toBeLessThan(width / 2);
      expect(f.head[1] + f.headRy).toBeLessThan(height / 2);
      for (const [x, y] of f.eyes) {
        expect(Math.abs(x) + f.eyeW).toBeLessThan(width / 2);
        expect(Math.abs(y) + f.eyeH).toBeLessThan(height / 2);
        // Inside the head, too.
        expect(((x - f.head[0]) / f.headRx) ** 2 + ((y - f.head[1]) / f.headRy) ** 2).toBeLessThan(0.5);
      }
      expect(f.pupilRadius).toBeLessThan(f.eyeH);
    }
  });
});

/** True when the pupil disc, at its centre for `gaze`, lies inside the eye almond (sampled round its rim). */
function pupilInsideAlmond(eye: PortraitEye, gaze: readonly [number, number]): boolean {
  const ox = gaze[0] * eye.travelX;
  const oy = gaze[1] * eye.travelY;
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const x = ox + eye.pupilRadius * Math.cos(a);
    const y = oy + eye.pupilRadius * Math.sin(a);
    if ((x / eye.eyeW) ** 2 + (y / eye.eyeH) ** 2 > 1 + 1e-9) return false;
  }
  return true;
}

describe("the watching eyes", () => {
  it("has two eyes per portrait", () => {
    expect(eyes).toHaveLength(portraits.length * 2);
  });

  it("looks straight ahead with no target (reduced motion)", () => {
    for (const eye of eyes) {
      expect(eyeLookDirection(eye.centre, eye.yaw, null, PORTRAIT_EYE_MAX_ANGLE)).toEqual([0, 0, 1]);
      expect(portraitGaze(eye, null)).toEqual([0, 0]);
      expect(pupilCentre(eye, [0, 0])).toEqual(eye.centre);
    }
  });

  it("keeps every pupil inside its eye, wherever the camera is", () => {
    const targets: [number, number, number][] = [
      [...ROOM_VIEWPOINT.position],
      [0, 1.7, 4.6],
      [-3.6, 0.2, -4.6],
      [3.6, 3.9, 4.6],
      [3.6, 1.7, -4.6],
      [-3.6, 1.7, 4.6],
      [0, 0.1, -4.9],
    ];
    for (const eye of eyes) {
      for (const target of targets) {
        const gaze = portraitGaze(eye, target);
        expect(Math.hypot(...gaze)).toBeLessThanOrEqual(1 + 1e-9);
        expect(pupilInsideAlmond(eye, gaze)).toBe(true);
      }
      // The furthest any gaze reaches, in every direction.
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        expect(pupilInsideAlmond(eye, [Math.cos(a), Math.sin(a)])).toBe(true);
      }
    }
  });

  it("turns towards the camera", () => {
    const back = eyes.find((_, i) => portraits[Math.floor(i / 2)].wall === "back")!;
    const right = portraitGaze(back, [back.centre[0] + 1, back.centre[1], back.centre[2] + 3]);
    expect(right[0]).toBeGreaterThan(0);
    const below = portraitGaze(back, [back.centre[0], back.centre[1] - 1.5, back.centre[2] + 3]);
    expect(below[1]).toBeLessThan(0);
    // A side-wall portrait high up looks down at the player at eye height.
    const side = eyes.find((_, i) => portraits[Math.floor(i / 2)].wall === "left")!;
    expect(portraitGaze(side, [...ROOM_VIEWPOINT.position])[1]).toBeLessThan(0);
  });

  it("eases slowly and never overshoots", () => {
    expect(easeGaze(0.2, 0.8, 0)).toBe(0.2);
    let g = 0;
    const steps: number[] = [];
    for (let i = 0; i < 120; i++) {
      g = easeGaze(g, 1, 1 / 60);
      steps.push(g);
    }
    expect(steps[0]).toBeLessThan(0.05);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]);
    expect(Math.max(...steps)).toBeLessThan(1);
    expect(steps[steps.length - 1]).toBeGreaterThan(0.8);
  });
});

describe("the moonlight", () => {
  it("uses fewer lights on Low than on High, at most three, and keeps the moon on both", () => {
    const high = phantomLightSpots("High", L);
    const low = phantomLightSpots("Low", L);
    expect(low.length).toBeLessThan(high.length);
    expect(high.length).toBeLessThanOrEqual(3);
    expect(low.length).toBeGreaterThanOrEqual(1);
    for (const spots of [high, low]) {
      const moon = spots.find((s) => s.kind === "moon");
      expect(moon?.target).toBeDefined();
      // From up high, through the skylight.
      expect(moon!.position[1]).toBeGreaterThan(L.height - 0.3);
      for (const s of spots) {
        expect(Math.abs(s.position[0])).toBeLessThan(L.width / 2);
        expect(Math.abs(s.position[2])).toBeLessThan(L.depth / 2);
        expect(s.position[1]).toBeLessThan(L.height);
      }
    }
  });

  it("drifts slowly and only ever dims, and is steady when still", () => {
    for (const t of [0, 3.3, 11, 40]) expect(moonDrift(t, true)).toBe(1);
    const samples = Array.from({ length: 1200 }, (_, i) => moonDrift(i / 10, false));
    for (const v of samples) {
      expect(v).toBeGreaterThanOrEqual(MOON_DRIFT_MIN - 1e-9);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.05);
    // Slow: never more than 2 % change in a tenth of a second.
    for (let i = 1; i < samples.length; i++) expect(Math.abs(samples[i] - samples[i - 1])).toBeLessThan(0.02);
  });

  it("lets the moonbeam's shaft miss the wraith, the plaques and the camera's glide", () => {
    const s = moonShaft(L);
    const [gx, , gz] = L.ghostSpot;
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const c = s.top.map((v, k) => v + (s.bottom[k] - v) * t);
      const r = s.topRadius + (s.bottomRadius - s.topRadius) * t;
      expect(Math.hypot(c[0] - gx, c[2] - gz) - r).toBeGreaterThanOrEqual(L.ghostClearRadius);
      for (const box of [ENCOUNTER_KEEP_CLEAR, ROOM_GLIDE_CORRIDOR]) {
        const inY = c[1] >= box.minY && c[1] <= box.maxY;
        const dx = Math.max(box.minX - c[0], 0, c[0] - box.maxX);
        const dz = Math.max(box.minZ - c[2], 0, c[2] - box.maxZ);
        if (inY) expect(Math.hypot(dx, dz)).toBeGreaterThan(r);
      }
    }
  });
});

describe("the ghost's halo of eyes", () => {
  const times = Array.from({ length: 400 }, (_, i) => i * 0.37);

  it("has five to nine pinpoint pairs", () => {
    expect(HALO_PAIR_COUNT).toBeGreaterThanOrEqual(5);
    expect(HALO_PAIR_COUNT).toBeLessThanOrEqual(9);
    expect(haloGlints(0, false)).toHaveLength(HALO_PAIR_COUNT * 2);
    expect(2 * GLINT_RADIUS).toBeGreaterThanOrEqual(0.015);
    expect(2 * GLINT_RADIUS).toBeLessThanOrEqual(0.025);
  });

  it("floats round the head and shoulders, outside the body", () => {
    for (const t of times) {
      for (const g of haloGlints(t, false)) {
        const [x, y, z] = g.position;
        const r = Math.hypot(x - HALO_AXIS[0], z - HALO_AXIS[1]);
        expect(r).toBeGreaterThanOrEqual(0.35);
        expect(r).toBeLessThanOrEqual(0.6 + GLINT_HALF_SPACING);
        expect(y).toBeGreaterThan(GHOST_SHAPE.shoulderY - 0.15);
        expect(y).toBeLessThan(GHOST_SHAPE.height + 0.2);
        expect(Math.hypot(x, z - HALO_AXIS[1])).toBeGreaterThan(ghostHalfWidthAt(y));
      }
    }
  });

  it("never floats over the face's own eyes", () => {
    for (const t of times) {
      for (const g of haloGlints(t, false)) {
        const [x, y, z] = g.position;
        if (z < GHOST_SHAPE.headCentre[2]) continue; // behind the head
        for (const side of [-1, 1]) {
          expect(Math.hypot(x - side * GHOST_SHAPE.eyeSpacing, y - GHOST_SHAPE.eyeY)).toBeGreaterThan(0.15);
        }
      }
    }
  });

  it("blinks slowly from half-open, and is frozen under reduced motion", () => {
    const samples = Array.from({ length: 1200 }, (_, i) => glintOpenness(i / 60, 0.4, false));
    for (const v of samples) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(GLINT_HALF_OPEN);
    }
    expect(Math.min(...samples)).toBeLessThan(0.15);
    expect(samples.filter((v) => v < GLINT_HALF_OPEN).length / samples.length).toBeLessThan(0.15);
    for (const t of [0, 0.2, 0.5, GLINT_BLINK_PERIOD_SEC + 0.3]) expect(glintOpenness(t, 0, true)).toBe(GLINT_HALF_OPEN);
    expect(haloGlints(0, true)).toEqual(haloGlints(17.3, true));
  });

  it("glows steadily unless pulsing, and pulses within range", () => {
    for (const glow of [0.4, 0.8, 1.4]) {
      expect(glintBrightness(glow, false, 0)).toBe(glintBrightness(glow, false, 2.7));
      const steady = glintBrightness(glow, false, 0);
      const pulse = Array.from({ length: 200 }, (_, i) => glintBrightness(glow, true, i / 50));
      for (const v of pulse) {
        expect(v).toBeGreaterThanOrEqual(steady * (1 - GLINT_PULSE_DEPTH) - 1e-9);
        expect(v).toBeLessThanOrEqual(steady * (1 + GLINT_PULSE_DEPTH) + 1e-9);
      }
      expect(Math.max(...pulse) - Math.min(...pulse)).toBeGreaterThan(0);
    }
    expect(glintBrightness(0.4, false, 0)).toBeLessThan(glintBrightness(0.8, false, 0));
    expect(glintBrightness(0.8, false, 0)).toBeLessThan(glintBrightness(1.4, false, 0));
  });

  it("uses fewer mist particles on Low", () => {
    expect(HALO_MIST_COUNT.Low).toBeLessThan(HALO_MIST_COUNT.High);
  });
});
