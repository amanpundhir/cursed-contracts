// The sunrise bedroom's layout (fine-print-manor Requirements 19.1, 19.3, 31.3;
// PC-horror Pass B): the real CC0 furniture keeps its measured size, fits the
// room and leaves walkways; every bedroom viewpoint (also the walk spawn) is
// clear of the furniture; the curtains, the sunbeams and the clock behave;
// the triangle budget holds. Only pure helpers run (the node environment is
// enough): bedroomLayout.ts, and the exported helpers of SunriseEnding.tsx.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  BEDROOM_DIM_VIEWPOINT,
  BEDROOM_LIT_VIEWPOINT,
  COMPUTER_VIEWPOINT,
} from "@/game/camera/viewpoints";
import { BODY_RADIUS_M, WALK_BOUNDS, insideObstacle, type WalkObstacle } from "@/game/camera/walk";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import {
  ARMCHAIR_PLACEMENT,
  BED,
  BEDROOM_MODELS,
  BEDROOM_OBSTACLES,
  BEDROOM_PROCEDURAL_TRIANGLES,
  BEDROOM_TRIANGLE_BUDGET,
  BED_PLACEMENT,
  CLOCK_FACE,
  CLOCK_HAND_BASE_DEG,
  CLOCK_PLACEMENT,
  CLOCK_TIME,
  CURTAINS,
  CURTAIN_FOLD_DEPTH,
  CURTAIN_OPEN_FOLD_SCALE,
  DESK,
  DOOR,
  KEYBOARD,
  MODEL_BOUNDS,
  MUG,
  NIGHTSTAND,
  NIGHTSTAND_PLACEMENT,
  PICTURE,
  PLANT,
  RIGHT_CURTAIN_DZ,
  ROOM,
  RUG,
  SCREEN,
  SILHOUETTE_HEIGHTS,
  SILHOUETTE_SPOTS,
  SILL_FRONT_Z,
  SILL_OVERHANG,
  SUN_DIRECTION,
  WINDOW,
  YES_PLAQUES,
  bedroomTriangleEstimate,
  clockHandDeg,
  clockHandTurnRad,
  placedFootprint,
  secondHandDeg,
  sunPatchQuads,
} from "@/game/sunrise/bedroomLayout";
import { beamDustPositions, curtainFoldZ, sunbeamCards, wispCloud } from "@/game/sunrise/SunriseEnding";
import { ROOM_PROP_TRIANGLE_BUDGET } from "@/game/rooms/roomGeometry";

const MIN_WALKWAY_M = 1.1;
const VIEWPOINTS = [
  ["dim", BEDROOM_DIM_VIEWPOINT],
  ["lit", BEDROOM_LIT_VIEWPOINT],
  ["computer", COMPUTER_VIEWPOINT],
] as const;

// ── glTF data (the real models on disk) ────────────────────────────

interface GltfNode {
  name: string;
  mesh?: number;
  rotation?: [number, number, number, number];
}
interface Gltf {
  nodes: GltfNode[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min?: number[]; max?: number[] }[];
}

function readGltf(id: string): Gltf {
  return JSON.parse(readFileSync(join(process.cwd(), "public", "models", id, `${id}_1k.gltf`), "utf8")) as Gltf;
}

/** Bounding box of a node's mesh, in the node's own frame. */
function meshBounds(g: Gltf, node: GltfNode): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of g.meshes[node.mesh ?? 0].primitives) {
    const a = g.accessors[p.attributes.POSITION];
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], a.min?.[k] ?? Infinity);
      max[k] = Math.max(max[k], a.max?.[k] ?? -Infinity);
    }
  }
  return { min, max };
}

const overlaps = (a: WalkObstacle, b: WalkObstacle) =>
  a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;

// ── Furniture ──────────────────────────────────────────────────────

