// Hallway layout: door slots, wall places, the wall-clause assignment and the
// Following_Ghost spots, plus their framing from HALLWAY_VIEWPOINT
// (fine-print-manor task 9.4, Requirements 8.1, 8.4–8.6, 15.5). Pure module.
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV, HALLWAY_VIEWPOINT } from "@/game/camera/viewpoints";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import {
  DOOR_LEAF_HEIGHT,
  DOOR_OUTER_WIDTH,
  DOOR_NAMEPLATES,
  DOOR_PLAQUE_Y,
  FOLLOWING_GHOST_SCALE,
  HALLWAY_CLOCK_POSITION,
  hallwaySconces,
  HALLWAY_DOOR_SLOT_COUNT,
  HALLWAY_LAYOUT,
  HALLWAY_WALL_PLACE_COUNT,
  assignWallPlaces,
  followingGhostRooms,
  followingGhostSpots,
  hallwayDoorSlots,
  hallwayWallPlaces,
  isDoorOpen,
  type HallwaySpot,
} from "@/game/hallway/hallwayPlaces";
import { overflowNote } from "@/game/logic/layoutClause";

const ALL_DOORS = hallwayDoorSlots(HALLWAY_DOOR_SLOT_COUNT);
const PLACES = hallwayWallPlaces();

/** The world direction of a spot's local +z (its normal) and local +x, after its yaw. */
function axes(spot: HallwaySpot) {
  const yaw = spot.rotation[1];
  return { normal: [Math.sin(yaw), Math.cos(yaw)] as const, localX: [Math.cos(yaw), -Math.sin(yaw)] as const };
}

describe("hallwayDoorSlots", () => {
  it("gives one slot per room, at most four", () => {
    for (const n of [0, 1, 2, 3, 4]) expect(hallwayDoorSlots(n)).toHaveLength(n);
    expect(hallwayDoorSlots(7)).toHaveLength(HALLWAY_DOOR_SLOT_COUNT);
    expect(hallwayDoorSlots(-1)).toHaveLength(0);
  });

  it("alternates left and right from near to far, inside the corridor, facing in", () => {
    expect(ALL_DOORS.map((d) => d.side)).toEqual(["left", "right", "left", "right"]);
    const zs = ALL_DOORS.map((d) => d.position[2]);
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeLessThan(zs[i - 1]);
    for (const d of ALL_DOORS) {
      const [x, , z] = d.position;
      expect(Math.abs(x)).toBeLessThan(HALLWAY_LAYOUT.halfWidth);
      expect(z - DOOR_OUTER_WIDTH / 2).toBeGreaterThan(HALLWAY_LAYOUT.farZ);
      expect(z + DOOR_OUTER_WIDTH / 2).toBeLessThan(HALLWAY_VIEWPOINT.position[2]);
      // Normal points away from its wall, into the corridor.
      expect(Math.sign(axes(d).normal[0])).toBe(-Math.sign(x));
    }
  });

  it("hinges every door on its far edge, so the ajar gap faces the camera", () => {
    for (const d of ALL_DOORS) {
      const hingeWorldZ = d.hingeSide * axes(d).localX[1];
      expect(hingeWorldZ).toBeLessThan(0);
    }
  });
});

