// The sunrise bedroom's layout, in the "bedroom" camera space (Requirement
// 19.1). Pure data and small maths: no React, no Three.js. SunriseEnding.tsx
// builds the room from these numbers; tests/unit/game/bedroomLayout.test.ts
// checks the furniture fits and leaves walkways, and
// tests/unit/game/viewpoints.test.ts checks that the sunrise viewpoints frame
// the things the player has to see and click.
//
// Frame: origin on the floor at the middle of the room, +y up, the window
// wall at the back (z = ROOM.backZ), the door wall at the front (z =
// ROOM.frontZ). From the middle of the room, looking at the window:
//
//   back wall:   [gothic bed head + nightstand + clock]  [window + curtains]  [desk + monitor + mug]
//   left wall:   the bed (GothicBed_01) runs along it, head at the back; a framed picture above the head
//   floor:       a worn rug in the middle, where the morning sun lands
//   front:       an armchair (ArmChair_01) in the left corner, the door, a plant in the right corner
//
// The real CC0 models (Poly Haven, 1K) keep their real sizes. MODEL_BOUNDS
// holds each one's footprint in its own frame (measured from the glTF
// files), and `placedFootprint` turns a placement into the floor box the
// player walks around (camera/walk.ts, body radius 0.35 m).
//
// Metres throughout. Vec3 = [x, y, z]. Yaw is a rotation about +y in radians
// (three.js convention: yaw θ turns the model's +z towards (sin θ, 0, cos θ)).

import { MODEL_TRIANGLES, type ManorModelId } from "@/game/effects/assetIds";
import type { Vec3, WalkObstacle } from "@/game/rooms/costume";

/** Inside of the room. */
export const ROOM = {
  halfWidth: 2.5,
  backZ: -2.3,
  frontZ: 2.5,
  height: 2.7,
} as const;

/** Gap left between a piece of furniture and the wall it stands against. */
const WALL_GAP = 0.03;

// ── Models ─────────────────────────────────────────────────────────

/** A model's footprint in its own frame (yaw 0), and its height. */
export interface ModelBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

/**
 * Footprints of the models in the bedroom, from their 1K glTF files. The bed's
 * headboard (1.53 m) is at -z and its footboard at +z; the nightstand's
 * drawers and the armchair's seat face +z; the alarm clock's dial faces +z.
 */
export const MODEL_BOUNDS = {
  bed: { minX: -0.711, maxX: 0.782, minZ: -1.053, maxZ: 0.987, height: 1.534 },
  nightstand: { minX: -0.284, maxX: 0.284, minZ: -0.212, maxZ: 0.212, height: 0.7 },
  armchair: { minX: -0.424, maxX: 0.424, minZ: -0.417, maxZ: 0.348, height: 1.065 },
  clock: { minX: -0.066, maxX: 0.066, minZ: -0.024, maxZ: 0.038, height: 0.173 },
} as const satisfies Record<string, ModelBounds>;

/** Where a model stands: the position of its origin (on the floor) and its yaw. */
export interface Placement {
  position: Vec3;
  yaw: number;
}

