// Exit Following_Ghosts: count, staggered timing, reduced motion and framing
// from EXIT_VIEWPOINT (fine-print-manor task 13.1, Requirements 17.1, 17.3,
// 22.3). Pure module.
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV, EXIT_VIEWPOINT } from "@/game/camera/viewpoints";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import {
  EXIT_GHOST_DRIFT_SEC,
  EXIT_GHOST_MAX,
  EXIT_GHOST_SCALE,
  EXIT_GHOST_STAGGER_SEC,
  exitDoorCloseSec,
  exitGhostPath,
  exitGhostSpots,
  exitGhostStartSec,
} from "@/game/hallway/exitGhosts";
import { followingGhostRooms } from "@/game/hallway/hallwayPlaces";
import { DOOR_SWING_SEC } from "@/game/logic/doorSwing";
import { PART_BUDGET } from "@/game/logic/scriptedTime";

/** Half the front doorway's width (FrontDoor.tsx DOOR_W 1.15). */
const DOORWAY_HALF_WIDTH = 0.575;
const GHOST_RADIUS = GHOST_SHAPE.hemRadius * EXIT_GHOST_SCALE;
const INDICES = Array.from({ length: EXIT_GHOST_MAX }, (_, i) => i);

describe("exit ghost count", () => {
  it("has one spot per let-be room, never for banished or skipped rooms", () => {
    const choices = { 0: { kind: "banish", rewriteIndex: 0 }, 1: { kind: "let-it-be" } } as const;
    expect(exitGhostSpots(followingGhostRooms(choices, 3).length)).toHaveLength(1);
    expect(exitGhostSpots(followingGhostRooms({}, 3).length)).toEqual([]);
    expect(exitGhostSpots(EXIT_GHOST_MAX)).toHaveLength(EXIT_GHOST_MAX);
    expect(exitGhostSpots(9)).toHaveLength(EXIT_GHOST_MAX);
  });
});

describe("exitGhostPath timing", () => {
  it("starts each ghost later than the one before, hidden until then", () => {
    for (const i of INDICES) {
      const start = exitGhostStartSec(i, false);
      expect(start).toBeGreaterThan(0);
      if (i > 0) expect(start - exitGhostStartSec(i - 1, false)).toBeCloseTo(EXIT_GHOST_STAGGER_SEC);
      expect(exitGhostPath(i, start - 0.01, false).released).toBe(false);
      expect(exitGhostPath(i, start, false).released).toBe(true);
      expect(exitGhostPath(i, start + EXIT_GHOST_DRIFT_SEC / 2, false).settled).toBe(false);
      const end = exitGhostPath(i, start + EXIT_GHOST_DRIFT_SEC, false);
      expect(end.settled).toBe(true);
      expect(end.position).toEqual(exitGhostSpots(EXIT_GHOST_MAX)[i].position);
    }
  });

  it("starts inside the house and leaves through the middle of the doorway", () => {
    for (const i of INDICES) {
      const start = exitGhostStartSec(i, false);
      expect(exitGhostPath(i, start, false).position[2]).toBeLessThan(-1);
      // Sample the drift; where it crosses the façade (z -0.3 … 0) it stays inside the opening.
      for (let k = 0; k <= 200; k++) {
        const [x, , z] = exitGhostPath(i, start + (k / 200) * EXIT_GHOST_DRIFT_SEC, false).position;
        if (z >= -0.3 && z <= 0) expect(Math.abs(x) + GHOST_RADIUS).toBeLessThan(DOORWAY_HALF_WIDTH);
      }
    }
  });

  it("does not drift under reduced motion: every ghost is at its spot from the first frame", () => {
    const spots = exitGhostSpots(EXIT_GHOST_MAX);
    for (const i of INDICES) {
      expect(exitGhostStartSec(i, true)).toBe(0);
      for (const t of [0, 1, 5, 14]) {
        const pose = exitGhostPath(i, t, true);
        expect(pose.released).toBe(true);
        expect(pose.settled).toBe(true);
        expect(pose.position).toEqual(spots[i].position);
      }
    }
  });

  it("shuts the door behind the last ghost within the Exit, and never under reduced motion", () => {
    for (let n = 0; n <= EXIT_GHOST_MAX; n++) {
      const closeAt = exitDoorCloseSec(n, false)!;
      expect(closeAt + DOOR_SWING_SEC).toBeLessThanOrEqual(PART_BUDGET.exit);
      if (n > 0) expect(closeAt).toBeGreaterThan(exitGhostStartSec(n - 1, false) + EXIT_GHOST_DRIFT_SEC);
      expect(exitDoorCloseSec(n, true)).toBeNull();
    }
  });
});

describe("exit framing (fov 60, game canvas aspect 1.85)", () => {
  const camera = new PerspectiveCamera(DEFAULT_FOV, 1.85, 0.1, 100);
  camera.position.set(...EXIT_VIEWPOINT.position);
  camera.lookAt(...EXIT_VIEWPOINT.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  const ndc = (p: readonly [number, number, number]) => new Vector3(...p).project(camera);
  const doorwayEdge = ndc([DOORWAY_HALF_WIDTH, 1.4, 0]).x;

  it.each(exitGhostSpots(EXIT_GHOST_MAX).map((s, i) => [i, s] as const))(
    "ghost %i is fully on screen, beside the doorway and facing the camera",
    (_i, s) => {
      const [x, y, z] = s.position;
      const hem = y + EXIT_GHOST_SCALE * GHOST_SHAPE.hoverHeight;
      const top = y + EXIT_GHOST_SCALE * (GHOST_SHAPE.hoverHeight + GHOST_SHAPE.height);
      for (const p of [
        [x - GHOST_RADIUS, hem, z],
        [x + GHOST_RADIUS, hem, z],
        [x, top, z],
      ] as const) {
        const v = ndc(p);
        expect(Math.abs(v.x)).toBeLessThan(0.95);
        expect(Math.abs(v.y)).toBeLessThan(0.95);
        expect(v.z).toBeLessThan(1);
      }
      // The ghost does not cover the doorway: its nearer edge is outside the doorway's edge on screen.
      const inner = ndc([x - Math.sign(x) * GHOST_RADIUS, hem, z]).x;
      expect(Math.abs(inner)).toBeGreaterThan(doorwayEdge);
      // Between the house and the camera, i.e. it has followed the player out.
      expect(z).toBeGreaterThan(1);
      expect(z).toBeLessThan(EXIT_VIEWPOINT.position[2] - 1.5);
      const toCam = [EXIT_VIEWPOINT.position[0] - x, EXIT_VIEWPOINT.position[2] - z];
      const len = Math.hypot(toCam[0], toCam[1]);
      expect(Math.sin(s.yaw)).toBeCloseTo(toCam[0] / len);
      expect(Math.cos(s.yaw)).toBeCloseTo(toCam[1] / len);
    },
  );
});
