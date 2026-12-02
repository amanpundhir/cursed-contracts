"use client";

// Werewolf costume: a moonlit PC-horror library where the words on the pages
// rearrange (Requirements 12.3, 12.8, 12.9, 13.2, 22.4; PC-horror Pass B).
//
// What the room looks like (room frame, ROOM_LAYOUT in rooms/costumes.ts:
// origin at the floor centre, +y up, entrance at z = +5, back wall at z = -5,
// side walls at x = ±4, ceiling at 4 m):
//
// - Surfaces (the shell draws them, from WEREWOLF_SURFACES): dark old
//   floorboards, cold faded wallpaper above dark oak panelling, a cracked
//   plaster ceiling with dark beams.
// - The back wall: two worn CC0 `wooden_bookshelf_worn` cases (x ±2.19) frame a
//   tall arched, leaded window (x ±0.62, y 1.3 … 3.62) with a deep night sky
//   and a pale full moon behind the glass. The cases hold six real books from
//   `book_encyclopedia_set_01` (two runs of three) and about two hundred
//   simple box spines in leather browns, dark reds and faded greens, some
//   leaning, some lying in stacks, some shelves half empty.
// - A shaft of silver moonlight falls from the window across the floorboards,
//   through the wraith and almost to the player's feet: a faint additive
//   volume with drifting dust noise, plus a dim spot light along it.
// - Left, beyond the choice plaques: a dark oak lectern turned to the player
//   with an open tome whose pages show the fixed WEREWOLF_WORDS swapping
//   places every few seconds (werewolfWords.ts), lit by a reading candle.
// - Right, under the boss parchment: an empty CC0 `ArmChair_01` turned to
//   face the wraith.
// - The ghost feature: a hunched wolf-headed shadow with pricked ears rising
//   behind the veil, larger than the hood, near black with a faint silver
//   edge, and two amber pinprick eyes in it above the wraith's own.
//
// Clause text is never touched here. The wall clauses, the boss parchment and
// the HUD are drawn by the shell and the HUD exactly as quoted; the tome shows
// only the fixed WEREWOLF_WORDS list.
//
// Keep-clear (tests/unit/game/roomRules.ts checks it with werewolfPropBoxes):
// the ghost circle (radius 1.3 around (0, -3)), the boss parchment, the choice
// plaques, the camera's glide corridor and the wall-text band all stay empty.
// The moonlight shaft is light, not a prop: it has no depth, never takes the
// crosshair and passes through the ghost circle on purpose, so it is not a
// prop box; its own test keeps it off the parchment, the plaques and the glide.
//
// Comfort: reduced motion freezes the word shuffle, the drifting clouds, the
// shaft's dust and the moon's slow dimming; reduced scares also keeps the moon
// and the candle steady. Light changes only ever dim. Low quality drops the
// window's fill light (2 lights instead of 3) and every shadow.
//
// Triangles: werewolfTriangleEstimate() (about 51,000, under
// ROOM_PROP_TRIANGLE_BUDGET). Only the armchair casts a shadow, on High.
//
// Disposal: declarative JSX geometry and materials are disposed by React
// Three Fiber. Shader materials, the shaft and crest geometries, the page
// geometries and the tome's CanvasTexture are made here with `new` and are
// disposed in effect cleanups. Models come from manorAssets.ts (cached there).

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Euler,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type Blending,
  type InstancedMesh,
  type MeshBasicMaterial,
  type PointLight,
  type SpotLight,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import { ignoreRaycasts, useManorModel, usePbrMaterial, usePbrTextures } from "@/game/effects/manorAssets";
import ModelInstances, { type ModelTransform } from "@/game/effects/ModelInstances";
import NoBloom from "@/game/effects/NoBloom";
import { ROOM_FLOOR } from "@/game/camera/walk";
import { mutedColour } from "@/game/ghost/wraithMaterial";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { resolveBodyFontStack } from "@/game/text/drawClause";
import Candlestick, { CANDLESTICK_TRIANGLES, FLAME_Y, flameFlicker } from "@/game/rooms/Candlestick";
import { ROWS_PER_PAGE, arrangeWords, mulberry32, shuffleStep, type WordSpot } from "@/game/rooms/werewolfWords";
import type {
  Quality,
  RoomCostume,
  RoomCostumeContext,
  RoomLayout,
  RoomSurfaces,
  Vec3,
  WalkObstacle,
} from "@/game/rooms/costume";

// ── Surfaces ─────────────────────────────────────────────────────────

/** The library's PBR surfaces: dark floorboards, cold wallpaper over dark oak, cracked plaster, dark beams. */
export const WEREWOLF_SURFACES: RoomSurfaces = {
  floor: { texture: "old_wood_floor", tint: "#6a5c4e", tileMetres: 1.8, roughness: 0.9 },
  wall: { texture: "decrepit_wallpaper", tint: "#82848c", tileMetres: 2 },
  wainscot: { texture: "dark_wooden_planks", tint: "#5a4636", tileMetres: 1.2 },
  ceiling: { texture: "damaged_plaster", tint: "#4d4842" },
  beams: { texture: "dark_wooden_planks", tint: "#382c24", roughness: 0.9 },
  trim: { texture: "dark_wooden_planks", tint: "#43352a", roughness: 0.85 },
};

// ── Pure placement data (unit tested) ────────────────────────────────

/** The floor size the placements need (ROOM_FLOOR in camera/walk.ts, or a RoomLayout). */
export type RoomFloor = Pick<RoomLayout, "width" | "depth">;

/**
 * The `wooden_bookshelf_worn` model, measured from its file (metres, model
 * frame: origin at the floor centre, open front and back, no back panel).
 * `boardTops` are the tops of the six shelf boards books stand on;
 * `boardUndersides` the underside of the board above each one.
 */
export const BOOKSHELF = {
  halfWidth: 0.687,
  halfDepth: 0.291,
  height: 2.063,
  innerHalfWidth: 0.606,
  innerHalfDepth: 0.27,
  boardTops: [0.108, 0.392, 0.672, 0.96, 1.277, 1.663],
  boardUndersides: [0.348, 0.628, 0.916, 1.233, 1.619, 2.016],
} as const;

/** Centre x of the two cases on the back wall. They leave 1.12 m to the side walls. */
export const SHELF_XS = [-2.19, 2.19] as const;
/** Gap between a case and the wallpaper, so they never z-fight. */
const SHELF_WALL_GAP = 0.004;
/** Front face of the books on a shelf, in the case's frame (its boards reach 0.27). */
const SHELF_BOOK_FRONT = 0.25;

/**
 * The real books (`book_encyclopedia_set_01`, about 3,364 triangles each):
 * two runs of three. `x0`…`x1` is a run's extent along x in the set's own
 * frame (measured from the file), so it can be placed on a shelf.
 */
export const BOOK_SET = { height: 0.237, frontZ: 0.101, backZ: -0.062, trianglesPerBook: 3_364 } as const;
export const BOOK_RUNS = [
  {
    names: ["book_encyclopedia_set_01_book13", "book_encyclopedia_set_01_book14", "book_encyclopedia_set_01_book15"],
    x0: 0.282,
    x1: 0.394,
  },
  {
    names: ["book_encyclopedia_set_01_book16", "book_encyclopedia_set_01_book17", "book_encyclopedia_set_01_book18"],
    x0: 0.396,
    x1: 0.485,
  },
] as const;
/** Which case and shelf each run stands on, and where along it (case frame x of the run's left end). */
export const BOOK_RUN_SPOTS = [
  { shelf: 0, opening: 3, localX: -0.42 },
  { shelf: 1, opening: 4, localX: 0.18 },
] as const;

