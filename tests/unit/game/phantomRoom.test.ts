// Phantom costume placement and eye maths (fine-print-manor Requirements
// 12.3, 12.6, 13.2). Only the pure helpers are exercised; no component is
// rendered, so the node environment is enough.

import { describe, expect, it } from "vitest";
import {
  GHOST_BLINK_PERIOD_SEC,
  PORTRAIT_EYE_MAX_ANGLE,
  PORTRAIT_FRAME_BORDER,
  PUPIL_DISTANCE,
  PUPIL_RADIUS,
  eyeLookDirection,
  ghostEyeEmissive,
  ghostEyeOpenness,
  ghostEyes,
  ghostRadiusAt,
  phantomLightSpots,
  phantomPlacements,
  phantomPortraits,
  portraitEyes,
  pupilCentre,
  type Placement,
} from "@/game/rooms/PhantomRoom";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { roomWallPlaces } from "@/game/rooms/wallPlaces";
import { GHOST_SHAPE } from "@/game/ghost/shape";

const L = ROOM_LAYOUT;
const parts: [string, Placement[]][] = Object.entries(phantomPlacements(L));
const all = parts.flatMap(([part, list]) =>
  list.map((p) => ({ part, x: p.position[0], y: p.position[1], z: p.position[2] })),
);

describe("phantomPlacements", () => {
  it("keeps every prop inside the room", () => {
    for (const p of all) {
      expect(Math.abs(p.x), p.part).toBeLessThan(L.width / 2);
      expect(Math.abs(p.z), p.part).toBeLessThan(L.depth / 2);
      expect(p.y, p.part).toBeGreaterThanOrEqual(0);
      expect(p.y, p.part).toBeLessThan(L.height);
    }
  });

  it("leaves the ghost circle, the parchment, the choice plaques and the glide corridor clear", () => {
    const [gx, , gz] = L.ghostSpot;
    for (const p of all) {
      expect(Math.hypot(p.x - gx, p.z - gz), p.part).toBeGreaterThan(L.ghostClearRadius + 0.3);
      // Parchment (x 0.85–2.35, z -2.0) and plaques (x ±0.5…±1.75, z -1.7).
      const inEncounterZone = Math.abs(p.x) < 2.4 && p.z < -1.2 && p.z > -2.4;
      expect(inEncounterZone, p.part).toBe(false);
      // The camera glides from the doorway to the encounter viewpoint.
      const inGlide = Math.abs(p.x) <= 0.6 && p.y >= 1.5 && p.y <= 2.0 && p.z >= 0.2 && p.z <= 4.7;
      expect(inGlide, p.part).toBe(false);
    }
  });

  it("hangs side-wall portraits entirely above the wall-text band, and nothing else in it near a side wall", () => {
    for (const portrait of phantomPortraits(L)) {
      if (portrait.wall === "back") continue;
      const bottom = portrait.position[1] - portrait.height / 2 - PORTRAIT_FRAME_BORDER;
      const top = portrait.position[1] + portrait.height / 2 + PORTRAIT_FRAME_BORDER;
      expect(bottom).toBeGreaterThan(L.wallTextMaxY);
      expect(top).toBeLessThan(L.height);
    }
    // Wall-clause planes span y 1.05–2.55; nothing near a side wall sits in that band.
    const places = roomWallPlaces(L);
    const bandMin = Math.min(...places.map((pl) => pl.position[1] - pl.height / 2));
    const bandMax = Math.max(...places.map((pl) => pl.position[1] + pl.height / 2));
    for (const p of all) {
      if (Math.abs(p.x) > L.width / 2 - L.wallTextDepth - 0.2) {
        expect(p.y > bandMax || p.y < bandMin, `${p.part} at y ${p.y}`).toBe(true);
      }
    }
  });

  it("puts every painted eye inside its canvas", () => {
    const portraits = phantomPortraits(L);
    const eyes = portraitEyes(L);
    expect(eyes).toHaveLength(portraits.length * 2);
    portraits.forEach((p, i) => {
      for (const eye of [eyes[2 * i], eyes[2 * i + 1]]) {
        const dy = eye.centre[1] - p.position[1];
        const lateral = p.wall === "back" ? eye.centre[0] - p.position[0] : eye.centre[2] - p.position[2];
        expect(Math.abs(dy) + eye.radius).toBeLessThan(p.height / 2);
        expect(Math.abs(lateral) + eye.radius).toBeLessThan(p.width / 2);
      }
    });
  });
});