/** The floor box (axis-aligned) covered by a model's footprint at a placement. */
export function placedFootprint(bounds: ModelBounds, placement: Placement): WalkObstacle {
  const c = Math.cos(placement.yaw);
  const s = Math.sin(placement.yaw);
  const xs: number[] = [];
  const zs: number[] = [];
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const z of [bounds.minZ, bounds.maxZ]) {
      xs.push(placement.position[0] + x * c + z * s);
      zs.push(placement.position[2] - x * s + z * c);
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

function centreOf(box: WalkObstacle): Vec3 {
  return [(box.minX + box.maxX) / 2, 0, (box.minZ + box.maxZ) / 2];
}

// ── Window and curtains ────────────────────────────────────────────

/** The window opening in the back wall (centre, size). */
export const WINDOW = {
  centre: [0.3, 1.5, ROOM.backZ] as Vec3,
  width: 1.2,
  height: 1.2,
} as const;

/** Height of the transom bar (the window is four panes: a mullion in the middle, a transom above centre). */
export const WINDOW_TRANSOM_Y = WINDOW.centre[1] + 0.1;

/** One pane of the window: its rectangle in the back wall plane. */
export interface WindowPane {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The four panes: bottom left, bottom right, top left, top right. */
export const WINDOW_PANES: readonly WindowPane[] = (() => {
  const [cx, cy] = WINDOW.centre;
  const left = cx - WINDOW.width / 2;
  const right = cx + WINDOW.width / 2;
  const bottom = cy - WINDOW.height / 2;
  const top = cy + WINDOW.height / 2;
  return [
    { minX: left, maxX: cx, minY: bottom, maxY: WINDOW_TRANSOM_Y },
    { minX: cx, maxX: right, minY: bottom, maxY: WINDOW_TRANSOM_Y },
    { minX: left, maxX: cx, minY: WINDOW_TRANSOM_Y, maxY: top },
    { minX: cx, maxX: right, minY: WINDOW_TRANSOM_Y, maxY: top },
  ];
})();

/**
 * The two heavy curtains. Closed, they meet in the middle of the window (a
 * little overlap) and hang wider and lower than the opening. Open, each is
 * bunched (scaled to `openScale` of its width) just outside the window edge.
 */
export const CURTAINS = {
  /**
   * z of the left curtain, in front of the back wall and clear of the window
   * sill (front at ROOM.backZ + 0.06) even with its folds at their deepest.
   * The right curtain hangs RIGHT_CURTAIN_DZ further in, so the two never
   * cut through each other where they overlap.
   */
  z: ROOM.backZ + 0.11,
  width: 0.72,
  top: 2.3,
  /** Above the nightstand top (0.70 m), so the bunched left curtain clears it. */
  bottom: 0.8,
  /** Centre x of the left curtain when closed, relative to the window centre (the right one is mirrored). */
  closedOffset: -0.33,
  /** Centre x of the left curtain when open, relative to the window centre. */
  openOffset: -0.86,
  openScale: 0.42,
} as const;

/** How much further into the room the right curtain hangs than the left one. */
export const RIGHT_CURTAIN_DZ = 0.065;
/** Depth of the curtains' folds (metres, peak to centre) when closed. */
export const CURTAIN_FOLD_DEPTH = 0.03;
/** How much deeper the folds get when a curtain is bunched open (a depth scale). */
export const CURTAIN_OPEN_FOLD_SCALE = 2.2;
/** The window sill's front edge (z): the closed curtains' folds stay in front of it. */
export const SILL_FRONT_Z = ROOM.backZ + 0.06;
/** How far the sill runs past each side of the window (the bunched-open curtains hang beyond it). */
export const SILL_OVERHANG = 0.08;

// ── Furniture ──────────────────────────────────────────────────────

/** GothicBed_01 against the left wall, head at the back. */
export const BED_PLACEMENT: Placement = {
  position: [
    -ROOM.halfWidth - MODEL_BOUNDS.bed.minX + WALL_GAP,
    0,
    ROOM.backZ - MODEL_BOUNDS.bed.minZ + WALL_GAP,
  ],
  yaw: 0,
};
const BED_BOX = placedFootprint(MODEL_BOUNDS.bed, BED_PLACEMENT);

/** The bed's footprint centre and size, and the top of the mattress. */
export const BED = {
  centre: centreOf(BED_BOX),
  width: BED_BOX.maxX - BED_BOX.minX,
  length: BED_BOX.maxZ - BED_BOX.minZ,
  /** Top of the mattress (the pillows rise to about 0.6 m). */
  top: 0.46,
} as const;

/** ClassicNightstand_01 beside the bed head, drawers to the room. */
export const NIGHTSTAND_PLACEMENT: Placement = {
  position: [BED_BOX.maxX + 0.05 + MODEL_BOUNDS.nightstand.maxX, 0, ROOM.backZ - MODEL_BOUNDS.nightstand.minZ + WALL_GAP],
  yaw: 0,
};
/** The nightstand's centre on the floor and its size [width, height, depth]. */
export const NIGHTSTAND = {
  centre: NIGHTSTAND_PLACEMENT.position,
  size: [
    MODEL_BOUNDS.nightstand.maxX - MODEL_BOUNDS.nightstand.minX,
    MODEL_BOUNDS.nightstand.height,
    MODEL_BOUNDS.nightstand.maxZ - MODEL_BOUNDS.nightstand.minZ,
  ] as Vec3,
} as const;

/**
 * alarm_clock_01 on the nightstand, turned to face the dim viewpoint
 * (BEDROOM_DIM_VIEWPOINT at x 0.15, z 0.9: atan2(0.15 + 0.56, 0.9 + 2.02)
 * ≈ 0.24), so its hands read from the first view. The model's dial faces +z.
 */
export const CLOCK_PLACEMENT: Placement = {
  position: [NIGHTSTAND.centre[0] + 0.05, NIGHTSTAND.size[1], NIGHTSTAND.centre[2] + 0.04],
  yaw: 0.24,
};
/** Centre of the dial in the clock model's frame (from the glTF: the hands turn about +z through it). */
export const CLOCK_DIAL_LOCAL: Vec3 = [0, 0.065, 0.043];
/** Centre of the alarm clock's face, in the room. */
export const CLOCK_FACE: Vec3 = [
  CLOCK_PLACEMENT.position[0] + Math.sin(CLOCK_PLACEMENT.yaw) * CLOCK_DIAL_LOCAL[2],
  CLOCK_PLACEMENT.position[1] + CLOCK_DIAL_LOCAL[1],
  CLOCK_PLACEMENT.position[2] + Math.cos(CLOCK_PLACEMENT.yaw) * CLOCK_DIAL_LOCAL[2],
];

/**
 * Where the clock model's own hands point, in degrees clockwise from 12 (seen
 * from the front). Worked out from the node quaternions in
 * public/models/alarm_clock_01/alarm_clock_01_1k.gltf: each hand node sits on
 * the dial axis (0, 0.0646, z) and the dial faces +z, so a hand turns by a
 * rotation about +z in the model's frame, premultiplied onto its node
 * quaternion. The model shows about 5:50 and 4 seconds.
 */
export const CLOCK_HAND_BASE_DEG = { hour: 158.6, minute: 299.2, second: 23.6 } as const;
/** The time the clock shows on waking: 6:42, the second hand starting at 17 s. */
export const CLOCK_TIME = { hours: 6, minutes: 42, seconds: 17 } as const;

/** Degrees clockwise from 12 for the hour, minute and second hands at a time. */
export function clockHandDeg(hours: number, minutes: number, seconds: number): { hour: number; minute: number; second: number } {
  const s = ((seconds % 60) + 60) % 60;
  const m = ((minutes % 60) + 60) % 60;
  return {
    hour: ((((hours % 12) + 12) % 12) + m / 60) * 30,
    minute: m * 6,
    second: s * 6,
  };
}

/**
 * The rotation about the dial axis (+z, radians) that turns a hand from where
 * the model has it (`baseDeg`) to `wantDeg`. Clockwise seen from the front is
 * a negative turn about +z.
 */
export function clockHandTurnRad(baseDeg: number, wantDeg: number): number {
  return (-(wantDeg - baseDeg) * Math.PI) / 180;
}

/**
 * Where the second hand points after the clock has run `clockSec` seconds: it
 * jumps once a whole second (a tick), starting at CLOCK_TIME.seconds.
 */
export function secondHandDeg(clockSec: number): number {
  const ticks = Number.isFinite(clockSec) ? Math.floor(Math.max(0, clockSec)) : 0;
  return ((CLOCK_TIME.seconds + ticks) % 60) * 6;
}

/** The desk against the back wall, right of the window (procedural, dark wood). centre is on the floor. */
export const DESK = {
  centre: [1.9, 0, ROOM.backZ + 0.01 + 0.6 / 2] as Vec3,
  size: [1.1, 0.76, 0.6] as Vec3,
} as const;

/** The monitor's screen (faces +z, towards the room). */
export const SCREEN = {
  centre: [1.92, 1.15, -2.06] as Vec3,
  width: 0.56,
  height: 0.35,
} as const;

/** The two "[YES]" plaques on the screen, relative to the screen centre (x, y), and their size. */
export const YES_PLAQUES = {
  offsets: [
    [-0.12, -0.07],
    [0.12, -0.07],
  ] as const,
  width: 0.19,
  height: 0.075,
} as const;

/** The keyboard on the desk (centre of its base), in front of the monitor. */
export const KEYBOARD: Vec3 = [SCREEN.centre[0], DESK.size[1], -1.86];

/** The coffee mug on the front-left corner of the desk (base centre). */
export const MUG: Vec3 = [1.52, DESK.size[1], -1.84];

/** ArmChair_01 in the front-left corner, turned towards the window. */
export const ARMCHAIR_PLACEMENT: Placement = {
  position: [-1.85, 0, 1.7],
  yaw: 2.48,
};

/** The plant pot in the front-right corner (base centre). */
export const PLANT: Vec3 = [2.2, 0, 2.2];
/** Radius of the plant pot's rim. */
export const PLANT_POT_RADIUS = 0.15;

/** fancy_picture_frame_01 on the back wall above the bed head (its front faces +z). */
export const PICTURE: Vec3 = [BED.centre[0], 1.98, ROOM.backZ + 0.003];

/** The worn rug in the middle of the floor (centre, size along x and z). */
export const RUG = {
  centre: [0.45, 0, -0.5] as Vec3,
  size: [1.9, 1.3] as const,
} as const;

/** The bedroom door in the front wall (centre x, width, height). */
export const DOOR = {
  centreX: 1.3,
  width: 0.85,
  height: 2.05,
} as const;

/**
 * Faint presences in the dim corners (decoration only, not tied to any
 * finding): soft smoky wisps that dissolve in the sunrise.
 */
export const SILHOUETTE_SPOTS: readonly Vec3[] = [
  [-2.05, 1.9, -1.85], // back-left corner, above the bed head
  [2.2, 2.0, -1.95], // back-right corner, above the desk
  [-1.5, 0.95, -1.1], // hovering just above the blanket
  [1.75, 0.32, -1.98], // pooled under the desk
];
/** Height of each wisp (metres), matching SILHOUETTE_SPOTS; its width is about 0.6 of this. */
export const SILHOUETTE_HEIGHTS: readonly number[] = [0.85, 0.8, 0.7, 0.36];

/** Furniture the player walks around (camera/walk.ts): the bed, the nightstand, the desk, the armchair and the plant. */
export const BEDROOM_OBSTACLES: readonly WalkObstacle[] = [
  BED_BOX,
  placedFootprint(MODEL_BOUNDS.nightstand, NIGHTSTAND_PLACEMENT),
  {
    minX: DESK.centre[0] - DESK.size[0] / 2,
    maxX: DESK.centre[0] + DESK.size[0] / 2,
    minZ: DESK.centre[2] - DESK.size[2] / 2,
    maxZ: DESK.centre[2] + DESK.size[2] / 2,
  },
  placedFootprint(MODEL_BOUNDS.armchair, ARMCHAIR_PLACEMENT),
  {
    minX: PLANT[0] - PLANT_POT_RADIUS,
    maxX: PLANT[0] + PLANT_POT_RADIUS,
    minZ: PLANT[2] - PLANT_POT_RADIUS,
    maxZ: PLANT[2] + PLANT_POT_RADIUS,
  },
];

// ── The sun ────────────────────────────────────────────────────────

function normalise(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}

/**
 * The direction the morning sunlight travels (unit vector): in through the
 * window, down towards the floor and a little to the right, so the window's
 * light lands on the rug.
 */
export const SUN_DIRECTION: Vec3 = normalise([0.15, -0.62, 0.77]);

/** Where a point on the back wall (x, y) is lit on the floor, following the sunlight. */
function toFloor(x: number, y: number): Vec3 {
  const t = y / -SUN_DIRECTION[1];
  return [x + SUN_DIRECTION[0] * t, 0, ROOM.backZ + SUN_DIRECTION[2] * t];
}

/**
 * The sunny patch on the floor: each window pane projected along the
 * sunlight, as four corners [bottom-left, bottom-right, top-right, top-left]
 * of the pane (on the floor, y = 0). `inset` shrinks each pane first (the
 * window bars).
 */
export function sunPatchQuads(inset = 0.03): readonly (readonly [Vec3, Vec3, Vec3, Vec3])[] {
  return WINDOW_PANES.map((p) => {
    const x0 = p.minX + inset;
    const x1 = p.maxX - inset;
    const y0 = p.minY + inset;
    const y1 = p.maxY - inset;
    return [toFloor(x0, y0), toFloor(x1, y0), toFloor(x1, y1), toFloor(x0, y1)] as const;
  });
}

/**
 * One shaft of sunlight: a long box from a pane's centre along the sunlight.
 * The box's local axes are `xAxis` (across, horizontal), `yAxis` (across, up)
 * and `zAxis` (= SUN_DIRECTION, along); `centre` is the middle of the box and
 * `size` is [across x, across y, length].
 */
export interface SunShaft {
  centre: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
  size: Vec3;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** The four sunbeams, one per pane, each long enough to reach the floor. */
export function sunShafts(): readonly SunShaft[] {
  const d = SUN_DIRECTION;
  const xAxis = normalise([1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]]);
  const yAxis = cross(d, xAxis);
  const crossY = Math.sqrt(1 - d[1] * d[1]);
  return WINDOW_PANES.map((p) => {
    const cx = (p.minX + p.maxX) / 2;
    const cy = (p.minY + p.maxY) / 2;
    const length = (cy / -d[1]) * 1.04;
    return {
      centre: [cx + (d[0] * length) / 2, cy + (d[1] * length) / 2, ROOM.backZ + (d[2] * length) / 2],
      xAxis,
      yAxis,
      zAxis: d,
      size: [p.maxX - p.minX - 0.05, (p.maxY - p.minY - 0.05) * crossY, length],
    };
  });
}

// ── Triangle budget ────────────────────────────────────────────────

/** The bedroom's room-prop triangle budget (the same as a manor room's ROOM_PROP_TRIANGLE_BUDGET). */
export const BEDROOM_TRIANGLE_BUDGET = 60_000;

/** The CC0 models the bedroom draws, and how many copies of each. */
export const BEDROOM_MODELS: readonly { id: ManorModelId; copies: number }[] = [
  { id: "GothicBed_01", copies: 1 },
  { id: "ClassicNightstand_01", copies: 1 },
  { id: "alarm_clock_01", copies: 1 },
  { id: "ArmChair_01", copies: 1 },
  { id: "fancy_picture_frame_01", copies: 1 },
];

/**
 * Triangles of the procedural meshes in SunriseEnding.tsx (rounded up from
 * about 3,100): the shell's walls, floor, ceiling, reveals, skirting,
 * cornice, door and rug (~370); the window frame, glass, sky, horizon, sun,
 * hills and pines (~270); two folded curtains (36 × 6 segments, 432 each)
 * and the rod with its finials (~310); the desk and papers (~130); monitor,
 * keyboard, mouse and the [YES] plaques (~130); the lathed mug, handle,
 * coffee and hit box (~720); the plant (~250); eight sunbeam cards (16) and
 * the floor patch (8). The smoke, steam and dust are points (no triangles).
 */
export const BEDROOM_PROCEDURAL_TRIANGLES = 3_400;

/** Triangles drawn by the bedroom: every model copy plus the procedural meshes. */
export function bedroomTriangleEstimate(): number {
  const models = BEDROOM_MODELS.reduce((sum, m) => sum + MODEL_TRIANGLES[m.id] * m.copies, 0);
  return models + BEDROOM_PROCEDURAL_TRIANGLES;
}