describe("the furniture", () => {
  it("uses the real models' measured footprints", () => {
    const cases: [keyof typeof MODEL_BOUNDS, string][] = [
      ["bed", "GothicBed_01"],
      ["nightstand", "ClassicNightstand_01"],
      ["armchair", "ArmChair_01"],
    ];
    for (const [key, id] of cases) {
      const g = readGltf(id);
      const { min, max } = meshBounds(g, g.nodes[0]);
      const b = MODEL_BOUNDS[key];
      expect(b.minX, key).toBeCloseTo(min[0], 2);
      expect(b.maxX, key).toBeCloseTo(max[0], 2);
      expect(b.minZ, key).toBeCloseTo(min[2], 2);
      expect(b.maxZ, key).toBeCloseTo(max[2], 2);
      expect(b.height, key).toBeCloseTo(max[1], 2);
    }
  });

  it("keeps every obstacle inside the room and apart from the others", () => {
    for (const box of BEDROOM_OBSTACLES) {
      expect(box.minX).toBeGreaterThanOrEqual(-ROOM.halfWidth);
      expect(box.maxX).toBeLessThanOrEqual(ROOM.halfWidth);
      expect(box.minZ).toBeGreaterThanOrEqual(ROOM.backZ);
      expect(box.maxZ).toBeLessThanOrEqual(ROOM.frontZ);
    }
    for (let i = 0; i < BEDROOM_OBSTACLES.length; i++) {
      for (let j = i + 1; j < BEDROOM_OBSTACLES.length; j++) {
        expect(overlaps(BEDROOM_OBSTACLES[i], BEDROOM_OBSTACLES[j]), `${i} / ${j}`).toBe(false);
      }
    }
  });

  it("puts the bed against the left wall, head at the back, and the nightstand beside its head", () => {
    const bed = placedFootprint(MODEL_BOUNDS.bed, BED_PLACEMENT);
    expect(bed.minX - -ROOM.halfWidth).toBeLessThan(0.05);
    expect(bed.minZ - ROOM.backZ).toBeLessThan(0.05);
    const stand = placedFootprint(MODEL_BOUNDS.nightstand, NIGHTSTAND_PLACEMENT);
    expect(stand.minX).toBeGreaterThan(bed.maxX);
    expect(stand.minX - bed.maxX).toBeLessThan(0.1);
    expect(stand.minZ - ROOM.backZ).toBeLessThan(0.05);
    expect(BEDROOM_OBSTACLES).toContainEqual(bed);
    expect(BEDROOM_OBSTACLES).toContainEqual(stand);
  });

  it("hangs the picture above the bed head, clear of the headboard", () => {
    expect(PICTURE[0]).toBeCloseTo(BED.centre[0], 5);
    expect(PICTURE[1] - 0.232).toBeGreaterThan(MODEL_BOUNDS.bed.height);
    expect(PICTURE[1] + 0.232).toBeLessThan(ROOM.height - 0.1);
  });

  it("leaves walkways of at least 1.1 m to the window, the desk and the door", () => {
    const stand = placedFootprint(MODEL_BOUNDS.nightstand, NIGHTSTAND_PLACEMENT);
    const bed = placedFootprint(MODEL_BOUNDS.bed, BED_PLACEMENT);
    const deskLeft = DESK.centre[0] - DESK.size[0] / 2;
    const chair = placedFootprint(MODEL_BOUNDS.armchair, ARMCHAIR_PLACEMENT);
    // Between the nightstand and the desk: the way to the window.
    expect(deskLeft - stand.maxX).toBeGreaterThanOrEqual(MIN_WALKWAY_M);
    // Between the bed and the desk / the right wall: the middle of the room.
    expect(deskLeft - bed.maxX).toBeGreaterThanOrEqual(MIN_WALKWAY_M);
    // Between the foot of the bed and the armchair.
    expect(chair.minZ - bed.maxZ).toBeGreaterThanOrEqual(MIN_WALKWAY_M);
    // The door is reachable: nothing stands in front of it.
    const doorFront: WalkObstacle = {
      minX: DOOR.centreX - DOOR.width / 2,
      maxX: DOOR.centreX + DOOR.width / 2,
      minZ: ROOM.frontZ - MIN_WALKWAY_M,
      maxZ: ROOM.frontZ,
    };
    for (const box of BEDROOM_OBSTACLES) expect(overlaps(box, doorFront)).toBe(false);
    // The plant stands in the corner beside the door, not in front of it.
    expect(PLANT[0]).toBeGreaterThan(doorFront.maxX);
    expect(PLANT[2]).toBeGreaterThan(ROOM.frontZ - 0.5);
  });

  it("lets the player walk from the waking spot to the window, the desk and the door", () => {
    // Flood-fill a 5 cm grid of the walkable box, without entering any
    // obstacle grown by the body radius (camera/walk.ts insideObstacle).
    const bounds = WALK_BOUNDS.bedroom!;
    const step = 0.05;
    const nx = Math.floor((bounds.maxX - bounds.minX) / step) + 1;
    const nz = Math.floor((bounds.maxZ - bounds.minZ) / step) + 1;
    const free = (i: number, k: number) => {
      const x = bounds.minX + i * step;
      const z = bounds.minZ + k * step;
      return !BEDROOM_OBSTACLES.some((b) => insideObstacle(x, z, b));
    };
    const cell = (x: number, z: number): [number, number] => [
      Math.round((x - bounds.minX) / step),
      Math.round((z - bounds.minZ) / step),
    ];
    const seen = new Set<number>();
    const [si, sk] = cell(BEDROOM_DIM_VIEWPOINT.position[0], BEDROOM_DIM_VIEWPOINT.position[2]);
    expect(free(si, sk)).toBe(true);
    const queue: [number, number][] = [[si, sk]];
    seen.add(sk * nx + si);
    while (queue.length > 0) {
      const [i, k] = queue.pop()!;
      for (const [di, dk] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const a = i + di;
        const b = k + dk;
        if (a < 0 || b < 0 || a >= nx || b >= nz || seen.has(b * nx + a) || !free(a, b)) continue;
        seen.add(b * nx + a);
        queue.push([a, b]);
      }
    }
    const reached = (x: number, z: number) => {
      const [i, k] = cell(x, z);
      return seen.has(k * nx + i);
    };
    expect(reached(WINDOW.centre[0], bounds.minZ + 0.05), "in front of the window").toBe(true);
    expect(reached(COMPUTER_VIEWPOINT.position[0], COMPUTER_VIEWPOINT.position[2]), "at the desk").toBe(true);
    expect(reached(BEDROOM_LIT_VIEWPOINT.position[0], BEDROOM_LIT_VIEWPOINT.position[2]), "lit view").toBe(true);
    expect(reached(DOOR.centreX, bounds.maxZ - 0.05), "at the door").toBe(true);
  });
});

