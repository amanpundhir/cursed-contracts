// Shared layout rules every room costume must pass (PC-horror Pass B). A plain
// module (not a test file): each room's test calls checkRoomRules with its
// own prop boxes and obstacles. Pure; no Three.js and no rendering.
//
// A room describes its props as 3D boxes (PropBox) in the room frame
// (ROOM_LAYOUT, rooms/costumes.ts: floor centre at the origin, entrance at
// z = +5, back wall at z = -5, side walls at x = ±4, ceiling at 4 m).
import { expect } from "vitest";
import { ROOM_VIEWPOINT } from "@/game/camera/viewpoints";
import { BODY_RADIUS_M, WALK_BOUNDS, insideObstacle } from "@/game/camera/walk";
import { ENCOUNTER_KEEP_CLEAR } from "@/game/ghost/encounterLayout";
import type { RoomLayout, WalkObstacle } from "@/game/rooms/costume";
import { MIN_WALKWAY_M, PARCHMENT_SIZE, ROOM_GLIDE_CORRIDOR } from "@/game/rooms/roomGeometry";
import { roomWallPlaces } from "@/game/rooms/wallPlaces";

export interface PropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Things that may hang above the wall-text band or sit in it on purpose (e.g. a sconce over a wall place) say so here. */
  allowInWallBand?: boolean;
}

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

/** The ghost's keep-clear cylinder, and the parchment's keep-clear box. */
function keepOuts(layout: RoomLayout): { name: string; box: Box3 }[] {
  const [px, py, pz] = layout.parchmentSpot;
  return [
    {
      name: "parchment",
      box: {
        minX: px - PARCHMENT_SIZE.width / 2 - 0.1,
        maxX: px + PARCHMENT_SIZE.width / 2 + 0.1,
        minY: py - PARCHMENT_SIZE.height / 2 - 0.1,
        maxY: py + PARCHMENT_SIZE.height / 2 + 0.1,
        minZ: pz - 0.35,
        maxZ: pz + 0.35,
      },
    },
    { name: "choice plaques", box: ENCOUNTER_KEEP_CLEAR },
    { name: "camera glide corridor", box: ROOM_GLIDE_CORRIDOR },
  ];
}

/** Distance in x/z from the ghost spot to the nearest point of a box. */
function ghostDistance(layout: RoomLayout, b: Box3): number {
  const [gx, , gz] = layout.ghostSpot;
  const dx = Math.max(b.minX - gx, 0, gx - b.maxX);
  const dz = Math.max(b.minZ - gz, 0, gz - b.maxZ);
  return Math.hypot(dx, dz);
}

/** Grid cells the player can reach from the room spawn, walking around `obstacles`. */
export function reachable(obstacles: readonly WalkObstacle[], step = 0.1): (x: number, z: number) => boolean {
  const b = WALK_BOUNDS.room!;
  const nx = Math.round((b.maxX - b.minX) / step) + 1;
  const nz = Math.round((b.maxZ - b.minZ) / step) + 1;
  const free = (i: number, j: number) => {
    const x = b.minX + i * step;
    const z = b.minZ + j * step;
    return !obstacles.some((o) => insideObstacle(x, z, o));
  };
  const seen = new Uint8Array(nx * nz);
  const si = Math.round((ROOM_VIEWPOINT.position[0] - b.minX) / step);
  const sj = Math.round((ROOM_VIEWPOINT.position[2] - b.minZ) / step);
  const queue: number[] = [si, sj];
  seen[sj * nx + si] = 1;
  while (queue.length > 0) {
    const j = queue.pop() as number;
    const i = queue.pop() as number;
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const a = i + di;
      const c = j + dj;
      if (a < 0 || c < 0 || a >= nx || c >= nz || seen[c * nx + a] || !free(a, c)) continue;
      seen[c * nx + a] = 1;
      queue.push(a, c);
    }
  }
  return (x, z) => {
    const i = Math.round((x - b.minX) / step);
    const j = Math.round((z - b.minZ) / step);
    return i >= 0 && j >= 0 && i < nx && j < nz && seen[j * nx + i] === 1;
  };
}

