// Room_Shell wall places and the wall-clause assignment
// (fine-print-manor Requirements 12.1, 15.1, 15.5). Pure module, node environment.

import { describe, expect, it } from "vitest";
import { overflowNote } from "@/game/logic/layoutClause";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import {
  assignWallPlaces,
  ROOM_WALL_PLACE_COUNT,
  roomWallPlaces,
  type WallPlace,
} from "@/game/rooms/wallPlaces";

const PLACES = roomWallPlaces(ROOM_LAYOUT);
const clauses = (n: number) => Array.from({ length: n }, (_, i) => `clause ${i}`);

describe("roomWallPlaces", () => {
  it("gives at least six places, matching the exported count", () => {
    expect(ROOM_WALL_PLACE_COUNT).toBeGreaterThanOrEqual(6);
    expect(PLACES).toHaveLength(ROOM_WALL_PLACE_COUNT);
  });

  it("keeps every place inside the wall-text band, just in front of a side wall, facing in", () => {
    const halfW = ROOM_LAYOUT.width / 2;
    const halfD = ROOM_LAYOUT.depth / 2;
    for (const p of PLACES) {
      const [x, y, z] = p.position;
      expect(y - p.height / 2).toBeGreaterThanOrEqual(ROOM_LAYOUT.wallTextMinY);
      expect(y + p.height / 2).toBeLessThanOrEqual(ROOM_LAYOUT.wallTextMaxY);
      const gap = halfW - Math.abs(x);
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThanOrEqual(ROOM_LAYOUT.wallTextDepth);
      expect(z - p.width / 2).toBeGreaterThan(-halfD);
      expect(z + p.width / 2).toBeLessThan(halfD);
      // The plane normal (+z turned by yaw) points away from its wall, into the room.
      const normalX = Math.sin(p.rotation[1]);
      expect(Math.sign(normalX)).toBe(p.side === "left" ? 1 : -1);
      expect(Math.sign(x)).toBe(p.side === "left" ? -1 : 1);
    }
  });

  it("never overlaps two places on the same wall", () => {
    const bySide = (side: WallPlace["side"]) => PLACES.filter((p) => p.side === side);
    for (const wall of [bySide("left"), bySide("right")]) {
      const spans = wall.map((p) => [p.position[2] - p.width / 2, p.position[2] + p.width / 2]).sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < spans.length; i++) expect(spans[i][0]).toBeGreaterThan(spans[i - 1][1]);
    }
  });

  it("orders places left wall near-to-far, then right wall near-to-far", () => {
    expect(PLACES.map((p) => p.side)).toEqual(["left", "left", "left", "right", "right", "right"]);
    const zs = PLACES.map((p) => p.position[2]);
    expect(zs[0]).toBeGreaterThan(zs[1]);
    expect(zs[1]).toBeGreaterThan(zs[2]);
    expect(zs.slice(3)).toEqual(zs.slice(0, 3));
  });
});

describe("assignWallPlaces", () => {
  it("shows nothing when there are no wall clauses", () => {
    expect(assignWallPlaces([], PLACES)).toEqual([]);
  });

  it("shows fewer clauses than places in order, with no note", () => {
    const out = assignWallPlaces(clauses(3), PLACES);
    expect(out.map((a) => a.finding)).toEqual(clauses(3));
    expect(out.map((a) => a.place)).toEqual(PLACES.slice(0, 3));
    expect(out.every((a) => a.note === undefined)).toBe(true);
  });

  it("fills every place with no note when the clauses fit exactly", () => {
    const out = assignWallPlaces(clauses(ROOM_WALL_PLACE_COUNT), PLACES);
    expect(out).toHaveLength(ROOM_WALL_PLACE_COUNT);
    expect(out.every((a) => a.note === undefined)).toBe(true);
  });

  it("shows one clause per place and puts the overflow note on the last place", () => {
    const n = ROOM_WALL_PLACE_COUNT + 3;
    const out = assignWallPlaces(clauses(n), PLACES);
    expect(out.map((a) => a.finding)).toEqual(clauses(ROOM_WALL_PLACE_COUNT));
    expect(out.slice(0, -1).every((a) => a.note === undefined)).toBe(true);
    expect(out[out.length - 1].note).toBe(overflowNote(3));
    expect(out[out.length - 1].note).toBe("+3 more in Read the walls");
  });

  it("shows nothing when there are no places", () => {
    expect(assignWallPlaces(clauses(2), [])).toEqual([]);
  });
});
