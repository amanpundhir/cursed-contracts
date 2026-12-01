// Per-Beat fog and flashlight (fine-print-manor task 9.5, Requirements 10.1,
// 10.2). Distances are measured from the fixed viewpoints, so a change to a
// viewpoint or a fog number that hides the doors or the ghost fails here.
import { describe, expect, it } from "vitest";
import { FOG_BY_BEAT, fogFactor, fogFor, hasFlashlight, isHauntedHouseBeat } from "@/game/effects/atmosphere";
import { HALLWAY_VIEWPOINT, ROOM_VIEWPOINT } from "@/game/camera/viewpoints";
import { hallwayDoorSlots } from "@/game/hallway/hallwayPlaces";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import type { Beat } from "@/game/state/playthrough";
import type { Vec3 } from "@/game/rooms/costume";

const ALL_BEATS = Object.keys(FOG_BY_BEAT) as Beat[];
const HOUSE_BEATS: Beat[] = ["arrival", "hallway", "room", "exit"];

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe("fogFor", () => {
  it("puts distance fog in every haunted-house Beat, and none in the sunrise beats", () => {
    expect(ALL_BEATS).toHaveLength(7);
    for (const beat of ALL_BEATS) {
      const fog = fogFor(beat);
      expect(isHauntedHouseBeat(beat)).toBe(HOUSE_BEATS.includes(beat));
      if (isHauntedHouseBeat(beat)) {
        expect(fog, beat).not.toBeNull();
        expect(fog!.near).toBeGreaterThan(0);
        expect(fog!.far).toBeGreaterThan(fog!.near);
      } else {
        expect(fog, beat).toBeNull();
      }
    }
  });

  it("keeps the farthest hallway door visible through the fog", () => {
    const fog = fogFor("hallway")!;
    const slots = hallwayDoorSlots(4);
    const farthest = Math.max(...slots.map((s) => distance(HALLWAY_VIEWPOINT.position, s.position)));
    expect(farthest).toBeGreaterThan(8);
    expect(fogFactor(fog, farthest)).toBeLessThan(0.5);
  });

  it("leaves the ghost clear at the encounter viewpoint and lightly fogged from the doorway", () => {
    const fog = fogFor("room")!;
    const [gx, gy, gz] = ROOM_LAYOUT.ghostSpot;
    const mouth: Vec3 = [gx + GHOST_SHAPE.mouth[0], gy + GHOST_SHAPE.hoverHeight + GHOST_SHAPE.mouth[1], gz + GHOST_SHAPE.mouth[2]];
    expect(fogFactor(fog, distance(ROOM_VIEWPOINT.position, mouth))).toBe(0);
    expect(fogFactor(fog, distance(ROOM_VIEWPOINT.entry!.position, mouth))).toBeLessThan(0.35);
    const backWall = ROOM_LAYOUT.depth / 2;
    expect(fogFactor(fog, ROOM_VIEWPOINT.entry!.position[2] + backWall)).toBeLessThan(0.6);
  });
});

describe("fogFactor", () => {
  it("is 0 before near, 1 beyond far, and linear between", () => {
    const fog = { near: 4, far: 14 };
    expect(fogFactor(fog, 0)).toBe(0);
    expect(fogFactor(fog, 4)).toBe(0);
    expect(fogFactor(fog, 9)).toBeCloseTo(0.5);
    expect(fogFactor(fog, 14)).toBe(1);
    expect(fogFactor(fog, 40)).toBe(1);
  });
});

describe("hasFlashlight", () => {
  it("is on in every haunted-house Beat only", () => {
    for (const beat of ALL_BEATS) expect(hasFlashlight(beat), beat).toBe(HOUSE_BEATS.includes(beat));
  });
});