describe("bedroom viewpoints", () => {
  it.each(VIEWPOINTS)("the %s viewpoint (and walk spawn) is inside the walk box and clear of the furniture", (_n, vp) => {
    const b = WALK_BOUNDS.bedroom!;
    const [x, , z] = vp.position;
    expect(x).toBeGreaterThanOrEqual(b.minX);
    expect(x).toBeLessThanOrEqual(b.maxX);
    expect(z).toBeGreaterThanOrEqual(b.minZ);
    expect(z).toBeLessThanOrEqual(b.maxZ);
    for (const box of BEDROOM_OBSTACLES) expect(insideObstacle(x, z, box, BODY_RADIUS_M)).toBe(false);
  });

  it("puts the computer viewpoint in front of the monitor, about 0.8 m away", () => {
    const [x, y, z] = COMPUTER_VIEWPOINT.position;
    const d = Math.hypot(x - SCREEN.centre[0], y - SCREEN.centre[1], z - SCREEN.centre[2]);
    expect(d).toBeGreaterThan(0.6);
    expect(d).toBeLessThan(1.0);
    expect(Math.abs(x - SCREEN.centre[0])).toBeLessThan(0.1);
  });
});

// ── The desk, the computer and the mug ─────────────────────────────

describe("the desk", () => {
  const minX = DESK.centre[0] - DESK.size[0] / 2;
  const maxX = DESK.centre[0] + DESK.size[0] / 2;
  const minZ = DESK.centre[2] - DESK.size[2] / 2;
  const maxZ = DESK.centre[2] + DESK.size[2] / 2;
  const onDesk = (x: number, z: number, margin = 0.04) =>
    x > minX + margin && x < maxX - margin && z > minZ + margin && z < maxZ - margin;

  it("stands against the back wall, right of the window, as one of the obstacles", () => {
    expect(minZ - ROOM.backZ).toBeLessThan(0.05);
    expect(minX).toBeGreaterThan(WINDOW.centre[0] + WINDOW.width / 2);
    expect(BEDROOM_OBSTACLES).toContainEqual({ minX, maxX, minZ, maxZ });
  });

  it("carries the monitor, the keyboard and the mug on its top", () => {
    expect(onDesk(SCREEN.centre[0], SCREEN.centre[2])).toBe(true);
    expect(SCREEN.centre[1] - SCREEN.height / 2).toBeGreaterThan(DESK.size[1] + 0.1);
    expect(onDesk(KEYBOARD[0], KEYBOARD[2])).toBe(true);
    expect(KEYBOARD[1]).toBe(DESK.size[1]);
    expect(onDesk(MUG[0], MUG[2], 0.05)).toBe(true);
    expect(MUG[1]).toBe(DESK.size[1]);
    expect(KEYBOARD[2]).toBeGreaterThan(SCREEN.centre[2]);
  });

  it("keeps both [YES] plaques on the screen", () => {
    for (const [dx, dy] of YES_PLAQUES.offsets) {
      expect(Math.abs(dx) + YES_PLAQUES.width / 2).toBeLessThan(SCREEN.width / 2);
      expect(Math.abs(dy) + YES_PLAQUES.height / 2).toBeLessThan(SCREEN.height / 2);
    }
  });
});