/** `ArmChair_01` footprint and height (model frame, measured; its seat faces +z). */
export const ARMCHAIR = { minX: -0.424, maxX: 0.424, minZ: -0.417, maxZ: 0.348, height: 1.065 } as const;
/** The armchair: under the boss parchment, turned to face the wraith (yaw in radians about +y). */
export const ARMCHAIR_SPOT = { x: 2.28, z: -1.6, yaw: -1.2 } as const;

/**
 * The lectern, in its own frame (+z towards the reader): base, column, a desk
 * top tilted `tilt` radians towards the reader at `deskY`, and a level ledge
 * along its back edge for the candle. `footprint` holds every part.
 */
export const LECTERN = {
  deskY: 1.0,
  deskW: 0.52,
  deskD: 0.36,
  tilt: 0.38,
  ledgeZ: -0.21,
  footprint: { minX: -0.26, maxX: 0.26, minZ: -0.25, maxZ: 0.21 },
  /** The candle on the ledge, in the lectern frame, and its scale. */
  candle: [0.17, 1.08, -0.21] as Vec3,
  candleScale: 0.9,
} as const;
/** Left of the plaques, turned to the player's spawn so the pages face them. */
export const LECTERN_SPOT = { x: -2.53, z: -2.25, yaw: 0.635 } as const;

/** The tome's open spread on the lectern, in metres. */
export const SPREAD = { width: 0.48, depth: 0.33 } as const;

/** The arched window on the back wall: half-width of the opening, sill, spring of the arch, frame. */
export const MOON_WINDOW = { x: 0, halfWidth: 0.62, sillY: 1.3, springY: 3.0, frame: 0.09, depth: 0.14 } as const;
/** The full moon behind the glass (window-local x/y: room x and y). */
export const MOON_DISC = { x: 0.08, y: 3.25, radius: 0.17 } as const;

/**
 * The moonlight's direction: per metre it travels into the room (+z) it drops
 * this much. The moon is high behind the window.
 */
export const MOON_DROP_PER_METRE = 0.62;

/** A prop box in the room frame (the same fields as roomRules' PropBox). */
export interface WerewolfPropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  allowInWallBand?: boolean;
}

/** One procedural book: centre, size, roll about z (a leaning book) and colour. */
export interface SpineBox {
  position: Vec3;
  size: Vec3;
  /** Radians about +z (positive: the top leans to -x). */
  roll: number;
  colour: HexColour;
  /** The case it stands in (index into SHELF_XS). */
  shelf: number;
}

export interface WerewolfPlacements {
  /** Bookshelf centres (floor level), yaw 0 (open both sides). */
  shelves: { position: Vec3 }[];
  /** Where each real-book run's set frame goes (ModelInstances transform position). */
  bookRuns: { position: Vec3 }[];
  /** Real-book runs in the room frame along x, with the shelf they stand on (for the spine filler and tests). */
  bookRunExtents: { shelf: number; opening: number; minX: number; maxX: number; baseY: number }[];
  spines: SpineBox[];
  armchair: { position: Vec3; yaw: number };
  lectern: { position: Vec3; yaw: number };
  /** The reading candle's foot, in the room frame. */
  candle: Vec3;
}

const SPINE_COLOURS: readonly HexColour[] = [
  "#4A2A1E",
  "#5C3524",
  "#3B2219",
  "#5A2626",
  "#4A1C1C",
  "#2F3D2C",
  "#3C4A34",
  "#2C3340",
  "#5E4A32",
  "#3A2E2A",
  "#6B5638",
];

/** Turns (x, z) by `yaw` about +y, the way three.js does. */
function turn(x: number, z: number, yaw: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x * c + z * s, -x * s + z * c];
}

/** Room-frame x/z box of a footprint turned by `yaw` and moved to (cx, cz). */
export function turnedFootprint(
  cx: number,
  cz: number,
  yaw: number,
  f: { minX: number; maxX: number; minZ: number; maxZ: number },
): WalkObstacle {
  const corners = [
    turn(f.minX, f.minZ, yaw),
    turn(f.maxX, f.minZ, yaw),
    turn(f.minX, f.maxZ, yaw),
    turn(f.maxX, f.maxZ, yaw),
  ];
  const xs = corners.map((c) => c[0]);
  const zs = corners.map((c) => c[1]);
  return { minX: cx + Math.min(...xs), maxX: cx + Math.max(...xs), minZ: cz + Math.min(...zs), maxZ: cz + Math.max(...zs) };
}

/** Fills one shelf opening with procedural books from case-frame x `from` to `to`. */
function fillOpening(
  rand: () => number,
  out: SpineBox[],
  shelf: number,
  cx: number,
  cz: number,
  baseY: number,
  maxH: number,
  from: number,
  to: number,
): void {
  let at = from;
  let prevH = 0;
  for (;;) {
    const r = rand();
    if (r < 0.05 && to - at > 0.3) {
      // A few books lying flat in a stack.
      const len = 0.17 + rand() * 0.05;
      const depth = 0.15 + rand() * 0.04;
      let y = baseY;
      const n = 2 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k += 1) {
        const t = 0.03 + rand() * 0.02;
        if (y + t > baseY + maxH - 0.01) break;
        out.push({
          position: [cx + at + len / 2 + (rand() - 0.5) * 0.02, y + t / 2, cz + SHELF_BOOK_FRONT - 0.02 - depth / 2],
          size: [len, t, depth],
          roll: 0,
          colour: SPINE_COLOURS[Math.floor(rand() * SPINE_COLOURS.length)],
          shelf,
        });
        y += t;
      }
      at += len + 0.012;
      prevH = 0;
      continue;
    }
    if (r < 0.13 && prevH > 0) {
      // A book leaning on its left neighbour, then a gap.
      const roll = 0.18 + rand() * 0.2;
      const t = 0.025 + rand() * 0.03;
      const h = prevH / Math.cos(roll);
      const width = t * Math.cos(roll) + h * Math.sin(roll);
      const top = t * Math.sin(roll) + h * Math.cos(roll);
      if (top <= maxH - 0.008 && at + width <= to) {
        const depth = 0.16 + rand() * 0.06;
        out.push({
          position: [
            cx + at + (t / 2) * Math.cos(roll) + (h / 2) * Math.sin(roll),
            baseY + (t / 2) * Math.sin(roll) + (h / 2) * Math.cos(roll),
            cz + SHELF_BOOK_FRONT - 0.01 - depth / 2,
          ],
          size: [t, h, depth],
          roll,
          colour: SPINE_COLOURS[Math.floor(rand() * SPINE_COLOURS.length)],
          shelf,
        });
        at += width + 0.03 + rand() * 0.08;
        prevH = 0;
        continue;
      }
    }
    if (r < 0.18) {
      at += 0.05 + rand() * 0.12; // an empty gap
      prevH = 0;
      continue;
    }
    const t = 0.024 + rand() * 0.036;
    if (at + t > to) return;
    const h = maxH * (0.6 + rand() * 0.36);
    const depth = 0.15 + rand() * 0.08;
    out.push({
      position: [cx + at + t / 2, baseY + h / 2, cz + SHELF_BOOK_FRONT - rand() * 0.03 - depth / 2],
      size: [t, h, depth],
      roll: 0,
      colour: SPINE_COLOURS[Math.floor(rand() * SPINE_COLOURS.length)],
      shelf,
    });
    at += t + 0.002;
    prevH = h;
  }
}

