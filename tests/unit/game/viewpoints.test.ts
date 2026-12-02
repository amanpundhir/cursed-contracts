// Guided camera viewpoints and glide plans (fine-print-manor task 9.1,
// Requirements 9.1, 9.3, 22.3), plus the room encounter framing: from
// ROOM_VIEWPOINT the ghost's face, the boss parchment and every choice plaque
// are on screen at the game canvas's aspect.
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  ARRIVAL_VIEWPOINT,
  BEDROOM_DIM_VIEWPOINT,
  BEDROOM_LIT_VIEWPOINT,
  COMPUTER_VIEWPOINT,
  DEFAULT_FOV,
  EXIT_VIEWPOINT,
  GLIDE_MAX_SEC,
  HALLWAY_VIEWPOINT,
  ROOM_VIEWPOINT,
  planGlide,
  poseAt,
  poseOf,
  viewpointFor,
  type Viewpoint,
} from "@/game/camera/viewpoints";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import { ROOM_LAYOUT } from "@/game/rooms/costumes";
import {
  CLOCK_FACE,
  MUG,
  SCREEN,
  SILHOUETTE_SPOTS,
  WINDOW,
  YES_PLAQUES,
} from "@/game/sunrise/bedroomLayout";
import { initialState, type Beat, type PlaythroughState } from "@/game/state/playthrough";
import { getSample } from "@/lib/samples";

const ALL: readonly Viewpoint[] = [
  ARRIVAL_VIEWPOINT,
  HALLWAY_VIEWPOINT,
  ROOM_VIEWPOINT,
  EXIT_VIEWPOINT,
  BEDROOM_DIM_VIEWPOINT,
  BEDROOM_LIT_VIEWPOINT,
  COMPUTER_VIEWPOINT,
];

function at(beat: Beat, currentRoomIndex: number | null = null): PlaythroughState {
  return { ...initialState(getSample("hollow-pines").level), beat, currentRoomIndex };
}

describe("viewpointFor", () => {
  it("gives every beat its fixed viewpoint, and every room slot the room viewpoint", () => {
    expect(viewpointFor(at("arrival"))).toBe(ARRIVAL_VIEWPOINT);
    expect(viewpointFor(at("hallway"))).toBe(HALLWAY_VIEWPOINT);
    for (const i of [0, 1, 2, 3]) expect(viewpointFor(at("room", i))).toBe(ROOM_VIEWPOINT);
    expect(viewpointFor(at("exit"))).toBe(EXIT_VIEWPOINT);
    expect(viewpointFor(at("bedroomDim"))).toBe(BEDROOM_DIM_VIEWPOINT);
    expect(viewpointFor(at("bedroomLit"))).toBe(BEDROOM_LIT_VIEWPOINT);
    expect(viewpointFor(at("computer"))).toBe(COMPUTER_VIEWPOINT);
  });
});

describe("planGlide", () => {
  it("cuts on the first frame and under reduced motion", () => {
    const first = planGlide(null, ROOM_VIEWPOINT, false);
    expect(first.durationSec).toBe(0);
    expect(first.end).toEqual(poseOf(ROOM_VIEWPOINT));

    const origin = { viewpoint: HALLWAY_VIEWPOINT, pose: poseOf(HALLWAY_VIEWPOINT) };
    const reduced = planGlide(origin, ROOM_VIEWPOINT, true);
    expect(reduced.durationSec).toBe(0);
    expect(reduced.start).toEqual(poseOf(ROOM_VIEWPOINT));
  });

  it("enters a new space at its path start, and glides within a space from the current pose", () => {
    const intoRoom = planGlide(
      { viewpoint: HALLWAY_VIEWPOINT, pose: poseOf(HALLWAY_VIEWPOINT) },
      ROOM_VIEWPOINT,
      false,
    );
    expect(intoRoom.start.position).toEqual(ROOM_VIEWPOINT.entry?.position);
    expect(intoRoom.durationSec).toBeGreaterThan(0);
    // The room glide finishes before the ghost has risen (3 s).
    expect(intoRoom.durationSec).toBeLessThanOrEqual(3);

    const curtains = planGlide(
      { viewpoint: BEDROOM_DIM_VIEWPOINT, pose: poseOf(BEDROOM_DIM_VIEWPOINT) },
      BEDROOM_LIT_VIEWPOINT,
      false,
    );
    expect(curtains.start).toEqual(poseOf(BEDROOM_DIM_VIEWPOINT));
    expect(curtains.durationSec).toBeGreaterThan(0);
  });

  it("never plans a glide longer than 3 s, and ends exactly on the viewpoint", () => {
    expect(GLIDE_MAX_SEC).toBeLessThanOrEqual(3);
    for (const from of ALL) {
      for (const to of ALL) {
        const plan = planGlide({ viewpoint: from, pose: poseOf(from) }, to, false);
        expect(plan.durationSec).toBeLessThanOrEqual(GLIDE_MAX_SEC);
        expect(poseAt(plan, plan.durationSec)).toEqual(poseOf(to));
        expect(poseAt(plan, 0)).toEqual(plan.start);
      }
    }
  });
});