// ── Curtains ───────────────────────────────────────────────────────

describe("the curtains", () => {
  const winL = WINDOW.centre[0] - WINDOW.width / 2;
  const winR = WINDOW.centre[0] + WINDOW.width / 2;
  const half = CURTAINS.width / 2;
  const openHalf = half * CURTAINS.openScale;
  const leftOpen = WINDOW.centre[0] + CURTAINS.openOffset;
  const rightOpen = WINDOW.centre[0] - CURTAINS.openOffset;

  it("cover the whole window when closed, meeting with an overlap", () => {
    const leftClosed = WINDOW.centre[0] + CURTAINS.closedOffset;
    const rightClosed = WINDOW.centre[0] - CURTAINS.closedOffset;
    expect(leftClosed - half).toBeLessThan(winL);
    expect(rightClosed + half).toBeGreaterThan(winR);
    expect(leftClosed + half).toBeGreaterThan(rightClosed - half);
    expect(CURTAINS.top).toBeGreaterThan(WINDOW.centre[1] + WINDOW.height / 2);
    expect(CURTAINS.bottom).toBeLessThan(WINDOW.centre[1] - WINDOW.height / 2);
    expect(CURTAINS.top).toBeLessThan(ROOM.height);
  });

  it("uncover the whole window when open, clear of the sill", () => {
    expect(leftOpen + openHalf).toBeLessThan(winL);
    expect(rightOpen - openHalf).toBeGreaterThan(winR);
    expect(leftOpen + openHalf).toBeLessThan(winL - SILL_OVERHANG);
    expect(rightOpen - openHalf).toBeGreaterThan(winR + SILL_OVERHANG);
  });

  it("fold within ±CURTAIN_FOLD_DEPTH, and never cut through the sill or each other", () => {
    let deepest = 0;
    for (let u = 0; u <= 1; u += 1 / 72) {
      for (const v of [0, 0.5, 1]) deepest = Math.max(deepest, Math.abs(curtainFoldZ(u, v)));
    }
    expect(deepest).toBeLessThanOrEqual(CURTAIN_FOLD_DEPTH + 1e-9);
    expect(deepest).toBeGreaterThan(CURTAIN_FOLD_DEPTH * 0.5);
    // Closed, the folds stay in front of the sill.
    expect(CURTAINS.z - CURTAIN_FOLD_DEPTH).toBeGreaterThan(SILL_FRONT_Z);
    // Where they overlap, the two curtains' folds never meet.
    expect(RIGHT_CURTAIN_DZ).toBeGreaterThan(2 * CURTAIN_FOLD_DEPTH);
  });

  it("bunched open, stay clear of the clock on the nightstand and of the desk", () => {
    const deepFold = CURTAIN_FOLD_DEPTH * CURTAIN_OPEN_FOLD_SCALE;
    // The clock (depth -0.024 … 0.043 in its frame) is in front of the bunched left curtain.
    const clockBackZ = CLOCK_PLACEMENT.position[2] - 0.05;
    expect(CURTAINS.z + deepFold).toBeLessThan(clockBackZ);
    // Over the nightstand top, the curtain's hem stays above it.
    expect(CURTAINS.bottom).toBeGreaterThan(NIGHTSTAND.size[1]);
    // The bunched right curtain ends before the desk.
    expect(rightOpen + openHalf).toBeLessThan(DESK.centre[0] - DESK.size[0] / 2);
  });
});