/** Every prop placement in the library. Pure and deterministic; depends only on the floor size. */
export function werewolfPlacements(floor: RoomFloor): WerewolfPlacements {
  const backZ = -floor.depth / 2;
  const shelfZ = backZ + SHELF_WALL_GAP + BOOKSHELF.halfDepth;
  const shelves = SHELF_XS.map((x) => ({ position: [x, 0, shelfZ] as Vec3 }));

  const bookRuns: { position: Vec3 }[] = [];
  const bookRunExtents: WerewolfPlacements["bookRunExtents"] = [];
  BOOK_RUN_SPOTS.forEach((spot, i) => {
    const run = BOOK_RUNS[i];
    const cx = SHELF_XS[spot.shelf];
    const baseY = BOOKSHELF.boardTops[spot.opening];
    bookRuns.push({ position: [cx + spot.localX - run.x0, baseY, shelfZ + SHELF_BOOK_FRONT - BOOK_SET.frontZ] });
    bookRunExtents.push({
      shelf: spot.shelf,
      opening: spot.opening,
      minX: cx + spot.localX,
      maxX: cx + spot.localX + (run.x1 - run.x0),
      baseY,
    });
  });

  const rand = mulberry32(0x0b00c5);
  const spines: SpineBox[] = [];
  const inner = BOOKSHELF.innerHalfWidth - 0.01;
  SHELF_XS.forEach((cx, shelf) => {
    BOOKSHELF.boardTops.forEach((baseY, opening) => {
      const maxH = BOOKSHELF.boardUndersides[opening] - baseY - 0.012;
      // Some shelves of an old library are only partly filled.
      const fill = rand() < 0.25 ? 0.4 + rand() * 0.3 : 1;
      const from = -inner;
      const to = -inner + 2 * inner * fill;
      const run = bookRunExtents.find((e) => e.shelf === shelf && e.opening === opening);
      if (run === undefined) {
        fillOpening(rand, spines, shelf, cx, shelfZ, baseY, maxH, from, to);
      } else {
        fillOpening(rand, spines, shelf, cx, shelfZ, baseY, maxH, from, run.minX - cx - 0.006);
        fillOpening(rand, spines, shelf, cx, shelfZ, baseY, maxH, run.maxX - cx + 0.006, inner);
      }
    });
    // A small stack lying on top of each case.
    let y = BOOKSHELF.height;
    for (let k = 0; k < 3; k += 1) {
      const t = 0.035 + rand() * 0.015;
      const len = 0.2 + rand() * 0.06;
      pushFlatBook(spines, shelf, [cx + (shelf === 0 ? 0.3 : -0.3) + (rand() - 0.5) * 0.03, y + t / 2, shelfZ - 0.02], [len, t, 0.17]);
      y += t;
    }
  });

  return {
    shelves,
    bookRuns,
    bookRunExtents,
    spines,
    armchair: { position: [ARMCHAIR_SPOT.x, 0, ARMCHAIR_SPOT.z], yaw: ARMCHAIR_SPOT.yaw },
    lectern: { position: [LECTERN_SPOT.x, 0, LECTERN_SPOT.z], yaw: LECTERN_SPOT.yaw },
    candle: lecternCandle(),
  };
}

/** The reading candle's foot on the lectern's ledge, in the room frame. */
export function lecternCandle(): Vec3 {
  const [x, z] = turn(LECTERN.candle[0], LECTERN.candle[2], LECTERN_SPOT.yaw);
  return [LECTERN_SPOT.x + x, LECTERN.candle[1], LECTERN_SPOT.z + z];
}

/** Pushes a flat book (a shelf-top stack). */
function pushFlatBook(out: SpineBox[], shelf: number, position: Vec3, size: Vec3): void {
  out.push({ position, size, roll: 0, colour: SPINE_COLOURS[(out.length * 7) % SPINE_COLOURS.length], shelf });
}

/** Room-frame extents of a (possibly leaning) procedural book. */
export function spineExtents(b: SpineBox): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number } {
  const c = Math.cos(b.roll);
  const s = Math.abs(Math.sin(b.roll));
  const hx = (b.size[0] / 2) * c + (b.size[1] / 2) * s;
  const hy = (b.size[0] / 2) * s + (b.size[1] / 2) * c;
  const hz = b.size[2] / 2;
  const [x, y, z] = b.position;
  return { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy, minZ: z - hz, maxZ: z + hz };
}

/** Height of the candle flame above the floor. */
export function candleFlameY(): number {
  return LECTERN.candle[1] + FLAME_Y * LECTERN.candleScale;
}

/** The props the player cannot walk through: the two cases (against the back wall), the armchair and the lectern. */
export function werewolfObstacles(floor: RoomFloor): WalkObstacle[] {
  const backZ = -floor.depth / 2;
  const shelves = SHELF_XS.map((x) => ({
    minX: x - BOOKSHELF.halfWidth,
    maxX: x + BOOKSHELF.halfWidth,
    minZ: backZ,
    maxZ: backZ + SHELF_WALL_GAP + 2 * BOOKSHELF.halfDepth,
  }));
  return [
    ...shelves,
    turnedFootprint(ARMCHAIR_SPOT.x, ARMCHAIR_SPOT.z, ARMCHAIR_SPOT.yaw, ARMCHAIR),
    turnedFootprint(LECTERN_SPOT.x, LECTERN_SPOT.z, LECTERN_SPOT.yaw, LECTERN.footprint),
  ];
}

/** Height of the stack on top of a case (the tallest it can be). */
const SHELF_TOP_STACK = 0.15;

/** Every prop as a 3D box, for checkRoomRules. The moonlight shaft is light, not a prop (see the header). */
export function werewolfPropBoxes(layout: RoomLayout): WerewolfPropBox[] {
  const backZ = -layout.depth / 2;
  const [left, right, chair, lectern] = werewolfObstacles(layout);
  const W = MOON_WINDOW;
  return [
    { name: "bookshelf (left)", ...left, minY: 0, maxY: BOOKSHELF.height + SHELF_TOP_STACK },
    { name: "bookshelf (right)", ...right, minY: 0, maxY: BOOKSHELF.height + SHELF_TOP_STACK },
    { name: "armchair", ...chair, minY: 0, maxY: ARMCHAIR.height },
    { name: "lectern, tome and candle", ...lectern, minY: 0, maxY: candleFlameY() + 0.05 },
    {
      name: "moon window",
      minX: W.x - W.halfWidth - W.frame - 0.06,
      maxX: W.x + W.halfWidth + W.frame + 0.06,
      minY: W.sillY - 0.06,
      maxY: W.springY + W.halfWidth + W.frame,
      minZ: backZ,
      maxZ: backZ + 0.18,
    },
  ];
}

/** The shaft of moonlight: window edges and where its lower and upper edges reach the floor. */
export interface MoonShaft {
  minX: number;
  maxX: number;
  /** Bottom and top of the lit window opening. */
  lowY: number;
  highY: number;
  windowZ: number;
  /** Where the rays from lowY and highY meet the floor. */
  lowFloorZ: number;
  highFloorZ: number;
}

/** The moonlight shaft, from the window's rectangular lights down to the floor. */
export function moonShaft(floor: RoomFloor): MoonShaft {
  const windowZ = -floor.depth / 2 + 0.04;
  const lowY = MOON_WINDOW.sillY + 0.05;
  const highY = MOON_WINDOW.springY;
  return {
    minX: MOON_WINDOW.x - MOON_WINDOW.halfWidth + 0.02,
    maxX: MOON_WINDOW.x + MOON_WINDOW.halfWidth - 0.02,
    lowY,
    highY,
    windowZ,
    lowFloorZ: windowZ + lowY / MOON_DROP_PER_METRE,
    highFloorZ: windowZ + highY / MOON_DROP_PER_METRE,
  };
}

// ── Lights (pure) ────────────────────────────────────────────────────

/** One room light: the moon's spot through the window, the reading candle, or the window's faint fill. */
export interface LibraryLight {
  readonly kind: "moon" | "candle" | "window";
  readonly position: Vec3;
  /** Where a spot points. */
  readonly target?: Vec3;
  /** Physical intensity (candela, decay 2). */
  readonly intensity: number;
  readonly distance: number;
}

/**
 * The room's lights. High: the moon spot, the candle and a faint cold fill
 * at the window (3). Low: the moon spot, a little brighter, and the candle (2).
 */