describe("eyeLookDirection and pupilCentre", () => {
  const eye = portraitEyes(L)[0];

  it("looks straight ahead with no target (reduced motion)", () => {
    expect(eyeLookDirection(eye.centre, eye.yaw, null, PORTRAIT_EYE_MAX_ANGLE)).toEqual([0, 0, 1]);
  });

  it("turns towards the target but keeps the pupil inside the eye white", () => {
    const targets: [number, number, number][] = [
      [0, 1.7, 4.6],
      [0.3, 1.75, 0.35],
      [-3.9, 0.1, -4.9],
      [3.9, 3.9, 4.9],
      [eye.centre[0] + 0.01, eye.centre[1], eye.centre[2] + 2],
    ];
    for (const target of targets) {
      const dir = eyeLookDirection(eye.centre, eye.yaw, target, PORTRAIT_EYE_MAX_ANGLE);
      expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
      // Sideways distance of the pupil's centre from the eye's axis, plus its radius, stays within the white.
      const lateral = PUPIL_DISTANCE * Math.hypot(dir[0], dir[1]);
      expect(lateral + PUPIL_RADIUS).toBeLessThan(1);
      // The pupil faces out of the wall, and pokes out of the white.
      expect(dir[2]).toBeGreaterThan(0);
      const pc = pupilCentre(eye, dir);
      const dist = Math.hypot(pc[0] - eye.centre[0], pc[1] - eye.centre[1], pc[2] - eye.centre[2]);
      expect(dist + PUPIL_RADIUS * eye.radius).toBeGreaterThan(eye.radius);
    }
    // A target off to the right (back-wall eye, yaw 0) moves the pupil right.
    const right = eyeLookDirection(eye.centre, eye.yaw, [eye.centre[0] + 1, eye.centre[1], eye.centre[2] + 3], PORTRAIT_EYE_MAX_ANGLE);
    expect(right[0]).toBeGreaterThan(0);
  });
});

describe("phantomLightSpots", () => {
  it("uses fewer lights on Low than on High, and at most four", () => {
    expect(phantomLightSpots("Low", L).length).toBeLessThan(phantomLightSpots("High", L).length);
    expect(phantomLightSpots("High", L).length).toBeLessThanOrEqual(4);
  });
});

describe("the ghost's watching eyes", () => {
  it("has several eyes on the body, none over the face's own eyes or mouth", () => {
    const eyes = ghostEyes();
    expect(eyes.length).toBeGreaterThanOrEqual(6);
    expect(eyes.length).toBeLessThanOrEqual(12);
    for (const eye of eyes) {
      const [x, y, z] = eye.centre;
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(GHOST_SHAPE.height);
      expect(Math.hypot(x, z)).toBeCloseTo(ghostRadiusAt(y) + 0.3 * eye.radius, 9);
      for (const side of [-1, 1]) {
        expect(Math.hypot(x - side * GHOST_SHAPE.eyeSpacing, y - GHOST_SHAPE.eyeY)).toBeGreaterThan(0.15);
      }
      expect(Math.hypot(x - GHOST_SHAPE.mouth[0], y - GHOST_SHAPE.mouth[1])).toBeGreaterThan(0.15);
    }
  });

  it("blinks slowly, and never under reduced motion", () => {
    const samples = Array.from({ length: 1200 }, (_, i) => ghostEyeOpenness(i / 60, 0.7, false));
    expect(Math.min(...samples)).toBeLessThan(0.2);
    for (const v of samples) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const closedShare = samples.filter((v) => v < 1).length / samples.length;
    expect(closedShare).toBeLessThan(0.15);
    for (const t of [0, 0.1, 0.2, GHOST_BLINK_PERIOD_SEC + 0.1]) expect(ghostEyeOpenness(t, 0, true)).toBe(1);
  });

  it("glows steadily when not pulsing", () => {
    expect(ghostEyeEmissive(1.4, false, 0)).toBe(ghostEyeEmissive(1.4, false, 2.7));
  });
});