// ── Sunlight ───────────────────────────────────────────────────────

describe("the sunlight", () => {
  it("lands as a patch on the floor in the open middle of the room, mostly on the rug", () => {
    const quads = sunPatchQuads();
    expect(quads).toHaveLength(4);
    let onRug = 0;
    let corners = 0;
    for (const quad of quads) {
      for (const [x, y, z] of quad) {
        expect(y).toBe(0);
        expect(Math.abs(x)).toBeLessThan(ROOM.halfWidth);
        expect(z).toBeGreaterThan(ROOM.backZ);
        expect(z).toBeLessThan(BEDROOM_DIM_VIEWPOINT.position[2]);
        corners++;
        if (Math.abs(x - RUG.centre[0]) <= RUG.size[0] / 2 + 0.15 && Math.abs(z - RUG.centre[2]) <= RUG.size[1] / 2 + 0.15) {
          onRug++;
        }
      }
    }
    expect(onRug / corners).toBeGreaterThanOrEqual(0.75);
  });

  it("draws each beam as two cards running along the sunlight, from a pane to the floor", () => {
    const cards = sunbeamCards();
    expect(cards).toHaveLength(8);
    const sun = new Vector3(...SUN_DIRECTION);
    for (const card of cards) {
      const q = new Quaternion(...card.quaternion);
      const along = new Vector3(0, 1, 0).applyQuaternion(q);
      const normal = new Vector3(0, 0, 1).applyQuaternion(q);
      expect(along.dot(sun)).toBeCloseTo(1, 6);
      expect(normal.dot(sun)).toBeCloseTo(0, 6);
      expect(normal.dot(new Vector3(...card.normal))).toBeCloseTo(1, 6);
      const start = new Vector3(...card.position).addScaledVector(sun, -card.length / 2);
      const end = new Vector3(...card.position).addScaledVector(sun, card.length / 2);
      // Starts in the window opening, ends at the floor.
      expect(start.z).toBeCloseTo(ROOM.backZ, 5);
      expect(start.y).toBeGreaterThan(WINDOW.centre[1] - WINDOW.height / 2);
      expect(start.y).toBeLessThan(WINDOW.centre[1] + WINDOW.height / 2);
      expect(end.y).toBeLessThan(0.05);
      expect(end.y).toBeGreaterThan(-0.15);
      expect(card.width).toBeGreaterThan(0.2);
    }
  });

  it("floats the dust inside the room, between the floor and the window top", () => {
    const dust = beamDustPositions(140);
    expect(dust).toHaveLength(140 * 3);
    for (let i = 0; i < 140; i++) {
      const [x, y, z] = [dust[i * 3], dust[i * 3 + 1], dust[i * 3 + 2]];
      expect(Math.abs(x)).toBeLessThan(ROOM.halfWidth);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(WINDOW.centre[1] + WINDOW.height / 2);
      expect(z).toBeGreaterThan(ROOM.backZ);
      expect(z).toBeLessThan(ROOM.frontZ);
    }
    expect(beamDustPositions(140)).toEqual(dust);
  });
});