export function werewolfLightSpots(quality: Quality): readonly LibraryLight[] {
  const candleFoot = lecternCandle();
  const backZ = -ROOM_FLOOR.depth / 2;
  const moonY = 2.5;
  const moon: LibraryLight = {
    kind: "moon",
    position: [MOON_WINDOW.x, moonY, backZ + 0.25],
    target: [MOON_WINDOW.x, 0, backZ + 0.25 + moonY / MOON_DROP_PER_METRE],
    intensity: quality === "Low" ? 20 : 16,
    distance: 10,
  };
  const candle: LibraryLight = {
    kind: "candle",
    position: [candleFoot[0], candleFlameY() + 0.04, candleFoot[2]],
    intensity: 0.9,
    distance: 3.2,
  };
  if (quality === "Low") return [moon, candle];
  return [moon, candle, { kind: "window", position: [MOON_WINDOW.x, 2.3, backZ + 0.45], intensity: 0.6, distance: 3 }];
}

/** Faint silver ambient so the room reads outside the beams. Low has fewer lights, so a little more. */
export function werewolfAmbient(quality: Quality): number {
  return quality === "Low" ? 0.08 : 0.05;
}

/** Largest dip in the moonlight as a cloud drifts past, as a fraction (−14 %). */
export const MOON_DRIFT_DEPTH = 0.14;

/**
 * Brightness multiplier for the moonlight at `timeSec`: a slow, smooth dip as
 * clouds drift past (period 18 s, no steps, so no flashes), within
 * [1 − MOON_DRIFT_DEPTH, 1]. Exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function moonDrift(timeSec: number, steady: boolean): number {
  if (steady || !Number.isFinite(timeSec)) return 1;
  const s = 0.5 + 0.5 * Math.sin((timeSec * 2 * Math.PI) / 18);
  return 1 - MOON_DRIFT_DEPTH * s * s;
}

/** The moonlight's colour: the Werewolf silver pulled towards a cold night blue. */
export function moonLightColour(colour: HexColour): HexColour {
  return blend(colour, "#7F9AD6", 0.55);
}

// ── Ghost feature (pure) ─────────────────────────────────────────────

/**
 * The wolf crest's outline, right half, from the hunched shoulders up to the
 * crown of the wolf's head between the ears ([x, y] metres, ghost frame). The
 * left half mirrors it. The hunched shoulders stand up to 0.2 m wider than
 * the robe (most above the wraith's own shoulders, where the robe narrows to
 * the hood); the head is about twice the hood's width; the ears rise 0.5 m
 * above the crown.
 */
export const WOLF_CREST_HALF: readonly (readonly [number, number])[] = [
  [0.46, 1.4],
  [0.42, 1.6],
  [0.34, 1.8],
  [0.29, 1.96],
  [0.24, 2.06],
  [0.21, 2.14],
  [0.23, 2.26],
  [0.21, 2.38],
  [0.18, 2.45],
  [0.2, 2.66],
  [0.09, 2.5],
  [0.04, 2.48],
  [0, 2.47],
];

/** The crest's depth behind the veil, the rim layer's depth and scale, and where it fades out below. */
export const WOLF_CREST = { z: -0.33, rimZ: -0.345, rimScaleX: 1.06, rimScaleY: 1.035, rimPivotY: 2.0, fadeFromY: 1.4, fadeToY: 1.8 } as const;

/** Two amber pinprick eyes in the wolf's head, above and behind the wraith's own. 0.019 m across. */
export const WOLF_EYES = { y: 2.3, halfSpacing: 0.068, z: -0.31, radius: 0.0095 } as const;

/** The full crest outline (closed polygon), left to right along the bottom, then round. */
export function wolfCrestOutline(scaleX = 1, scaleY = 1, pivotY: number = WOLF_CREST.rimPivotY): [number, number][] {
  const right = WOLF_CREST_HALF.map(([x, y]) => [x * scaleX, pivotY + (y - pivotY) * scaleY] as [number, number]);
  const left = [...right]
    .reverse()
    .slice(1)
    .map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}

