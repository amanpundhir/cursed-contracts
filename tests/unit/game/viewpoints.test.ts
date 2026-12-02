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
import { PARCHMENT_SIZE, ROOM_LAYOUT } from "@/game/rooms/costumes";
import { PLAQUE_COLUMN, PLAQUE_HEIGHT, PLAQUE_HOVER_SCALE, PLAQUE_WIDTH, plaqueCentre, rewriteMenuSlots } from "@/game/ghost/encounterLayout";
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

  it("looks at the monitor from in front of it, so the screen faces the camera", () => {
    for (const vp of [BEDROOM_DIM_VIEWPOINT, BEDROOM_LIT_VIEWPOINT, COMPUTER_VIEWPOINT]) {
      expect(vp.position[2]).toBeGreaterThan(sz + 0.5);
    }
  });

  it("keeps the window and the [YES] plaques on screen on a narrower 16:10 canvas too", () => {
    const camera = (vp: Viewpoint) => {
      const c = new PerspectiveCamera(DEFAULT_FOV, 1.6, 0.1, 100);
      c.position.set(...vp.position);
      c.lookAt(...vp.target);
      c.updateMatrixWorld();
      return c;
    };
    const dim = camera(BEDROOM_DIM_VIEWPOINT);
    for (const p of [
      [wx - WINDOW.width / 2, wy + WINDOW.height / 2, wz],
      [wx + WINDOW.width / 2, wy - WINDOW.height / 2, wz],
      CLOCK_FACE,
    ] as const) {
      const ndc = new Vector3(...p).project(dim);
      expect(Math.abs(ndc.x)).toBeLessThan(0.92);
      expect(Math.abs(ndc.y)).toBeLessThan(0.92);
    }
    const desk = camera(COMPUTER_VIEWPOINT);
    for (const [dx, dy] of YES_PLAQUES.offsets) {
      const ndc = new Vector3(sx + dx, sy + dy, sz).project(desk);
      expect(Math.abs(ndc.x)).toBeLessThan(0.92);
      expect(Math.abs(ndc.y)).toBeLessThan(0.92);
    }
  });
});

describe("room encounter framing (fov 60, game canvas aspects 1.42 � 1.85)", () => {
  const [gx, , gz] = ROOM_LAYOUT.ghostSpot;
  const hover = GHOST_SHAPE.hoverHeight;
  const [px, py, pz] = ROOM_LAYOUT.parchmentSpot;
  const halfW = (PLAQUE_WIDTH / 2) * PLAQUE_HOVER_SCALE;
  const halfH = (PLAQUE_HEIGHT / 2) * PLAQUE_HOVER_SCALE;
  const plaqueCorners = (n: number) =>
    Array.from({ length: n }, (_, i) => plaqueCentre(i, n)).flatMap(([x, y, z]) => [
      [x - halfW, y + halfH, z] as const,
      [x + halfW, y - halfH, z] as const,
    ]);

  function project(aspect: number) {
    const camera = new PerspectiveCamera(DEFAULT_FOV, aspect, 0.05, 100);
    camera.position.set(...ROOM_VIEWPOINT.position);
    camera.lookAt(...ROOM_VIEWPOINT.target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    return (p: readonly [number, number, number]) => new Vector3(...p).project(camera);
  }

  it.each([1.42, 1.6, 1.85])("at aspect %s, the whole wraith, the whole parchment and every plaque are on screen", (aspect) => {
    const ndc = project(aspect);
    const onScreen = (name: string, p: readonly [number, number, number], margin = 0.95) => {
      const v = ndc(p);
      expect(Math.abs(v.x), `${name} x`).toBeLessThan(margin);
      expect(Math.abs(v.y), `${name} y`).toBeLessThan(margin);
      expect(v.z, `${name} in front`).toBeLessThan(1);
    };
    onScreen("crown (with bob)", [gx, hover + GHOST_SHAPE.height + 0.05, gz]);
    onScreen("hem", [gx, hover, gz + GHOST_SHAPE.hemRadius * 0.3]);
    onScreen("eyes", [gx, hover + GHOST_SHAPE.eyeY, gz + GHOST_SHAPE.faceZ]);
    const pw = PARCHMENT_SIZE.width / 2;
    const ph = PARCHMENT_SIZE.height / 2;
    for (const [dx, dy] of [
      [-pw, ph],
      [pw, ph],
      [-pw, -ph],
      [pw, -ph],
    ]) {
      onScreen(`parchment corner ${dx > 0 ? "right" : "left"} ${dy > 0 ? "top" : "bottom"}`, [px + dx, py + dy, pz], 0.9);
    }
    for (const n of [2, 4]) plaqueCorners(n).forEach((p, i) => onScreen(`plaque ${n}-menu corner ${i}`, p, 0.9));
  });

  it("keeps every plaque and the parchment above the bottom HUD band (screen y = -0.25)", () => {
    for (const aspect of [1.42, 1.85]) {
      const ndc = project(aspect);
      for (const n of [2, 4]) {
        for (const p of plaqueCorners(n)) expect(ndc(p).y).toBeGreaterThan(-0.25);
      }
      expect(ndc([px, py - PARCHMENT_SIZE.height / 2, pz]).y).toBeGreaterThan(-0.25);
    }
  });

  it("keeps the larger rewrite plaques on screen, above the HUD band and left of the wraith's face", () => {
    for (const aspect of [1.42, 1.6, 1.85]) {
      const ndc = project(aspect);
      const face = ndc([gx, hover + GHOST_SHAPE.eyeY, gz]);
      for (const count of [2, 3]) {
        for (const slot of rewriteMenuSlots(count)) {
          const [x, y, z] = slot.centre;
          const w = (slot.width / 2) * PLAQUE_HOVER_SCALE;
          const h = (slot.height / 2) * PLAQUE_HOVER_SCALE;
          const topLeft = ndc([x - w, y + h, z]);
          const bottomRight = ndc([x + w, y - h, z]);
          expect(topLeft.x, `rewrite menu ${count} left at ${aspect}`).toBeGreaterThan(-0.9);
          expect(topLeft.y, `rewrite menu ${count} top at ${aspect}`).toBeLessThan(0.9);
          expect(bottomRight.y, `rewrite menu ${count} bottom at ${aspect}`).toBeGreaterThan(-0.25);
          expect(bottomRight.x, `rewrite menu ${count} right at ${aspect}`).toBeLessThan(face.x - 0.1);
        }
      }
    }
  });

  it("puts the parchment right of the wraith and the plaques left of it, neither covering its face", () => {
    const ndc = project(1.85);
    const face = ndc([gx, hover + GHOST_SHAPE.eyeY, gz]);
    const parchmentLeft = ndc([px - PARCHMENT_SIZE.width / 2, py, pz]);
    expect(parchmentLeft.x).toBeGreaterThan(face.x + 0.1);
    for (const p of plaqueCorners(4)) if (p[0] > PLAQUE_COLUMN[0]) expect(ndc(p).x).toBeLessThan(face.x - 0.1);
  });

  it("stands about 4.5 m from the wraith, so the furniture can frame it", () => {
    const eyes = new Vector3(gx, hover + GHOST_SHAPE.eyeY, gz);
    const d = eyes.distanceTo(new Vector3(...ROOM_VIEWPOINT.position));
    expect(d).toBeGreaterThan(4);
    expect(d).toBeLessThan(5);
  });
});