// ── The presences ──────────────────────────────────────────────────

describe("the faint presences", () => {
  it("have one height per spot, and every spot is inside the room", () => {
    expect(SILHOUETTE_HEIGHTS).toHaveLength(SILHOUETTE_SPOTS.length);
    SILHOUETTE_SPOTS.forEach(([x, y, z], i) => {
      const h = SILHOUETTE_HEIGHTS[i];
      expect(Math.abs(x) + 0.3 * h).toBeLessThan(ROOM.halfWidth);
      expect(y - h / 2).toBeGreaterThan(0);
      expect(y + h / 2).toBeLessThan(ROOM.height);
      expect(z).toBeGreaterThan(ROOM.backZ);
    });
  });

  it("are soft smoke columns no wider than 0.6 × their height, the same every visit", () => {
    for (const h of SILHOUETTE_HEIGHTS) {
      const cloud = wispCloud(h, 30, 7);
      for (let i = 0; i < 30; i++) {
        const x = cloud.positions[i * 3];
        const y = cloud.positions[i * 3 + 1];
        const z = cloud.positions[i * 3 + 2];
        expect(Math.hypot(x, z)).toBeLessThanOrEqual(0.3 * h + 1e-9);
        expect(Math.abs(y)).toBeLessThanOrEqual(h / 2 + 1e-9);
        expect(cloud.sizes[i]).toBeGreaterThan(0);
        expect(cloud.sizes[i]).toBeLessThan(h);
      }
      expect(wispCloud(h, 30, 7)).toEqual(cloud);
    }
  });
});

// ── The alarm clock ────────────────────────────────────────────────