/** Half-width of the crest at height `y` (linear between outline points below the ears). */
export function crestHalfWidthAt(y: number): number {
  const rows = WOLF_CREST_HALF;
  if (y <= rows[0][1]) return rows[0][0];
  for (let i = 1; i < rows.length; i++) {
    const [x1, y1] = rows[i];
    const [x0, y0] = rows[i - 1];
    if (y <= y1) return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

/**
 * Strength of the crest's faint silver edge. Steady at `0.08 + 0.22 × glow`;
 * when `pulsing` (a Killer with reduced motion off) the glow part swells at
 * KILLER_PULSE_HZ between 80 % and 100 %.
 */
export function crestRim(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.9 + 0.1 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.08 + 0.22 * g;
}

/**
 * Brightness of the wolf's pinprick eyes (a multiplier on their colour, not
 * tone mapped). Steady at `0.9 + 1.6 × glow`, so a Haunting barely glows and
 * a Killer just blooms; pulses between 75 % and 100 % of the glow part when `pulsing`.
 */
export function wolfEyeIntensity(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.9 + 1.6 * g;
}

// ── Triangle budget (pure) ───────────────────────────────────────────

/** Triangles in the procedural parts (from the geometries below). */
const BOX_TRIANGLES = 12;
/** Lectern: 12 boxes (base, step, column, 2 collars, apron, ledge, desk, lip, cover, 2 page blocks) and 2 page planes. */
const LECTERN_TRIANGLES = 12 * BOX_TRIANGLES + 2 * 2;
/** Window: the sky (an arch ShapeGeometry, about 30), 7 boxes and the arch torus (4 × 16 × 2). */
const WINDOW_TRIANGLES = 30 + 7 * BOX_TRIANGLES + 4 * 16 * 2;
/** The shaft: four quads. */
const SHAFT_TRIANGLES = 8;
/** The crest (two ShapeGeometry layers) and two eyes (spheres, 8 × 6). */
export function werewolfFeatureTriangles(): number {
  const crest = 2 * (wolfCrestOutline().length - 2);
  const eye = 8 * 6 * 2 - 2 * 8;
  return crest + 2 * eye;
}

/**
 * Triangles this costume draws: 2 bookshelves, 6 real books, the armchair,
 * the procedural books, lectern, candle, window, shaft and ghost feature.
 */
export function werewolfTriangleEstimate(): number {
  const p = werewolfPlacements(ROOM_FLOOR);
  const realBooks = BOOK_RUNS.reduce((n, r) => n + r.names.length, 0);
  return (
    MODEL_TRIANGLES.wooden_bookshelf_worn * p.shelves.length +
    BOOK_SET.trianglesPerBook * realBooks +
    MODEL_TRIANGLES.ArmChair_01 +
    p.spines.length * BOX_TRIANGLES +
    LECTERN_TRIANGLES +
    CANDLESTICK_TRIANGLES +
    WINDOW_TRIANGLES +
    SHAFT_TRIANGLES +
    werewolfFeatureTriangles()
  );
}

// ── Model preparation (module level, so ModelInstances keeps one clone) ──

/**
 * Keeps only the named books of the set in this clone (its other books are
 * removed before they are instanced, so they cost nothing). The set's glTF
 * meshes are named after their geometry ("Cube.004"), so the book is picked
 * by its node (the mesh's parent), not by `include`.
 */
export function keepBooks(root: Object3D, names: ReadonlySet<string>): void {
  for (const child of [...root.children]) {
    const label = typeof child.userData.name === "string" ? child.userData.name : child.name;
    if (!names.has(child.name) && !names.has(label)) root.remove(child);
  }
  ignoreRaycasts(root);
}
const RUN_NAMES = BOOK_RUNS.map((r) => new Set<string>(r.names));
function keepFirstRun(root: Object3D): void {
  keepBooks(root, RUN_NAMES[0]);
}
function keepSecondRun(root: Object3D): void {
  keepBooks(root, RUN_NAMES[1]);
}
const RUN_PREPARE = [keepFirstRun, keepSecondRun] as const;

/** The armchair, a little darker and grimier than the file, never taking the crosshair. */
function prepareArmchair(root: Object3D): void {
  ignoreRaycasts(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material.clone();
    m.color.multiplyScalar(0.72);
    o.material = m;
  });
}

// ── Shader snippets ──────────────────────────────────────────────────

const NOISE_GLSL = /* glsl */ `
  float lHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float lNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(lHash(i), lHash(i + vec3(1, 0, 0)), u.x), mix(lHash(i + vec3(0, 1, 0)), lHash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(lHash(i + vec3(0, 0, 1)), lHash(i + vec3(1, 0, 1)), u.x), mix(lHash(i + vec3(0, 1, 1)), lHash(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
  float lFbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * lNoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

const POSITION_VERTEX = /* glsl */ `
  varying vec3 vPos;
  varying vec2 vUv;
  void main() {
    vPos = position;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Night sky in the window: deep blue, the moon with a halo, slow clouds, leaded diamond panes. */
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uMoon;
  uniform vec2 uMoonPos;
  uniform float uMoonR;
  uniform float uTime;
  uniform float uDim;
  uniform float uSillY;
  varying vec3 vPos;
  ${NOISE_GLSL}
  void main() {
    vec2 p = vPos.xy;
    float h = clamp((p.y - uSillY) / 2.4, 0.0, 1.0);
    vec3 col = mix(vec3(0.006, 0.010, 0.024), vec3(0.020, 0.032, 0.070), h);
    float d = length(p - uMoonPos);
    float disc = 1.0 - smoothstep(uMoonR - 0.006, uMoonR, d);
    float maria = 0.82 + 0.18 * lFbm(vec3(p * 11.0, 1.7));
    col += uMoon * exp(-max(d - uMoonR, 0.0) * 8.0) * 0.22 * uDim;
    col = mix(col, uMoon * 2.3 * maria * uDim, disc);
    float cloud = smoothstep(0.5, 0.78, lFbm(vec3(p.x * 1.7 + uTime * 0.025, p.y * 3.2, 0.3)));
    col = mix(col, vec3(0.012, 0.016, 0.026) + uMoon * 0.04 * uDim, cloud * 0.8);
    // Leaded glass: thin dark diamonds.
    float k = 1.0 / 0.15;
    float a = abs(fract((p.x + p.y) * k) - 0.5);
    float b = abs(fract((p.x - p.y) * k) - 0.5);
    float lead = smoothstep(0.455, 0.49, max(a, b));
    col = mix(col, vec3(0.008, 0.008, 0.01), lead * 0.85);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The moonlight shaft: additive, brightest at the window, fading towards the
 * floor and at its edges, with the window's two mullions as darker stripes
 * (top and bottom faces) and slow dust noise. Side faces carry u + 2.
 */
const SHAFT_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uIntensity;
  uniform float uTime;
  varying vec3 vPos;
  varying vec2 vUv;
  ${NOISE_GLSL}
  void main() {
    bool side = vUv.x > 1.5;
    float u = side ? vUv.x - 2.0 : vUv.x;
    float across = smoothstep(0.0, 0.2, u) * smoothstep(1.0, 0.8, u);
    float along = smoothstep(0.0, 0.08, vUv.y) * (1.0 - 0.7 * vUv.y) * smoothstep(1.0, 0.88, vUv.y);
    float bars = side ? 1.0 : 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.03, abs(u - 0.3333))) - 0.55 * (1.0 - smoothstep(0.0, 0.03, abs(u - 0.6667)));
    float dust = 0.6 + 0.4 * lFbm(vPos * 2.4 + vec3(0.0, -uTime * 0.05, uTime * 0.03));
    gl_FragColor = vec4(uColour * uIntensity * across * along * bars * dust, 1.0);
  }
`;

/** The wolf crest: smoky, faded out below the shoulders; the Ghost's fade arrives as uOpacity. */
const CREST_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uGain;
  uniform float uAlpha;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uFadeFrom;
  uniform float uFadeTo;
  varying vec3 vPos;
  ${NOISE_GLSL}
  void main() {
    float fade = smoothstep(uFadeFrom, uFadeTo, vPos.y);
    float n = lFbm(vec3(vPos.x * 6.0, vPos.y * 5.0 - uTime * 0.15, uTime * 0.05));
    // A solid shadow: the smoke noise only frays it a little, so the bright window never shows through.
    float alpha = fade * (0.88 + 0.12 * n) * uAlpha * uOpacity;
    gl_FragColor = vec4(uColour * uGain, alpha);
    #include <colorspace_fragment>
  }
`;

// ── The tome's canvas ────────────────────────────────────────────────

const BOOK_PX_W = 1024;
const BOOK_PX_H = 704;
const PAGE_MARGIN_X = 52;
const PAGE_MARGIN_Y = 58;
const WORD_FONT_PX = 66;
const PAGE_LIGHT = "#D8CDB2";
const PAGE_DARK = "#A89C80";
const INK = "#2A2030";
const RULE = "rgba(60, 48, 36, 0.16)";
const MAX_ANISOTROPY = 8;

interface WordBookTexture {
  texture: CanvasTexture;
  /** Paints these word spots and flags the texture for upload. */
  paint(spots: readonly WordSpot[]): void;
  /** Paints the last spots again (after the page fonts load). */
  repaint(): void;
  dispose(): void;
}

function paintSpread(ctx: CanvasRenderingContext2D, spots: readonly WordSpot[], fontFamily: string): void {
  const w = BOOK_PX_W;
  const h = BOOK_PX_H;
  const pageW = w / 2;
  ctx.clearRect(0, 0, w, h);
  for (let p = 0; p < 2; p += 1) {
    const x0 = p * pageW;
    // Each page darkens towards the gutter and its outer edge.
    const g = ctx.createLinearGradient(x0, 0, x0 + pageW, 0);
    g.addColorStop(0, PAGE_DARK);
    g.addColorStop(p === 0 ? 0.15 : 0.25, PAGE_LIGHT);
    g.addColorStop(p === 0 ? 0.75 : 0.85, PAGE_LIGHT);
    g.addColorStop(1, PAGE_DARK);
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, pageW, h);
  }
  // Foxing: a few faint brown stains (fixed, so repaints never flicker).
  const stains = mulberry32(0x51a1);
  for (let i = 0; i < 14; i += 1) {
    ctx.fillStyle = `rgba(110, 80, 40, ${0.04 + stains() * 0.06})`;
    ctx.beginPath();
    ctx.arc(stains() * w, stains() * h, 6 + stains() * 26, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(40, 30, 20, 0.4)";
  ctx.fillRect(pageW - 2, 0, 4, h);

  const rowH = (h - 2 * PAGE_MARGIN_Y) / ROWS_PER_PAGE;
  const innerW = pageW - 2 * PAGE_MARGIN_X;
  ctx.fillStyle = RULE;
  for (let p = 0; p < 2; p += 1) {
    for (let r = 0; r < ROWS_PER_PAGE; r += 1) {
      const y = PAGE_MARGIN_Y + (r + 1) * rowH - rowH * 0.22;
      ctx.fillRect(p * pageW + PAGE_MARGIN_X, y, innerW, 2);
    }
  }

  ctx.font = `italic 700 ${WORD_FONT_PX}px ${fontFamily}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK;
  for (const s of spots) {
    const wordW = ctx.measureText(s.word).width;
    const x = s.page * pageW + PAGE_MARGIN_X + s.indent * Math.max(0, innerW - wordW);
    const y = PAGE_MARGIN_Y + (s.row + 1) * rowH - rowH * 0.3;
    ctx.fillText(s.word, x, y);
  }
}

function createWordBookTexture(maxAnisotropy: number): WordBookTexture {
  const canvas = document.createElement("canvas");
  canvas.width = BOOK_PX_W;
  canvas.height = BOOK_PX_H;
  const ctx = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = Math.min(MAX_ANISOTROPY, Math.max(1, maxAnisotropy));
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  let last: readonly WordSpot[] = [];
  const paint = (spots: readonly WordSpot[]) => {
    last = spots;
    if (!ctx) return; // No 2D context: the pages stay blank (they are decoration only).
    paintSpread(ctx, spots, resolveBodyFontStack());
    texture.needsUpdate = true;
  };
  return { texture, paint, repaint: () => paint(last), dispose: () => texture.dispose() };
}

/** One page of the spread: half the plane, its UVs on its half of the canvas. */
function halfPageGeometry(side: 0 | 1): PlaneGeometry {
  const g = new PlaneGeometry(SPREAD.width / 2, SPREAD.depth);
  const uv = g.getAttribute("uv");
  for (let i = 0; i < uv.count; i += 1) uv.setX(i, side * 0.5 + uv.getX(i) * 0.5);
  uv.needsUpdate = true;
  return g;
}

// ── Components ───────────────────────────────────────────────────────

/** Keeps the latest value in a ref, so useFrame reads live settings every frame. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

const NO_RAYCAST = () => undefined;
const MAX_DELTA_SEC = 0.1;

/** The procedural books: one InstancedMesh of unit boxes, scaled, rolled, placed and coloured. */
function SpineBooks({ boxes }: { boxes: readonly SpineBox[] }) {
  const ref = useRef<InstancedMesh>(null);
  const grain = usePbrTextures("dirty_carpet", [0.08, 0.3]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const euler = new Euler();
    const scale = new Vector3();
    const colour = new Color();
    boxes.forEach((b, i) => {
      position.set(b.position[0], b.position[1], b.position[2]);
      rotation.setFromEuler(euler.set(0, 0, b.roll));
      scale.set(b.size[0], b.size[1], b.size[2]);
      mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
      mesh.setColorAt(i, colour.set(b.colour));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boxes]);
  return (
    <instancedMesh name="werewolf-book-spines" ref={ref} args={[undefined, undefined, boxes.length]} raycast={NO_RAYCAST} receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial
        color="#ffffff"
        roughness={0.82}
        metalness={0}
        normalMap={grain.normalMap}
        roughnessMap={grain.roughnessMap}
      />
    </instancedMesh>
  );
}

function Armchair({ position, yaw, castShadow }: { position: Vec3; yaw: number; castShadow: boolean }) {
  const chair = useManorModel("ArmChair_01", { castShadow, prepare: prepareArmchair });
  return <primitive object={chair} name="werewolf-armchair" position={[...position]} rotation={[0, yaw, 0]} />;
}

/**
 * The tome's open spread. The decorative words rearrange every
 * WORD_SHUFFLE_PERIOD_SEC (a repaint only when the step changes); under
 * reduced motion they stay still in their original order and never repaint.
 */
function WordSpread({ seed, colour, reducedMotion }: { seed: number; colour: HexColour; reducedMotion: boolean }) {
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const book = useMemo(() => createWordBookTexture(maxAnisotropy), [maxAnisotropy]);
  const pages = useMemo(() => [halfPageGeometry(0), halfPageGeometry(1)] as const, []);
  const live = useLatest(reducedMotion);
  /** The arrangement on the pages: a step number, or -1 for the still (reduced-motion) order. */
  const shown = useRef<number | null>(null);

  useLayoutEffect(() => {
    let alive = true;
    // Paint now so the pages are never blank, then again once the page fonts load.
    book.paint(arrangeWords(0, seed, live.current));
    shown.current = live.current ? -1 : 0;
    document.fonts?.ready.then(
      () => {
        if (alive) book.repaint();
      },
      () => undefined,
    );
    return () => {
      alive = false; // A late fonts.ready must not paint a disposed texture.
      book.dispose();
    };
  }, [book, seed, live]);
  useEffect(
    () => () => {
      pages[0].dispose();
      pages[1].dispose();
    },
    [pages],
  );

  useFrame(({ clock }) => {
    const still = live.current;
    const key = still ? -1 : shuffleStep(clock.elapsedTime);
    if (key === shown.current) return;
    shown.current = key;
    book.paint(arrangeWords(Math.max(0, key), seed, still));
  });

  const sheen = blend(colour, "#000000", 0.35);
  const curl = 0.07;
  return (
    <NoBloom>
      {([0, 1] as const).map((side) => (
        <group key={side} rotation={[0, 0, side === 0 ? -curl : curl]}>
          <mesh
            name="werewolf-book-pages"
            geometry={pages[side]}
            position={[(side === 0 ? -1 : 1) * (SPREAD.width / 4), 0, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            raycast={NO_RAYCAST}
          >
            <meshStandardMaterial map={book.texture} emissiveMap={book.texture} emissive={sheen} emissiveIntensity={1} roughness={0.92} metalness={0} />
          </mesh>
        </group>
      ))}
    </NoBloom>
  );
}

const LEATHER: HexColour = "#3B1E1A";
const PAGE_EDGE: HexColour = "#A99E84";
const IRON: HexColour = "#1E2024";

/** The dark oak lectern with the open tome and its reading candle, turned to the player. */
function Lectern({
  position,
  yaw,
  colour,
  reducedMotion,
  steady,
}: {
  position: Vec3;
  yaw: number;
  colour: HexColour;
  reducedMotion: boolean;
  steady: boolean;
}) {
  const wood = usePbrMaterial("dark_wooden_planks", [0.35, 0.6], { color: "#5b4434", roughness: 0.8 });
  const L = LECTERN;
  const colH = L.deskY - 0.14;
  const lift = (L.deskD / 2) * Math.sin(L.tilt);
  return (
    <group name="werewolf-lectern" position={[...position]} rotation={[0, yaw, 0]}>
      <mesh material={wood} position={[0, 0.035, 0]} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[0.46, 0.07, 0.38]} />
      </mesh>
      <mesh material={wood} position={[0, 0.095, 0]} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.32, 0.05, 0.26]} />
      </mesh>
      <mesh material={wood} position={[0, 0.12 + colH / 2, 0]} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.11, colH, 0.11]} />
      </mesh>
      {[0.32, L.deskY - 0.2].map((y) => (
        <mesh key={y} material={wood} position={[0, y, 0]} raycast={NO_RAYCAST}>
          <boxGeometry args={[0.15, 0.04, 0.15]} />
        </mesh>
      ))}
      <mesh material={wood} position={[0, L.deskY - 0.06, -0.02]} raycast={NO_RAYCAST}>
        <boxGeometry args={[L.deskW - 0.06, 0.08, L.deskD - 0.1]} />
      </mesh>
      {/* The level ledge along the desk's high back edge, for the candle. */}
      <mesh material={wood} position={[0, L.deskY + lift, L.ledgeZ]} raycast={NO_RAYCAST}>
        <boxGeometry args={[L.deskW, 0.025, 0.07]} />
      </mesh>
      {/* Desk top: a positive turn about x lowers the near (+z) edge towards the reader. */}
      <group position={[0, L.deskY, 0]} rotation={[L.tilt, 0, 0]}>
        <mesh material={wood} receiveShadow raycast={NO_RAYCAST}>
          <boxGeometry args={[L.deskW, 0.03, L.deskD]} />
        </mesh>
        <mesh material={wood} position={[0, 0.03, L.deskD / 2 - 0.01]} raycast={NO_RAYCAST}>
          <boxGeometry args={[L.deskW, 0.04, 0.02]} />
        </mesh>
        <mesh position={[0, 0.024, 0]} raycast={NO_RAYCAST}>
          <boxGeometry args={[SPREAD.width + 0.03, 0.018, SPREAD.depth + 0.02]} />
          <meshStandardMaterial color={LEATHER} roughness={0.7} metalness={0} />
        </mesh>
        {([-1, 1] as const).map((s) => (
          <mesh key={s} position={[s * (SPREAD.width / 4), 0.045, 0]} raycast={NO_RAYCAST}>
            <boxGeometry args={[SPREAD.width / 2 - 0.01, 0.026, SPREAD.depth - 0.01]} />
            <meshStandardMaterial color={PAGE_EDGE} roughness={0.95} metalness={0} />
          </mesh>
        ))}
        <group position={[0, 0.06, 0]}>
          <WordSpread seed={7} colour={colour} reducedMotion={reducedMotion} />
        </group>
      </group>
      <Candlestick position={L.candle} scale={L.candleScale} phase={1.3} steady={steady} />
    </group>
  );
}

/** The arched leaded window on the back wall: night sky and moon (one shader), oak frame, iron mullions. */
function MoonWindow({ colour, backZ, reducedMotion, steady }: { colour: HexColour; backZ: number; reducedMotion: boolean; steady: boolean }) {
  const W = MOON_WINDOW;
  const wood = usePbrMaterial("dark_wooden_planks", [0.3, 1.2], { color: "#4a3a2e", roughness: 0.85 });
  const skyRef = useRef<Mesh>(null);
  const time = useRef(0);
  const live = useLatest({ reducedMotion, steady });
  const geometry = useMemo(() => {
    const s = new Shape();
    s.moveTo(W.x - W.halfWidth, W.sillY);
    s.lineTo(W.x + W.halfWidth, W.sillY);
    s.lineTo(W.x + W.halfWidth, W.springY);
    s.absarc(W.x, W.springY, W.halfWidth, 0, Math.PI, false);
    s.lineTo(W.x - W.halfWidth, W.sillY);
    return new ShapeGeometry(s, 24);
  }, [W.x, W.halfWidth, W.sillY, W.springY]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: POSITION_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: {
          uMoon: { value: new Color(blend(colour, "#FFFFFF", 0.4)) },
          uMoonPos: { value: new Vector2(MOON_DISC.x, MOON_DISC.y) },
          uMoonR: { value: MOON_DISC.radius },
          uTime: { value: 0 },
          uDim: { value: 1 },
          uSillY: { value: W.sillY },
        },
        toneMapped: false,
        fog: false,
      }),
    [colour, W.sillY],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(({ clock }, delta) => {
    const l = live.current;
    if (!l.reducedMotion) time.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const m = skyRef.current?.material;
    if (!(m instanceof ShaderMaterial)) return;
    m.uniforms.uTime.value = time.current;
    m.uniforms.uDim.value = moonDrift(clock.elapsedTime, l.steady);
  });

  const r = W.halfWidth;
  const jambH = W.springY - W.sillY;
  const z = backZ;
  const mullionXs = [W.x - r / 3, W.x + r / 3];
  return (
    <group name="werewolf-window">
      <mesh ref={skyRef} geometry={geometry} material={material} position={[0, 0, z + 0.006]} raycast={NO_RAYCAST} />
      {[-1, 1].map((s) => (
        <mesh key={s} material={wood} position={[W.x + s * (r + W.frame / 2), W.sillY + jambH / 2, z + W.depth / 2]} raycast={NO_RAYCAST}>
          <boxGeometry args={[W.frame, jambH, W.depth]} />
        </mesh>
      ))}
      <mesh material={wood} position={[W.x, W.springY, z + W.depth / 2]} raycast={NO_RAYCAST}>
        <torusGeometry args={[r + W.frame / 2, W.frame / 2, 4, 16, Math.PI]} />
      </mesh>
      <mesh material={wood} position={[W.x, W.sillY - 0.03, z + 0.09]} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[2 * (r + W.frame) + 0.1, 0.06, 0.18]} />
      </mesh>
      {mullionXs.map((x) => {
        const top = W.springY + Math.sqrt(r * r - (x - W.x) ** 2);
        return (
          <mesh key={x} position={[x, (W.sillY + top) / 2, z + 0.03]} raycast={NO_RAYCAST}>
            <boxGeometry args={[0.028, top - W.sillY, 0.03]} />
            <meshStandardMaterial color={IRON} roughness={0.55} metalness={0.6} />
          </mesh>
        );
      })}
      {[2.1, W.springY].map((y) => (
        <mesh key={y} position={[W.x, y, z + 0.03]} raycast={NO_RAYCAST}>
          <boxGeometry args={[2 * r, 0.028, 0.03]} />
          <meshStandardMaterial color={IRON} roughness={0.55} metalness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** Builds the shaft's four faces (bottom, top, two sides) with their UVs. */
function shaftGeometry(s: MoonShaft): BufferGeometry {
  const w0: Vec3 = [s.minX, s.lowY, s.windowZ];
  const w1: Vec3 = [s.maxX, s.lowY, s.windowZ];
  const w2: Vec3 = [s.minX, s.highY, s.windowZ];
  const w3: Vec3 = [s.maxX, s.highY, s.windowZ];
  const f0: Vec3 = [s.minX, 0, s.lowFloorZ];
  const f1: Vec3 = [s.maxX, 0, s.lowFloorZ];
  const f2: Vec3 = [s.minX, 0, s.highFloorZ];
  const f3: Vec3 = [s.maxX, 0, s.highFloorZ];
  // Quads as [corner, u, v] × 4: u across the face (sides carry u + 2), v window → floor.
  const quads: [Vec3, number, number][][] = [
    [[w0, 0, 0], [w1, 1, 0], [f1, 1, 1], [f0, 0, 1]],
    [[w2, 0, 0], [w3, 1, 0], [f3, 1, 1], [f2, 0, 1]],
    [[w0, 2, 0], [w2, 3, 0], [f2, 3, 1], [f0, 2, 1]],
    [[w1, 2, 0], [w3, 3, 0], [f3, 3, 1], [f1, 2, 1]],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  quads.forEach((q, i) => {
    for (const [p, u, v] of q) {
      positions.push(p[0], p[1], p[2]);
      uvs.push(u, v);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** Brightness of the shaft's additive faces. */
const SHAFT_INTENSITY = 0.035;

/** The faint volume of moonlight from the window to the floor. Never takes the crosshair. */
function MoonShaftMesh({ colour, floor, reducedMotion, steady }: { colour: HexColour; floor: RoomFloor; reducedMotion: boolean; steady: boolean }) {
  const ref = useRef<Mesh>(null);
  const time = useRef(0);
  const live = useLatest({ reducedMotion, steady });
  const geometry = useMemo(() => shaftGeometry(moonShaft(floor)), [floor]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: POSITION_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        uniforms: {
          uColour: { value: new Color(moonLightColour(colour)) },
          uIntensity: { value: SHAFT_INTENSITY },
          uTime: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
      }),
    [colour],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(({ clock }, delta) => {
    const l = live.current;
    if (!l.reducedMotion) time.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const m = ref.current?.material;
    if (!(m instanceof ShaderMaterial)) return;
    m.uniforms.uTime.value = time.current;
    m.uniforms.uIntensity.value = SHAFT_INTENSITY * moonDrift(clock.elapsedTime, l.steady);
  });
  return <mesh ref={ref} name="werewolf-moonlight" geometry={geometry} material={material} renderOrder={2} raycast={NO_RAYCAST} />;
}

function WerewolfProps({ colour, layout, reducedMotion, reducedScares, quality }: RoomCostumeContext) {
  const p = useMemo(() => werewolfPlacements(layout), [layout]);
  const shelfTransforms = useMemo<ModelTransform[]>(() => p.shelves.map((s) => ({ position: s.position })), [p]);
  const runTransforms = useMemo<ModelTransform[][]>(() => p.bookRuns.map((r) => [{ position: r.position }]), [p]);
  const steady = reducedScares || reducedMotion;
  return (
    <group name="werewolf-props">
      <ModelInstances id="wooden_bookshelf_worn" transforms={shelfTransforms} name="werewolf-bookshelves" />
      {runTransforms.map((transforms, i) => (
        <ModelInstances
          key={i}
          id="book_encyclopedia_set_01"
          transforms={transforms}
          prepare={RUN_PREPARE[i]}
          name={`werewolf-books-${i}`}
        />
      ))}
      <SpineBooks boxes={p.spines} />
      <Armchair position={p.armchair.position} yaw={p.armchair.yaw} castShadow={quality === "High"} />
      <Lectern position={p.lectern.position} yaw={p.lectern.yaw} colour={colour} reducedMotion={reducedMotion} steady={steady} />
      <MoonWindow colour={colour} backZ={-layout.depth / 2} reducedMotion={reducedMotion} steady={steady} />
      <MoonShaftMesh colour={colour} floor={layout} reducedMotion={reducedMotion} steady={steady} />
    </group>
  );
}

/** The moon's spotlight along the shaft; dims slowly as clouds pass, steady while `steady`. */
function MoonSpot({ light, colour, steady }: { light: LibraryLight; colour: HexColour; steady: boolean }) {
  const ref = useRef<SpotLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const live = useLatest(steady);
  useFrame(({ clock }) => {
    if (ref.current !== null) ref.current.intensity = light.intensity * moonDrift(clock.elapsedTime, live.current);
  });
  const t = light.target ?? [0, 0, 0];
  return (
    <>
      <primitive object={target} position={[t[0], t[1], t[2]]} />
      <spotLight
        ref={ref}
        color={colour}
        target={target}
        intensity={light.intensity}
        distance={light.distance}
        decay={2}
        angle={0.5}
        penumbra={0.85}
        position={[...light.position]}
      />
    </>
  );
}

const CANDLE_LIGHT: HexColour = "#FFA45A";
const CANDLE_PHASE = 1.3;

/** The reading candle's warm light; flickers by dimming only, in step with the Candlestick's flame. */
function CandleLight({ light, steady }: { light: LibraryLight; steady: boolean }) {
  const ref = useRef<PointLight>(null);
  const time = useRef(0);
  const live = useLatest(steady);
  useFrame((_, delta) => {
    const still = live.current;
    if (!still) time.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (ref.current !== null) ref.current.intensity = light.intensity * flameFlicker(time.current, CANDLE_PHASE, still);
  });
  return <pointLight ref={ref} color={CANDLE_LIGHT} intensity={light.intensity} distance={light.distance} decay={2} position={[...light.position]} />;
}

function WerewolfLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const lights = werewolfLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  const moon = moonLightColour(colour);
  return (
    <group name="werewolf-lighting">
      <ambientLight color={moon} intensity={werewolfAmbient(quality)} />
      {lights.map((light) => {
        if (light.kind === "moon") return <MoonSpot key={`${quality}-moon`} light={light} colour={moon} steady={steady} />;
        if (light.kind === "candle") return <CandleLight key={`${quality}-candle`} light={light} steady={steady} />;
        return (
          <pointLight
            key={`${quality}-window`}
            color={moon}
            intensity={light.intensity}
            distance={light.distance}
            decay={2}
            position={[...light.position]}
          />
        );
      })}
    </group>
  );
}

/** The crest's dark body colour (linear), near black. */
const CREST_DARK = new Color(0.006, 0.006, 0.008);
const EYE_AMBER: HexColour = "#E0A050";

function crestGeometry(scaleX: number, scaleY: number): ShapeGeometry {
  const s = new Shape();
  wolfCrestOutline(scaleX, scaleY).forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return new ShapeGeometry(s, 1);
}

function crestMaterial(colour: Color, alpha: number, blending: Blending): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: POSITION_VERTEX,
    fragmentShader: CREST_FRAGMENT,
    uniforms: {
      uColour: { value: colour.clone() },
      uGain: { value: 1 },
      uAlpha: { value: alpha },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uFadeFrom: { value: WOLF_CREST.fadeFromY },
      uFadeTo: { value: WOLF_CREST.fadeToY },
    },
    transparent: true,
    depthWrite: false,
    blending,
    side: DoubleSide,
    fog: false,
  });
}

/**
 * The Werewolf's feature: a hunched wolf-headed shadow with pricked ears
 * rising behind the veil, near black with a faint silver edge (an additive
 * rim layer just behind and a little larger), and two amber pinprick eyes in
 * it. Transparent: the Ghost fades it by its materials' opacity, which the
 * crest shader reads as uOpacity. PG-13: no teeth, no snarl.
 */
function WerewolfGhostFeature({ colour, glow, pulsing, reducedMotion }: RoomCostumeContext) {
  const live = useLatest({ glow, pulsing, reducedMotion });
  const rimColour = useMemo(() => mutedColour(colour, 0.7), [colour]);
  const eyeColour = useMemo(() => mutedColour(blend(colour, EYE_AMBER, 0.45), 0.8), [colour]);
  const geometries = useMemo(
    () => ({ dark: crestGeometry(1, 1), rim: crestGeometry(WOLF_CREST.rimScaleX, WOLF_CREST.rimScaleY) }),
    [],
  );
  const materials = useMemo(
    () => ({ dark: crestMaterial(CREST_DARK, 1, NormalBlending), rim: crestMaterial(rimColour, 0.22, AdditiveBlending) }),
    [rimColour],
  );
  useEffect(
    () => () => {
      geometries.dark.dispose();
      geometries.rim.dispose();
    },
    [geometries],
  );
  useEffect(
    () => () => {
      materials.dark.dispose();
      materials.rim.dispose();
    },
    [materials],
  );

  const darkRef = useRef<Mesh>(null);
  const rimRef = useRef<Mesh>(null);
  const eyeRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const time = useRef(0);
  useFrame(({ clock }, delta) => {
    const l = live.current;
    if (!l.reducedMotion) time.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const t = clock.elapsedTime;
    for (const [ref, gain] of [
      [darkRef, 1],
      [rimRef, crestRim(l.glow, l.pulsing, t)],
    ] as const) {
      const m = ref.current?.material;
      if (!(m instanceof ShaderMaterial)) continue;
      m.uniforms.uTime.value = time.current;
      m.uniforms.uGain.value = gain;
      m.uniforms.uOpacity.value = m.opacity; // The Ghost fades the feature through material.opacity.
    }
    const k = wolfEyeIntensity(l.glow, l.pulsing, t);
    for (const m of eyeRefs.current) m?.color.copy(eyeColour).multiplyScalar(k);
  });

  const E = WOLF_EYES;
  return (
    <group name="werewolf-crest">
      <mesh ref={rimRef} geometry={geometries.rim} material={materials.rim} position={[0, 0, WOLF_CREST.rimZ]} renderOrder={1} raycast={NO_RAYCAST} />
      <mesh ref={darkRef} geometry={geometries.dark} material={materials.dark} position={[0, 0, WOLF_CREST.z]} renderOrder={2} raycast={NO_RAYCAST} />
      {([-1, 1] as const).map((s, i) => (
        <mesh key={s} name="werewolf-crest-eye" position={[s * E.halfSpacing, E.y, E.z]} renderOrder={3} raycast={NO_RAYCAST}>
          <sphereGeometry args={[E.radius, 8, 6]} />
          <meshBasicMaterial
            ref={(m) => {
              eyeRefs.current[i] = m;
            }}
            color="#000000"
            transparent
            opacity={0.95}
            depthWrite={false}
            toneMapped={false}
            fog={false}
          />
        </mesh>
      ))}
    </group>
  );
}

export const werewolfCostume: RoomCostume = {
  monsterType: "Werewolf",
  surfaces: WEREWOLF_SURFACES,
  obstacles: werewolfObstacles(ROOM_FLOOR),
  Props: WerewolfProps,
  Lighting: WerewolfLighting,
  GhostFeature: WerewolfGhostFeature,
  ambientDrone: "werewolf",
};