/**
 * Checks a room's props and obstacles against the shared rules:
 * 1. every prop box is inside the room;
 * 2. none stands within ghostClearRadius of the ghost spot (in x/z), except
 *    what hangs above 3.2 m;
 * 3. none covers the boss parchment, the choice plaques or the camera's glide;
 * 4. near a side wall (within wallTextDepth), nothing sits in the wall-text
 *    band unless it says so (`allowInWallBand`);
 * 5. the spawn is outside every obstacle, the walkways between obstacles and
 *    walls are at least MIN_WALKWAY_M wide, and from the spawn the player can
 *    walk up to every wall clause and to the front of the ghost.
 */
export function checkRoomRules(layout: RoomLayout, props: readonly PropBox[], obstacles: readonly WalkObstacle[]): void {
  const hw = layout.width / 2;
  const hd = layout.depth / 2;
  for (const p of props) {
    const label = `prop "${p.name}"`;
    expect(p.minX, label).toBeGreaterThanOrEqual(-hw);
    expect(p.maxX, label).toBeLessThanOrEqual(hw);
    expect(p.minZ, label).toBeGreaterThanOrEqual(-hd);
    expect(p.maxZ, label).toBeLessThanOrEqual(hd);
    expect(p.minY, label).toBeGreaterThanOrEqual(0);
    expect(p.maxY, label).toBeLessThanOrEqual(layout.height);
    if (p.minY < 3.2) expect(ghostDistance(layout, p), `${label} keeps the ghost circle clear`).toBeGreaterThanOrEqual(layout.ghostClearRadius);
    for (const k of keepOuts(layout)) expect(overlaps(p, k.box), `${label} covers the ${k.name}`).toBe(false);
    const nearSide = p.minX < -hw + layout.wallTextDepth || p.maxX > hw - layout.wallTextDepth;
    if (nearSide && !p.allowInWallBand) {
      const inBand = p.maxY > layout.wallTextMinY && p.minY < layout.wallTextMaxY;
      expect(inBand, `${label} sits in the wall-text band near a side wall`).toBe(false);
    }
  }

  const [sx, , sz] = ROOM_VIEWPOINT.position;
  for (const o of obstacles) expect(insideObstacle(sx, sz, o), "the spawn is clear of every obstacle").toBe(false);
  // Walkways: two separate obstacles are either touching (one block) or a walkway apart.
  for (let i = 0; i < obstacles.length; i++) {
    for (let j = i + 1; j < obstacles.length; j++) {
      const a = obstacles[i];
      const b = obstacles[j];
      const gap = Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minZ - a.maxZ, a.minZ - b.maxZ);
      if (gap > 0.02) expect(gap, `walkway between obstacles ${i} and ${j}`).toBeGreaterThanOrEqual(MIN_WALKWAY_M);
    }
    // And an obstacle either stands against a wall or leaves a walkway to it.
    const o = obstacles[i];
    for (const [gap, wall] of [
      [o.minX + hw, "left"],
      [hw - o.maxX, "right"],
      [o.minZ + hd, "back"],
      [hd - o.maxZ, "entrance"],
    ] as const) {
      if (gap > 0.02) expect(gap, `walkway between obstacle ${i} and the ${wall} wall`).toBeGreaterThanOrEqual(MIN_WALKWAY_M);
    }
  }
  const canReach = reachable(obstacles);
  const reachBand = BODY_RADIUS_M + 0.9;
  for (const place of roomWallPlaces(layout)) {
    const x = place.position[0] > 0 ? hw - reachBand : -hw + reachBand;
    expect(canReach(x, place.position[2]), `the wall clause at z ${place.position[2].toFixed(2)} (${place.side}) can be reached`).toBe(true);
  }
  expect(canReach(layout.ghostSpot[0], layout.ghostSpot[2] + layout.ghostClearRadius + 0.3), "the player can walk up to the ghost").toBe(true);
}