describe("the alarm clock", () => {
  it("sits on the nightstand and faces the waking viewpoint", () => {
    expect(CLOCK_PLACEMENT.position[1]).toBe(MODEL_BOUNDS.nightstand.height);
    const stand = placedFootprint(MODEL_BOUNDS.nightstand, NIGHTSTAND_PLACEMENT);
    expect(CLOCK_FACE[0]).toBeGreaterThan(stand.minX);
    expect(CLOCK_FACE[0]).toBeLessThan(stand.maxX);
    expect(CLOCK_FACE[2]).toBeLessThan(stand.maxZ);
    const want = Math.atan2(
      BEDROOM_DIM_VIEWPOINT.position[0] - CLOCK_PLACEMENT.position[0],
      BEDROOM_DIM_VIEWPOINT.position[2] - CLOCK_PLACEMENT.position[2],
    );
    expect(Math.abs(CLOCK_PLACEMENT.yaw - want)).toBeLessThan(0.05);
  });

  it("knows where the model's hands point, from the glTF node data, and that the dial faces +z", () => {
    const g = readGltf("alarm_clock_01");
    const hands: [keyof typeof CLOCK_HAND_BASE_DEG, string][] = [
      ["hour", "houd_hand"],
      ["minute", "minute_hand"],
      ["second", "second_hand"],
    ];
    for (const [key, name] of hands) {
      const node = g.nodes.find((n) => n.name === name)!;
      expect(node, name).toBeDefined();
      const { min, max } = meshBounds(g, node);
      const extent = [0, 1, 2].map((k) => Math.max(Math.abs(min[k]), Math.abs(max[k])));
      const spans = [0, 1, 2].map((k) => max[k] - min[k]);
      // The long axis points from the pivot to the tip; the flat axis is the dial normal.
      const longK = extent.indexOf(Math.max(...extent));
      const flatK = spans.indexOf(Math.min(...spans));
      const local = [0, 0, 0];
      local[longK] = Math.abs(max[longK]) > Math.abs(min[longK]) ? 1 : -1;
      const normal = [0, 0, 0];
      normal[flatK] = 1;
      const q = new Quaternion(...node.rotation!);
      const dir = new Vector3(...local).applyQuaternion(q);
      const face = new Vector3(...normal).applyQuaternion(q);
      expect(Math.abs(face.z), name).toBeCloseTo(1, 3);
      const deg = ((Math.atan2(dir.x, dir.y) * 180) / Math.PI + 360) % 360;
      expect(deg, name).toBeCloseTo(CLOCK_HAND_BASE_DEG[key], 0);
    }
  });

  it("shows 6:42 on waking, turning each hand clockwise about the dial", () => {
    const want = clockHandDeg(CLOCK_TIME.hours, CLOCK_TIME.minutes, CLOCK_TIME.seconds);
    expect(want).toEqual({ hour: 201, minute: 252, second: 102 });
    expect(clockHandTurnRad(10, 10)).toBeCloseTo(0, 12);
    // Clockwise seen from the front (+z) is a negative turn about +z.
    expect(clockHandTurnRad(0, 90)).toBeCloseTo(-Math.PI / 2, 10);
    const base = new Vector3(Math.sin((CLOCK_HAND_BASE_DEG.minute * Math.PI) / 180), Math.cos((CLOCK_HAND_BASE_DEG.minute * Math.PI) / 180), 0);
    const turned = base.applyAxisAngle(new Vector3(0, 0, 1), clockHandTurnRad(CLOCK_HAND_BASE_DEG.minute, want.minute));
    const deg = ((Math.atan2(turned.x, turned.y) * 180) / Math.PI + 360) % 360;
    expect(deg).toBeCloseTo(want.minute, 6);
  });

  it("ticks the second hand once a whole second, wrapping at a minute", () => {
    expect(secondHandDeg(0)).toBe(102);
    expect(secondHandDeg(0.99)).toBe(102);
    expect(secondHandDeg(1)).toBe(108);
    expect(secondHandDeg(43)).toBe(0);
    expect(secondHandDeg(60)).toBe(102);
    expect(secondHandDeg(Number.NaN)).toBe(102);
    expect(secondHandDeg(-5)).toBe(102);
  });
});

// ── Triangle budget ────────────────────────────────────────────────

describe("the triangle budget", () => {
  it("counts every model copy plus the procedural meshes, under the 60,000 room-prop budget", () => {
    const models = BEDROOM_MODELS.reduce((sum, m) => sum + MODEL_TRIANGLES[m.id] * m.copies, 0);
    expect(bedroomTriangleEstimate()).toBe(models + BEDROOM_PROCEDURAL_TRIANGLES);
    expect(BEDROOM_TRIANGLE_BUDGET).toBe(ROOM_PROP_TRIANGLE_BUDGET);
    expect(bedroomTriangleEstimate()).toBeLessThanOrEqual(BEDROOM_TRIANGLE_BUDGET);
  });

  it("never draws the 212,992-triangle candlestick or the full book set", () => {
    const ids = BEDROOM_MODELS.map((m) => m.id);
    expect(ids).not.toContain("wooden_candlestick");
    expect(ids).not.toContain("book_encyclopedia_set_01");
    expect(ids).toEqual(expect.arrayContaining(["GothicBed_01", "ClassicNightstand_01", "alarm_clock_01"]));
  });
});