describe("sunrise bedroom framing (fov 60, game canvas aspect 1.85)", () => {
  function project(viewpoint: Viewpoint, p: readonly [number, number, number]): Vector3 {
    const camera = new PerspectiveCamera(DEFAULT_FOV, 1.85, 0.1, 100);
    camera.position.set(...viewpoint.position);
    camera.lookAt(...viewpoint.target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return new Vector3(...p).project(camera);
  }

  const [wx, wy, wz] = WINDOW.centre;
  const [sx, sy, sz] = SCREEN.centre;
  const screenCorners: Record<string, [number, number, number]> = {
    "screen top left": [sx - SCREEN.width / 2, sy + SCREEN.height / 2, sz],
    "screen bottom right": [sx + SCREEN.width / 2, sy - SCREEN.height / 2, sz],
  };
  const mugTop: [number, number, number] = [MUG[0], MUG[1] + 0.11, MUG[2]];

  const cases: [string, Viewpoint, Record<string, readonly [number, number, number]>][] = [
    [
      "dim",
      BEDROOM_DIM_VIEWPOINT,
      {
        "window top left": [wx - WINDOW.width / 2, wy + WINDOW.height / 2, wz],
        "window bottom right": [wx + WINDOW.width / 2, wy - WINDOW.height / 2, wz],
        "alarm clock": CLOCK_FACE,
        ...screenCorners,
        mug: mugTop,
        ...Object.fromEntries(SILHOUETTE_SPOTS.map((s, i) => [`silhouette ${i}`, s])),
      },
    ],
    ["lit", BEDROOM_LIT_VIEWPOINT, { window: WINDOW.centre, mug: mugTop, ...screenCorners }],
    [
      "computer",
      COMPUTER_VIEWPOINT,
      {
        ...screenCorners,
        ...Object.fromEntries(
          YES_PLAQUES.offsets.map(([dx, dy], i) => [`[YES] ${i + 1}`, [sx + dx, sy + dy, sz] as const]),
        ),
      },
    ],
  ];

  it.each(cases)("from the %s viewpoint, everything to see or click is on screen", (_name, viewpoint, points) => {
    for (const [label, p] of Object.entries(points)) {
      const ndc = project(viewpoint, p);
      expect(Math.abs(ndc.x), label).toBeLessThan(0.92);
      expect(Math.abs(ndc.y), label).toBeLessThan(0.92);
      expect(ndc.z, label).toBeLessThan(1);
    }
  });

  it("brings the Approve_Screen close: the monitor fills a good part of the computer view", () => {
    const a = project(COMPUTER_VIEWPOINT, screenCorners["screen top left"]);
    const b = project(COMPUTER_VIEWPOINT, screenCorners["screen bottom right"]);
    expect(b.x - a.x).toBeGreaterThan(0.6); // more than 30 % of the canvas width
  });
});

describe("room encounter framing (fov 60, game canvas aspect 1.85)", () => {
  const camera = new PerspectiveCamera(DEFAULT_FOV, 1.85, 0.1, 100);
  camera.position.set(...ROOM_VIEWPOINT.position);
  camera.lookAt(...ROOM_VIEWPOINT.target);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const [gx, , gz] = ROOM_LAYOUT.ghostSpot;
  const hover = GHOST_SHAPE.hoverHeight;
  const [px, py, pz] = ROOM_LAYOUT.parchmentSpot;
  // Encounter.tsx plaques: centre y 0.8, 1.3 m in front of the ghost, 0.8 × 0.3 m,
  // hover scale 1.08; the widest menu (3 rewrites + Back) has centres at ±1.35.
  const plaqueZ = gz + 1.3;
  const plaqueHalfW = 0.4 * 1.08;
  const points: Record<string, [number, number, number]> = {
    "ghost mouth": [gx + GHOST_SHAPE.mouth[0], hover + GHOST_SHAPE.mouth[1], gz + GHOST_SHAPE.mouth[2]],
    "ghost head top (with bob)": [gx, hover + GHOST_SHAPE.height + 0.05, gz],
    "ghost hem": [gx, hover, gz],
    "parchment top left": [px - 0.75, py + 0.475, pz],
    "parchment bottom right": [px + 0.75, py - 0.475, pz],
    "widest menu, left plaque": [-1.35 - plaqueHalfW, 0.8 - 0.16, plaqueZ],
    "widest menu, right plaque": [1.35 + plaqueHalfW, 0.8 - 0.16, plaqueZ],
    "main menu, Banish it": [-0.9 - plaqueHalfW, 0.8 + 0.16, plaqueZ],
    "main menu, Let it be": [0.9 + plaqueHalfW, 0.8 - 0.16, plaqueZ],
  };

  it.each(Object.entries(points))("%s is on screen with a margin", (_name, p) => {
    const ndc = new Vector3(...p).project(camera);
    expect(Math.abs(ndc.x)).toBeLessThan(0.9);
    expect(Math.abs(ndc.y)).toBeLessThan(0.9);
    expect(ndc.z).toBeLessThan(1); // in front of the camera
  });

  it("stands about 3 m from the ghost's mouth, so the fangs read clearly", () => {
    const mouth = new Vector3(...points["ghost mouth"]);
    const d = mouth.distanceTo(new Vector3(...ROOM_VIEWPOINT.position));
    expect(d).toBeGreaterThan(2.5);
    expect(d).toBeLessThan(3.2);
  });
});