describe("hallwayWallPlaces", () => {
  it("keeps places inside the corridor, facing in, and clear of every door and each other", () => {
    expect(PLACES).toHaveLength(HALLWAY_WALL_PLACE_COUNT);
    const spans = (side: string) => [
      ...ALL_DOORS.filter((d) => d.side === side).map((d) => [d.position[2] - DOOR_OUTER_WIDTH / 2, d.position[2] + DOOR_OUTER_WIDTH / 2]),
      ...PLACES.filter((p) => p.side === side).map((p) => [p.position[2] - p.width / 2, p.position[2] + p.width / 2]),
    ].sort((a, b) => a[0] - b[0]);
    for (const side of ["left", "right"]) {
      const s = spans(side);
      for (let i = 1; i < s.length; i++) expect(s[i][0]).toBeGreaterThan(s[i - 1][1]);
    }
    for (const p of PLACES) {
      const [x, y, z] = p.position;
      expect(y - p.height / 2).toBeGreaterThan(0);
      expect(y + p.height / 2).toBeLessThan(HALLWAY_LAYOUT.height);
      if (p.side === "end") {
        expect(z).toBeGreaterThan(HALLWAY_LAYOUT.farZ);
        expect(Math.abs(x) + p.width / 2).toBeLessThan(HALLWAY_LAYOUT.halfWidth);
        expect(axes(p).normal[1]).toBeCloseTo(1);
      } else {
        expect(Math.abs(x)).toBeLessThan(HALLWAY_LAYOUT.halfWidth);
        expect(Math.sign(axes(p).normal[0])).toBe(-Math.sign(x));
      }
    }
  });

  it("assigns hallway clauses in order and puts the overflow note on the last place", () => {
    const clauses = Array.from({ length: HALLWAY_WALL_PLACE_COUNT + 2 }, (_, i) => `clause ${i}`);
    const out = assignWallPlaces(clauses, PLACES);
    expect(out.map((a) => a.finding)).toEqual(clauses.slice(0, HALLWAY_WALL_PLACE_COUNT));
    expect(out.map((a) => a.place)).toEqual(PLACES);
    expect(out[out.length - 1].note).toBe(overflowNote(2));
    expect(out.slice(0, -1).every((a) => a.note === undefined)).toBe(true);
    expect(assignWallPlaces(["only"], PLACES)).toEqual([{ place: PLACES[0], finding: "only" }]);
  });
});

describe("door nameplates", () => {
  it("engrave every room monster's name, in capitals", () => {
    expect(DOOR_NAMEPLATES).toEqual({
      Vampire: "VAMPIRE WING",
      Zombie: "ZOMBIE CELLAR",
      Phantom: "PHANTOM GALLERY",
      Mummy: "MUMMY CRYPT",
      Werewolf: "WEREWOLF ARCHIVE",
    });
    for (const [type, plate] of Object.entries(DOOR_NAMEPLATES)) expect(plate).toContain(type.toUpperCase());
  });
});

describe("corridor props", () => {
  it("hangs every sconce high on a side wall, above any notice and clear of every door", () => {
    const sconces = hallwaySconces();
    expect(sconces.length).toBeGreaterThan(0);
    for (const s of sconces) {
      expect(Math.abs(s.position[0])).toBeCloseTo(HALLWAY_LAYOUT.halfWidth);
      const sameWall = PLACES.filter((p) => p.side === s.side);
      expect(s.position[1]).toBeGreaterThan(Math.max(...sameWall.map((p) => p.position[1] + p.height / 2)));
      expect(s.position[1] + 0.35).toBeLessThan(HALLWAY_LAYOUT.height);
      for (const d of ALL_DOORS.filter((door) => door.side === s.side)) {
        expect(Math.abs(d.position[2] - s.position[2])).toBeGreaterThan(DOOR_OUTER_WIDTH / 2);
      }
      expect(Math.sign(Math.sin(s.yaw))).toBe(-Math.sign(s.position[0]));
    }
  });

  it("stands the clock against the end wall, beside the end notice, not in front of it", () => {
    const [x, , z] = HALLWAY_CLOCK_POSITION;
    const end = PLACES.find((p) => p.side === "end")!;
    const clockHalfWidth = 0.32;
    expect(x - clockHalfWidth).toBeGreaterThan(end.position[0] + end.width / 2);
    expect(x + clockHalfWidth).toBeLessThan(HALLWAY_LAYOUT.halfWidth);
    expect(z).toBeGreaterThan(HALLWAY_LAYOUT.farZ);
    expect(z - HALLWAY_LAYOUT.farZ).toBeLessThan(0.3);
  });
});

describe("door state", () => {
  it("glows only while the room is not visited", () => {
    expect(isDoorOpen("not-visited")).toBe(true);
    expect(isDoorOpen("finished")).toBe(false);
    expect(isDoorOpen("skipped")).toBe(false);
    expect(isDoorOpen(undefined)).toBe(false);
  });
});

describe("followingGhostRooms", () => {
  it("lists only let-be rooms of this level, in room order", () => {
    expect(followingGhostRooms({}, 3)).toEqual([]);
    expect(
      followingGhostRooms(
        { 2: { kind: "let-it-be" }, 0: { kind: "banish", rewriteIndex: 0 }, 1: { kind: "let-it-be" }, 5: { kind: "let-it-be" } },
        3,
      ),
    ).toEqual([1, 2]);
  });
});

describe("hallway framing (fov 60, game canvas aspect 1.85)", () => {
  const camera = new PerspectiveCamera(DEFAULT_FOV, 1.85, 0.1, 100);
  camera.position.set(...HALLWAY_VIEWPOINT.position);
  camera.lookAt(...HALLWAY_VIEWPOINT.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const ndc = (p: readonly [number, number, number]) => new Vector3(...p).project(camera);

  /** A point on a spot's plane: `along` metres along its local x, `up` metres above its centre. */
  const onSpot = (s: HallwaySpot, along: number, y: number): [number, number, number] => {
    const { localX } = axes(s);
    return [s.position[0] + localX[0] * along, y, s.position[2] + localX[1] * along];
  };

  it.each(ALL_DOORS.map((d, i) => [i, d] as const))("door %i: its plaque and both top corners are on screen", (_i, d) => {
    for (const p of [
      onSpot(d, 0, DOOR_PLAQUE_Y),
      onSpot(d, 0, DOOR_LEAF_HEIGHT / 2),
      onSpot(d, -DOOR_OUTER_WIDTH / 2, DOOR_LEAF_HEIGHT),
      onSpot(d, DOOR_OUTER_WIDTH / 2, DOOR_LEAF_HEIGHT),
    ]) {
      const v = ndc(p);
      expect(Math.abs(v.x)).toBeLessThan(0.95);
      expect(Math.abs(v.y)).toBeLessThan(0.95);
      expect(v.z).toBeLessThan(1);
    }
  });

  it.each(PLACES.slice(0, 3).map((p, i) => [i, p] as const))("wall place %i is fully on screen", (_i, p) => {
    for (const along of [-p.width / 2, p.width / 2]) {
      for (const y of [p.position[1] - p.height / 2, p.position[1] + p.height / 2]) {
        const v = ndc(onSpot(p, along, y));
        expect(Math.abs(v.x)).toBeLessThan(1);
        expect(Math.abs(v.y)).toBeLessThan(1);
      }
    }
  });

  it("puts each Following_Ghost's head in view, near the edge, close to the camera and facing it", () => {
    const spots = followingGhostSpots(4);
    expect(spots).toHaveLength(4);
    expect(followingGhostSpots(9)).toHaveLength(4);
    for (const s of spots) {
      const [x, y, z] = s.position;
      const head: [number, number, number] = [x, y + FOLLOWING_GHOST_SCALE * (GHOST_SHAPE.hoverHeight + GHOST_SHAPE.headCentre[1]), z];
      const v = ndc(head);
      expect(Math.abs(v.x)).toBeLessThan(0.9);
      expect(Math.abs(v.x)).toBeGreaterThan(0.5); // at the side, not blocking the corridor
      expect(v.y).toBeLessThan(0); // low in the view
      expect(Math.abs(v.y)).toBeLessThan(0.9);
      expect(v.z).toBeLessThan(1);
      expect(HALLWAY_VIEWPOINT.position[2] - z).toBeLessThan(2.2); // close to the lens
      expect(Math.abs(x)).toBeLessThan(HALLWAY_LAYOUT.halfWidth);
      // The face (+z turned by yaw) points at the camera.
      const toCam = [HALLWAY_VIEWPOINT.position[0] - x, HALLWAY_VIEWPOINT.position[2] - z];
      const len = Math.hypot(toCam[0], toCam[1]);
      expect(Math.sin(s.yaw)).toBeCloseTo(toCam[0] / len);
      expect(Math.cos(s.yaw)).toBeCloseTo(toCam[1] / len);
    }
  });
});
