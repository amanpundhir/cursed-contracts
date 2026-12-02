"use client";

// Phantom costume: a cold, moonlit portrait gallery where the eyes follow you
// (horror-design.md: "Portrait gallery where the eyes follow you", cold blue).
// PC-horror Pass B: real CC0 models and textures, darkness and the flashlight
// do the lighting.
//
// Room frame (ROOM_LAYOUT, rooms/costumes.ts): origin at the floor centre, +y
// up, entrance at z = +5, back wall at z = -5, side walls at x = ±4, ceiling
// at 4 m. The shell owns the walls, the six wall-clause notices (three per
// side wall, y 1.05–2.55), the boss parchment right of the wraith and the
// choice plaques left of it. tests/unit/game/roomRules.ts checks that nothing
// here covers them.
//
// What is in the room:
// - Surfaces: dark old_wood_floor, decrepit_wallpaper tinted a cold blue-grey
//   over dark oak wainscot, a damaged_plaster ceiling (no beams), dark trim.
// - Twelve portraits in the CC0 `fancy_picture_frame_01` (938 triangles each,
//   drawn as one ModelInstances; its own canvas node is left out). Six hang
//   "salon style" on the back wall, which carries no wall clauses: a large one
//   over the wraith, the rest at different heights and sizes around it. Six
//   smaller ones hang on the side walls, ABOVE the wall-text band (frame bottom
//   above 2.7 m), one over each wall clause, never covering it.
// - Each portrait is its own murky Victorian bust, painted at run time on a 2D
//   canvas (paintPortrait): a dark umber ground, a dim coat and collar, a
//   side-lit face, hair or a bonnet, yellowed varnish, cracks and a vignette.
//   Every sitter is a little different (portraitSitter, seeded per portrait).
// - The eyes: the painting leaves a slightly lighter almond where each eye is.
//   Two small dark discs (the pupils, one InstancedMesh for the whole room)
//   slide inside those almonds to watch the camera: each turns towards
//   `state.camera.position`, clamped to PORTRAIT_EYE_MAX_ANGLE so it always
//   stays inside its eye, and eases there slowly. Under reduced motion they
//   look straight ahead and never move.
// - An ArmChair_01 turned to face the back wall, as if someone sat watching
//   the portraits, and a vintage_grandfather_clock_01 stopped at 3:33 in the
//   back-left corner. A low gallery bench (PBR oak and a cold velvet cushion)
//   stands under the parchment. All three are walk obstacles.
// - A skylight in the ceiling, and the moonbeam that falls through it onto the
//   empty armchair: a faint additive light shaft (no triangles to speak of).
//
// Lighting (phantomLightSpots): a pale cold moonlight spot from the skylight
// (no shadows: the flashlight casts the only shadows), a dim cold fill over
// the wraith, and on High a faint wash over the back-wall portraits. Low drops
// the wash. The moonlight drifts very slowly, as if clouds pass the moon; it
// only ever dims (moonDrift) and is steady under reduced motion.
//
// Ghost feature (Phantom): a dark mist halo round the wraith's veil and
// shoulders, with eight pairs of faint, half-open pinpoint eye glints in the
// muted cold blue floating in it. The halo sways slowly round the head, the
// eyes blink by squashing; both stop under reduced motion. The pairs stay at
// the sides and back of the head, never over the face's own eyes.
//
// Triangles: about 27,000 (phantomTriangleEstimate), under
// ROOM_PROP_TRIANGLE_BUDGET. Only the armchair and the clock cast shadows,
// and only on High.
//
// Disposal: JSX geometry and materials are disposed by React Three Fiber; the
// painted CanvasTextures, the shaft and mist shader materials and the mist
// geometry are made here and disposed in effect cleanups. Models and PBR
// materials come from manorAssets.ts, which disposes its own.

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  Quaternion,
  SRGBColorSpace,
  ShaderMaterial,
  Vector2,
  Vector3,
  type InstancedMesh,
  type MeshBasicMaterial,
  type Object3D,
  type Points,
  type SpotLight,
} from "three";
import { blend } from "@/lib/theme";
import { ROOM_FLOOR } from "@/game/camera/walk";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import { ignoreRaycasts, tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
import ModelInstances, { type ModelTransform } from "@/game/effects/ModelInstances";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import { mutedColour } from "@/game/ghost/wraithMaterial";
import { roomWallPlaces } from "@/game/rooms/wallPlaces";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, RoomSurfaces, Vec3, WalkObstacle } from "@/game/rooms/costume";

// ── Small pure helpers ───────────────────────────────────────────────

/** Rotates a vector about +y by `a` radians (the three.js convention). */
function rotY(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Deterministic pseudo-random numbers (mulberry32), so every visit paints the same sitters. */
function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A prop's 3D box in the room frame (the same fields as tests/unit/game/roomRules.ts PropBox). */
export interface PhantomPropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  allowInWallBand?: boolean;
}

/** A box in a prop's own frame (metres). */
interface LocalBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/** The room-frame box around a local box turned by `yaw` and moved to `position`. */
function placedBox(name: string, position: Vec3, yaw: number, b: LocalBox): PhantomPropBox {
  const corners = [
    rotY([b.minX, 0, b.minZ], yaw),
    rotY([b.maxX, 0, b.minZ], yaw),
    rotY([b.minX, 0, b.maxZ], yaw),
    rotY([b.maxX, 0, b.maxZ], yaw),
  ];
  const xs = corners.map((c) => c[0] + position[0]);
  const zs = corners.map((c) => c[2] + position[2]);
  return {
    name,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: position[1] + b.minY,
    maxY: position[1] + b.maxY,
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

// ── Surfaces ─────────────────────────────────────────────────────────

/** An old gallery: dark boards, cold blue-grey wallpaper over dark oak, a stained plaster ceiling. */
export const PHANTOM_SURFACES: RoomSurfaces = {
  floor: { texture: "old_wood_floor", tint: "#6f6359", tileMetres: 2.2, roughness: 0.95 },
  wall: { texture: "decrepit_wallpaper", tint: "#87909e", tileMetres: 2.0 },
  wainscot: { texture: "dark_wooden_planks", tint: "#5e4d41", tileMetres: 1.4 },
  ceiling: { texture: "damaged_plaster", tint: "#50535b" },
  beams: null,
  trim: { texture: "dark_wooden_planks", tint: "#3e3129", roughness: 0.85 },
};

// ── Portraits ────────────────────────────────────────────────────────

export type PortraitWall = "back" | "left" | "right";

export interface PhantomPortrait {
  /** Position in phantomPortraits(); seeds the sitter. */
  index: number;
  wall: PortraitWall;
  /** Centre of the frame, room frame; the frame's back sits FRAME_WALL_GAP off the wall. */
  position: Vec3;
  /** Yaw that turns the frame's front (+z) into the room. */
  yaw: number;
  /** Times the model's own size. */
  scale: number;
  /** The model is landscape; a portrait-format painting turns it a quarter turn. */
  landscape: boolean;
}

/** The fancy_picture_frame_01 model, measured from its glTF (metres, landscape, facing +z). */
export const FRAME_MODEL = {
  width: 0.603,
  height: 0.464,
  /** Front of the moulding. */
  depth: 0.0219,
  /** The model's canvas plane: size and depth. */
  canvasWidth: 0.539,
  canvasHeight: 0.4,
  canvasZ: 0.0066,
} as const;

/** Gap between a frame's back and its wall, so it never z-fights the wallpaper. */
const FRAME_WALL_GAP = 0.003;
/** The painting sits this far in front of the model's canvas plane (metres). */
const PAINT_LIFT = 0.0015;
/** The pupils sit this far in front of the painting. */
const PUPIL_LIFT = 0.0025;

/** The back-wall salon hang: [x, y, scale, landscape]. */
const BACK_HANG: readonly (readonly [x: number, y: number, scale: number, landscape: boolean])[] = [
  // Large, over the wraith: its crown just reaches the frame's lower edge from the spawn.
  [0, 3.05, 2.4, false],
  [-2.2, 3.15, 1.6, false],
  [-1.75, 1.75, 1.9, false],
  // Over the grandfather clock.
  [-3.05, 2.95, 1.3, false],
  [2.3, 3.1, 1.8, true],
  [3.0, 1.7, 1.5, false],
];
const SIDE_SCALE = 1.5;
/** Clear space between the wall-text band's top and a side portrait's frame. */
const SIDE_BAND_CLEARANCE = 0.1;

/** Half-size of a portrait's frame on its wall (metres): across and up. */
export function frameHalfSize(p: PhantomPortrait): { halfWidth: number; halfHeight: number } {
  const w = (p.landscape ? FRAME_MODEL.width : FRAME_MODEL.height) / 2;
  const h = (p.landscape ? FRAME_MODEL.height : FRAME_MODEL.width) / 2;
  return { halfWidth: w * p.scale, halfHeight: h * p.scale };
}

/** Size of a portrait's painted canvas (metres). */
export function canvasSize(p: PhantomPortrait): { width: number; height: number } {
  const w = p.landscape ? FRAME_MODEL.canvasWidth : FRAME_MODEL.canvasHeight;
  const h = p.landscape ? FRAME_MODEL.canvasHeight : FRAME_MODEL.canvasWidth;
  return { width: w * p.scale, height: h * p.scale };
}

/** Every portrait in the gallery: the back-wall hang, then the side walls. Pure. */
export function phantomPortraits(layout: RoomLayout): PhantomPortrait[] {
  const backZ = -layout.depth / 2 + FRAME_WALL_GAP;
  const sideX = layout.width / 2 - FRAME_WALL_GAP;
  const out: PhantomPortrait[] = BACK_HANG.map(([x, y, scale, landscape], index) => ({
    index,
    wall: "back",
    position: [x, y, backZ],
    yaw: 0,
    scale,
    landscape,
  }));
  const sideHalfH = (FRAME_MODEL.width / 2) * SIDE_SCALE;
  const sideY = layout.wallTextMaxY + SIDE_BAND_CLEARANCE + sideHalfH;
  for (const place of roomWallPlaces(layout)) {
    const left = place.side === "left";
    out.push({
      index: out.length,
      wall: place.side,
      position: [left ? -sideX : sideX, sideY, place.position[2]],
      yaw: left ? Math.PI / 2 : -Math.PI / 2,
      scale: SIDE_SCALE,
      landscape: false,
    });
  }
  return out;
}

/** The frame model's transform for one portrait (a quarter turn about its face for portrait format). */
export function frameTransform(p: PhantomPortrait): ModelTransform {
  return { position: p.position, rotation: [0, p.yaw, p.landscape ? 0 : Math.PI / 2], scale: p.scale };
}

/** A point on a portrait's canvas plane (x right, y up from the canvas centre, z out of the wall) in the room frame. */
function onPortrait(p: PhantomPortrait, local: Vec3): Vec3 {
  return add(p.position, rotY(local, p.yaw));
}

/** Depth of the painting in front of the frame's origin. */
function paintZ(p: PhantomPortrait): number {
  return FRAME_MODEL.canvasZ * p.scale + PAINT_LIFT;
}

export type HairStyle = "parted" | "bun" | "receding" | "bonnet" | "curls";
export type CollarStyle = "cravat" | "lace" | "high";

/** The face's geometry on the canvas, in metres from the canvas centre (x right, y up). */
export interface SitterFace {
  head: readonly [number, number];
  headRx: number;
  headRy: number;
  /** Centres of the left and right eye almonds. */
  eyes: readonly [readonly [number, number], readonly [number, number]];
  /** Half-width and half-height of an eye almond. */
  eyeW: number;
  eyeH: number;
  /** Radius of the moving pupil disc. */
  pupilRadius: number;
}

/** One painted sitter: the face, and how it is dressed and painted. */
export interface Sitter {
  seed: number;
  face: SitterFace;
  hair: HairStyle;
  collar: CollarStyle;
  coat: string;
  skin: string;
  backdrop: string;
}

const HAIRS: readonly HairStyle[] = ["parted", "bun", "receding", "bonnet", "curls"];
const COLLARS: readonly CollarStyle[] = ["cravat", "lace", "high"];
/** Deep greys and umbers, dark greens and oxblood: the palette of old varnished oils. */
const COATS = ["#1e1a17", "#1a201e", "#24171a", "#16181e", "#211c15", "#1c1c1f"] as const;
const SKINS = ["#9a8672", "#8b7a69", "#a28c76", "#857669", "#938070"] as const;
const BACKDROPS = ["#2b241d", "#1f2325", "#2c2019", "#23211c", "#1d1f1a"] as const;

/** Eye almond and pupil sizes, as shares of the head's half-width. */
const EYE_HALF_SPACING_PER_HEAD = 0.4;
const EYE_W_PER_HEAD = 0.19;
const EYE_H_PER_HEAD = 0.105;
/** Pupil radius as a share of the almond's half-height. */
const PUPIL_PER_EYE_H = 0.72;

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

/** The sitter painted in a portrait: deterministic per portrait index. Pure. */
export function portraitSitter(p: PhantomPortrait): Sitter {
  const seed = 0x9a11e7 + p.index * 7919;
  const rand = seeded(seed);
  const { width: W, height: H } = canvasSize(p);
  const unit = Math.min(W, H);
  const headRx = unit * (0.2 + 0.04 * rand());
  const headRy = headRx * (1.26 + 0.12 * rand());
  const hx = p.landscape ? W * (rand() < 0.5 ? -0.14 : 0.14) : W * (-0.03 + 0.06 * rand());
  const topMargin = H * (0.1 + 0.04 * rand());
  const hy = H / 2 - topMargin - headRy;
  const ey = hy + 0.06 * headRy;
  const es = EYE_HALF_SPACING_PER_HEAD * headRx;
  const eyeW = EYE_W_PER_HEAD * headRx;
  const eyeH = EYE_H_PER_HEAD * headRx;
  return {
    seed,
    face: {
      head: [hx, hy],
      headRx,
      headRy,
      eyes: [
        [hx - es, ey],
        [hx + es, ey],
      ],
      eyeW,
      eyeH,
      pupilRadius: PUPIL_PER_EYE_H * eyeH,
    },
    hair: pick(HAIRS, rand()),
    collar: pick(COLLARS, rand()),
    coat: pick(COATS, rand()),
    skin: pick(SKINS, rand()),
    backdrop: pick(BACKDROPS, rand()),
  };
}

// ── The watching eyes ────────────────────────────────────────────────

/** One painted eye: where its pupil sits when looking straight ahead, and how far it may slide. */
export interface PortraitEye {
  /** The pupil's rest centre, room frame (just in front of the painting). */
  centre: Vec3;
  /** Yaw of the wall it hangs on. */
  yaw: number;
  /** The almond's half-width and half-height, and the pupil's radius (metres). */
  eyeW: number;
  eyeH: number;
  pupilRadius: number;
  /** Furthest the pupil's centre slides across and up (metres). */
  travelX: number;
  travelY: number;
}

/** Share of the free room inside the almond the pupil may use (the rest is margin). */
const PUPIL_TRAVEL_SHARE = 0.85;

/** Every painted eye in the gallery, two per portrait (left, right), in phantomPortraits order. Pure. */
export function portraitEyes(layout: RoomLayout): PortraitEye[] {
  return phantomPortraits(layout).flatMap((p) => {
    const f = portraitSitter(p).face;
    const z = paintZ(p) + PUPIL_LIFT;
    return f.eyes.map(
      ([x, y]): PortraitEye => ({
        centre: onPortrait(p, [x, y, z]),
        yaw: p.yaw,
        eyeW: f.eyeW,
        eyeH: f.eyeH,
        pupilRadius: f.pupilRadius,
        travelX: PUPIL_TRAVEL_SHARE * (f.eyeW - f.pupilRadius),
        travelY: PUPIL_TRAVEL_SHARE * (f.eyeH - f.pupilRadius),
      }),
    );
  });
}

/** Turn (in yaw and in pitch) at which a portrait's pupils reach the edge of their travel. */
export const PORTRAIT_EYE_MAX_ANGLE = (35 * Math.PI) / 180;
/** How quickly the pupils catch up with the camera (per second): a slow, uncanny turn. */
export const PUPIL_EASE_RATE = 1.4;

/**
 * The unit direction (in the eye's own frame: +z straight out of the wall)
 * an eye looks in to watch `target`, turned at most `maxAngle` in yaw and in
 * pitch. `glance` (radians) is added to the yaw before clamping. A null
 * target (reduced motion) gives straight ahead, (0, 0, 1). Pure.
 */
export function eyeLookDirection(centre: Vec3, yaw: number, target: Vec3 | null, maxAngle: number, glance = 0): Vec3 {
  if (target === null) return [0, 0, 1];
  const d = rotY([target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]], -yaw);
  const lookYaw = clamp(Math.atan2(d[0], d[2]) + glance, -maxAngle, maxAngle);
  const pitch = clamp(Math.atan2(d[1], Math.hypot(d[0], d[2])), -maxAngle, maxAngle);
  return [Math.sin(lookYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(lookYaw) * Math.cos(pitch)];
}

/**
 * Where a painted eye's pupil should be to watch `target`: [across, up], each
 * in -1 … 1 and together inside the unit circle (1 = the edge of its travel).
 * The turn is clamped to `maxAngle`. A null target (reduced motion) gives
 * [0, 0], straight ahead. Pure.
 */
export function portraitGaze(eye: PortraitEye, target: Vec3 | null, maxAngle = PORTRAIT_EYE_MAX_ANGLE): [number, number] {
  if (target === null) return [0, 0];
  const dir = eyeLookDirection(eye.centre, eye.yaw, target, maxAngle);
  const across = Math.atan2(dir[0], dir[2]) / maxAngle;
  const up = Math.asin(clamp(dir[1], -1, 1)) / maxAngle;
  const len = Math.hypot(across, up);
  return len > 1 ? [across / len, up / len] : [across, up];
}

/** The pupil's centre (room frame) for a gaze from portraitGaze. Pure. */
export function pupilCentre(eye: PortraitEye, gaze: readonly [number, number]): Vec3 {
  return add(eye.centre, rotY([gaze[0] * eye.travelX, gaze[1] * eye.travelY, 0], eye.yaw));
}

/** Eases `current` towards `target` at `rate` per second over `dtSec` (never overshoots). Pure. */
export function easeGaze(current: number, target: number, dtSec: number, rate = PUPIL_EASE_RATE): number {
  const k = 1 - Math.exp(-rate * Math.max(0, dtSec));
  return current + (target - current) * k;
}

// ── Furniture ────────────────────────────────────────────────────────

/** ArmChair_01 from its glTF (faces +z). */
const ARMCHAIR_MODEL: LocalBox = { minX: -0.4243, maxX: 0.4243, minY: 0, maxY: 1.0647, minZ: -0.4174, maxZ: 0.3485 };
/** vintage_grandfather_clock_01 from its glTF (faces +z). */
const CLOCK_MODEL: LocalBox = { minX: -0.3129, maxX: 0.3129, minY: 0, maxY: 2.1906, minZ: -0.1883, maxZ: 0.2385 };

/** The armchair: turned to face the back wall and the wraith, as if someone sat watching the portraits. */
export const PHANTOM_ARMCHAIR = { position: [-2.3, 0, -1.5] as Vec3, yaw: Math.PI - 0.35 } as const;
/** The clock: in the back-left corner, its back just clear of the wainscot rail. */
export const PHANTOM_CLOCK = { position: [-3.05, 0, -4.75] as Vec3, yaw: 0 } as const;
/** A low gallery bench under the parchment, facing the back wall. */
export const PHANTOM_BENCH = { centre: [2.0, -1.28] as const, length: 1.4, depth: 0.42, seatY: 0.46 } as const;
/** The skylight in the ceiling the moonlight falls through (centre x/z, size). */
export const PHANTOM_SKYLIGHT = { centre: [0.6, 0.2] as const, width: 1.3, depth: 0.9, frame: 0.07 } as const;

function benchBox(): PhantomPropBox {
  const [x, z] = PHANTOM_BENCH.centre;
  return {
    name: "gallery bench",
    minX: x - PHANTOM_BENCH.length / 2,
    maxX: x + PHANTOM_BENCH.length / 2,
    minY: 0,
    maxY: PHANTOM_BENCH.seatY,
    minZ: z - PHANTOM_BENCH.depth / 2,
    maxZ: z + PHANTOM_BENCH.depth / 2,
  };
}

/** Every prop as a 3D box in the room frame, for the shared room rules. Pure. */
export function phantomPropBoxes(layout: RoomLayout): PhantomPropBox[] {
  const frames = phantomPortraits(layout).map((p) => {
    const { halfWidth, halfHeight } = frameHalfSize(p);
    return placedBox(`portrait ${p.index} (${p.wall} wall)`, p.position, p.yaw, {
      minX: -halfWidth,
      maxX: halfWidth,
      minY: -halfHeight,
      maxY: halfHeight,
      minZ: 0,
      maxZ: FRAME_MODEL.depth * p.scale + 0.002,
    });
  });
  const [sx, sz] = PHANTOM_SKYLIGHT.centre;
  return [
    ...frames,
    placedBox("armchair", PHANTOM_ARMCHAIR.position, PHANTOM_ARMCHAIR.yaw, ARMCHAIR_MODEL),
    placedBox("grandfather clock", PHANTOM_CLOCK.position, PHANTOM_CLOCK.yaw, CLOCK_MODEL),
    benchBox(),
    {
      name: "skylight",
      minX: sx - PHANTOM_SKYLIGHT.width / 2,
      maxX: sx + PHANTOM_SKYLIGHT.width / 2,
      minY: layout.height - 0.08,
      maxY: layout.height,
      minZ: sz - PHANTOM_SKYLIGHT.depth / 2,
      maxZ: sz + PHANTOM_SKYLIGHT.depth / 2,
    },
  ];
}

/**
 * The props the player walks round: the armchair, the clock and the bench.
 * The clock's box runs on to the back and left walls: the gaps behind it are
 * narrower than a body, so closing them keeps every walkway at least
 * MIN_WALKWAY_M wide. Pure.
 */
export function phantomObstacles(layout: Pick<RoomLayout, "width" | "depth">): WalkObstacle[] {
  const chair = placedBox("armchair", PHANTOM_ARMCHAIR.position, PHANTOM_ARMCHAIR.yaw, ARMCHAIR_MODEL);
  const clock = placedBox("grandfather clock", PHANTOM_CLOCK.position, PHANTOM_CLOCK.yaw, CLOCK_MODEL);
  const bench = benchBox();
  return [
    { minX: chair.minX, maxX: chair.maxX, minZ: chair.minZ, maxZ: chair.maxZ },
    { minX: -layout.width / 2, maxX: clock.maxX, minZ: -layout.depth / 2, maxZ: clock.maxZ },
    { minX: bench.minX, maxX: bench.maxX, minZ: bench.minZ, maxZ: bench.maxZ },
  ];
}

// ── Lighting ─────────────────────────────────────────────────────────

export type PhantomLightKind = "moon" | "fill" | "wash";

/** One room light (physical units: candela, decay 2). */
export interface PhantomLight {
  kind: PhantomLightKind;
  position: Vec3;
  intensity: number;
  distance: number;
  /** Spot lights only: where it points, its half-angle and its soft edge. */
  target?: Vec3;
  angle?: number;
  penumbra?: number;
}

/** Where the moonbeam lands: on the floor by the empty armchair, clear of the wraith. */
const MOON_TARGET: Vec3 = [-1.85, 0, -1.3];

/**
 * The room's lights. High: the moonlight spot from the skylight, a dim cold
 * fill over the wraith and a faint wash over the back-wall portraits (3).
 * Low: the moonlight and the fill (2). No light here casts shadows. Pure.
 */
export function phantomLightSpots(quality: Quality, layout: RoomLayout): readonly PhantomLight[] {
  const [sx, sz] = PHANTOM_SKYLIGHT.centre;
  const back = -layout.depth / 2;
  const moon: PhantomLight = {
    kind: "moon",
    position: [sx, layout.height - 0.1, sz],
    target: MOON_TARGET,
    intensity: 14,
    distance: 9,
    angle: 0.32,
    penumbra: 0.85,
  };
  const fill: PhantomLight = { kind: "fill", position: [0, layout.height - 0.7, -2.4], intensity: 1.4, distance: 7 };
  const wash: PhantomLight = { kind: "wash", position: [0, layout.height - 0.25, back + 0.65], intensity: 1.1, distance: 4 };
  return quality === "Low" ? [moon, fill] : [moon, fill, wash];
}

/** The faintest the moonlight gets when a cloud passes (a share of its full strength). */
export const MOON_DRIFT_MIN = 0.8;

/**
 * The moonlight's slow drift as clouds pass the moon: a share of its full
 * strength, always in MOON_DRIFT_MIN … 1 (it only ever dims). Exactly 1 when
 * `still` (reduced motion or reduced scares). Pure.
 */
export function moonDrift(timeSec: number, still: boolean): number {
  if (still) return 1;
  const slow = 0.5 + 0.5 * Math.sin((2 * Math.PI * timeSec) / 23);
  const slower = 0.5 + 0.5 * Math.sin((2 * Math.PI * timeSec) / 9.7 + 1.3);
  return 1 - (1 - MOON_DRIFT_MIN) * slow * (0.6 + 0.4 * slower);
}

/** The moonbeam's visible shaft: from the skylight down to where the moonlight lands. */
export interface MoonShaft {
  top: Vec3;
  bottom: Vec3;
  topRadius: number;
  bottomRadius: number;
}

export function moonShaft(layout: RoomLayout): MoonShaft {
  const [sx, sz] = PHANTOM_SKYLIGHT.centre;
  return { top: [sx, layout.height - 0.02, sz], bottom: MOON_TARGET, topRadius: 0.42, bottomRadius: 0.9 };
}

// ── The ghost's feature: a halo of watching eyes ─────────────────────

/**
 * The halo's eye pairs, in the wraith's frame (ghost/shape.ts):
 * [angle round the head axis from straight ahead (+z, radians, +x positive),
 * height, distance from the head axis]. Every pair sits at the side or back
 * of the head (|angle| ≥ HALO_MIN_FRONT_ANGLE + HALO_SWAY_RAD), so none ever
 * floats over the face's own eyes.
 */
const HALO_PAIRS: readonly (readonly [angle: number, y: number, radius: number])[] = [
  [1.15, 2.12, 0.42],
  [-1.25, 2.02, 0.45],
  [1.9, 1.78, 0.5],
  [-2.0, 1.86, 0.48],
  [2.75, 2.2, 0.4],
  [-2.7, 1.6, 0.55],
  [1.4, 1.55, 0.56],
  [-1.6, 2.3, 0.38],
];
export const HALO_PAIR_COUNT = HALO_PAIRS.length;
export const HALO_GLINT_COUNT = HALO_PAIR_COUNT * 2;
/** The head axis the halo turns round (x, z in the wraith's frame). */
export const HALO_AXIS: readonly [number, number] = [0, GHOST_SHAPE.headCentre[2]];
/** A glint's radius: 0.02 m across, a pinpoint. */
export const GLINT_RADIUS = 0.01;
/** Half the distance between the two glints of a pair. */
export const GLINT_HALF_SPACING = 0.022;
/** How far the halo sways round the head either way, and how slowly. */
export const HALO_SWAY_RAD = 0.35;
const HALO_SWAY_HZ = 0.045;
const HALO_BOB_M = 0.025;
const HALO_BOB_HZ = 0.13;
/** Closest any pair comes to straight ahead of the face (radians). */
export const HALO_MIN_FRONT_ANGLE = 0.75;

/** Eyelid openness at rest (half-open) and at the bottom of a blink (1 = fully open). */
export const GLINT_HALF_OPEN = 0.45;
const GLINT_BLINK_CLOSED = 0.06;
export const GLINT_BLINK_PERIOD_SEC = 6.5;
export const GLINT_BLINK_SEC = 0.7;

/**
 * How open a halo eye pair is at `timeSec`: GLINT_HALF_OPEN at rest, closing
 * slowly once every GLINT_BLINK_PERIOD_SEC (offset by `phase` seconds), never
 * more open than at rest. Always GLINT_HALF_OPEN when `still`. Pure.
 */
export function glintOpenness(timeSec: number, phase: number, still: boolean): number {
  if (still) return GLINT_HALF_OPEN;
  const period = GLINT_BLINK_PERIOD_SEC;
  const u = (((timeSec + phase) % period) + period) % period;
  if (u >= GLINT_BLINK_SEC) return GLINT_HALF_OPEN;
  return GLINT_HALF_OPEN - (GLINT_HALF_OPEN - GLINT_BLINK_CLOSED) * Math.sin((Math.PI * u) / GLINT_BLINK_SEC);
}

/** The halo's sway round the head at `timeSec` (radians); 0 when `still`. Pure. */
export function haloSway(timeSec: number, still: boolean): number {
  return still ? 0 : HALO_SWAY_RAD * Math.sin(2 * Math.PI * HALO_SWAY_HZ * timeSec);
}

export interface HaloGlint {
  /** Centre of the glint, in the wraith's frame. */
  position: Vec3;
  /** Eyelid openness (see glintOpenness). */
  open: number;
}

/** Every glint of the halo at `timeSec`, two per pair. Frozen when `still`. Pure. */
export function haloGlints(timeSec: number, still: boolean): HaloGlint[] {
  const sway = haloSway(timeSec, still);
  const [ax, az] = HALO_AXIS;
  return HALO_PAIRS.flatMap(([angle, y, radius], k): HaloGlint[] => {
    const a = angle + sway;
    const bob = still ? 0 : HALO_BOB_M * Math.sin(2 * Math.PI * HALO_BOB_HZ * timeSec + k * 1.7);
    const cx = ax + Math.sin(a) * radius;
    const cz = az + Math.cos(a) * radius;
    // Along the circle (tangent), so the pair lies flat on the halo.
    const tx = Math.cos(a) * GLINT_HALF_SPACING;
    const tz = -Math.sin(a) * GLINT_HALF_SPACING;
    const open = glintOpenness(timeSec, k * 1.9, still);
    return [
      { position: [cx - tx, y + bob, cz - tz], open },
      { position: [cx + tx, y + bob, cz + tz], open },
    ];
  });
}

const GLINT_BASE = 0.9;
const GLINT_PER_GLOW = 1.1;
/** Killer pulse depth of the glints: ±25 %. */
export const GLINT_PULSE_DEPTH = 0.25;

/**
 * Brightness of the halo's glints (a multiplier on the muted colour). Steady
 * at GLINT_BASE + GLINT_PER_GLOW * glow; when `pulsing` (a Killer, reduced
 * motion off) it swings ±GLINT_PULSE_DEPTH at KILLER_PULSE_HZ. Pure.
 */
export function glintBrightness(glow: number, pulsing: boolean, timeSec: number): number {
  const steady = GLINT_BASE + GLINT_PER_GLOW * glow;
  return pulsing ? steady * (1 + GLINT_PULSE_DEPTH * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : steady;
}

/** Mist particles in the halo, per quality. */
export const HALO_MIST_COUNT: Readonly<Record<Quality, number>> = { High: 64, Low: 20 };

// ── Triangle budget ──────────────────────────────────────────────────

const PUPIL_SEGMENTS = 14;
const GLINT_SEGMENTS = { width: 8, height: 6 } as const;
const SHAFT_SEGMENTS = 24;
/** Boxes in the bench (cushion, board, four legs, two stretchers) and the skylight (four sides, two bars). */
const BENCH_BOXES = 8;
const SKYLIGHT_BOXES = 6;

/** Triangles this costume adds (models from MODEL_TRIANGLES, plus every procedural mesh). Pure. */
export function phantomTriangleEstimate(layout: RoomLayout): number {
  const portraits = phantomPortraits(layout).length;
  const sphere = 2 * GLINT_SEGMENTS.width * (GLINT_SEGMENTS.height - 1);
  return (
    portraits * MODEL_TRIANGLES.fancy_picture_frame_01 +
    portraits * 2 + // the painted planes
    portraits * 2 * PUPIL_SEGMENTS +
    MODEL_TRIANGLES.ArmChair_01 +
    MODEL_TRIANGLES.vintage_grandfather_clock_01 +
    BENCH_BOXES * 12 +
    SKYLIGHT_BOXES * 12 +
    2 + // the skylight glass
    SHAFT_SEGMENTS * 2 +
    HALO_GLINT_COUNT * sphere
  );
}

// ── Painting a portrait (browser only) ───────────────────────────────

/** Painted canvas width in pixels (height follows the canvas's shape). */
const PAINT_PX = 256;

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Paints one sitter on a 2D canvas: a murky Victorian bust in deep greys and
 * umber on a dark ground, side-lit from the upper left, with a lighter almond
 * where each eye is (the 3D pupils slide in those), yellowed varnish, fine
 * cracks and a dark vignette. PG-13: a plain, solemn sitter, nothing more.
 */
function paintPortrait(p: PhantomPortrait, sitter: Sitter): CanvasTexture {
  const { width: W, height: H } = canvasSize(p);
  const wpx = PAINT_PX;
  const hpx = Math.round((PAINT_PX * H) / W);
  const canvas = document.createElement("canvas");
  canvas.width = wpx;
  canvas.height = hpx;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const g = canvas.getContext("2d");
  if (!g) return texture;

  const k = wpx / W;
  const X = (x: number) => wpx / 2 + x * k;
  const Y = (y: number) => hpx / 2 - y * k;
  const L = (m: number) => m * k;
  const rand = seeded(sitter.seed ^ 0x5eed);
  const f = sitter.face;
  const [hx, hy] = f.head;
  const rx = f.headRx;
  const ry = f.headRy;
  const skinLight = sitter.skin;
  const skinMid = blend(sitter.skin, "#000000", 0.72);
  const skinDark = blend(sitter.skin, "#000000", 0.38);
  const coatLight = blend(sitter.coat, "#5a5048", 0.75);
  const hairColour = blend(sitter.coat, "#000000", 0.7);

  // The ground: a dim glow behind the head falling away to near black.
  const ground = g.createRadialGradient(X(hx - 0.2 * rx), Y(hy + 0.2 * ry), 0, X(hx), Y(hy), Math.max(wpx, hpx) * 0.8);
  ground.addColorStop(0, sitter.backdrop);
  ground.addColorStop(0.5, blend(sitter.backdrop, "#000000", 0.55));
  ground.addColorStop(1, "#060505");
  g.fillStyle = ground;
  g.fillRect(0, 0, wpx, hpx);

  // Brushwork in the ground.
  for (let i = 0; i < 260; i++) {
    const x = rand() * wpx;
    const y = rand() * hpx;
    const a = rand() * Math.PI;
    const len = 4 + rand() * 14;
    g.strokeStyle = rand() < 0.5 ? "rgba(0, 0, 0, 0.06)" : "rgba(120, 100, 80, 0.035)";
    g.lineWidth = 1 + rand() * 3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }

  // A bonnet or hood frames the face from behind.
  if (sitter.hair === "bonnet") {
    g.fillStyle = hairColour;
    g.beginPath();
    g.ellipse(X(hx), Y(hy + 0.12 * ry), L(rx * 1.38), L(ry * 1.3), 0, 0, Math.PI * 2);
    g.fill();
  }

  // Shoulders and coat, lit from the left.
  const neckY = hy - ry * 0.92;
  const shoulderY = hy - ry * 1.42;
  const sw = rx * 2.5;
  const coat = g.createLinearGradient(X(hx - sw), 0, X(hx + sw), 0);
  coat.addColorStop(0, coatLight);
  coat.addColorStop(0.55, sitter.coat);
  coat.addColorStop(1, "#050505");
  g.fillStyle = coat;
  g.beginPath();
  g.moveTo(X(hx - sw * 1.5), hpx + 2);
  g.quadraticCurveTo(X(hx - sw * 1.42), Y(shoulderY - 0.05 * ry), X(hx - sw * 0.92), Y(shoulderY));
  g.quadraticCurveTo(X(hx - sw * 0.45), Y(shoulderY + 0.2 * ry), X(hx - rx * 0.38), Y(neckY));
  g.lineTo(X(hx + rx * 0.38), Y(neckY));
  g.quadraticCurveTo(X(hx + sw * 0.45), Y(shoulderY + 0.2 * ry), X(hx + sw * 0.92), Y(shoulderY));
  g.quadraticCurveTo(X(hx + sw * 1.42), Y(shoulderY - 0.05 * ry), X(hx + sw * 1.5), hpx + 2);
  g.closePath();
  g.fill();

  // Neck.
  const neck = g.createLinearGradient(X(hx - rx * 0.4), 0, X(hx + rx * 0.4), 0);
  neck.addColorStop(0, skinMid);
  neck.addColorStop(1, skinDark);
  g.fillStyle = neck;
  g.fillRect(X(hx - rx * 0.36), Y(hy - ry * 0.55), L(rx * 0.72), L(ry * 0.5));

  // Collar.
  if (sitter.collar === "lace") {
    g.fillStyle = "#5f5a50";
    g.beginPath();
    g.ellipse(X(hx), Y(neckY - 0.08 * ry), L(rx * 1.05), L(ry * 0.26), 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(0, 0, 0, 0.25)";
    for (let i = -4; i <= 4; i++) {
      g.beginPath();
      g.arc(X(hx + (i / 4) * rx * 0.95), Y(neckY - 0.3 * ry), L(rx * 0.08), 0, Math.PI);
      g.fill();
    }
  } else if (sitter.collar === "cravat") {
    g.fillStyle = "#56534b";
    g.beginPath();
    g.moveTo(X(hx - rx * 0.42), Y(neckY + 0.04 * ry));
    g.lineTo(X(hx + rx * 0.42), Y(neckY + 0.04 * ry));
    g.lineTo(X(hx + rx * 0.12), Y(neckY - 0.85 * ry));
    g.lineTo(X(hx - rx * 0.12), Y(neckY - 0.85 * ry));
    g.closePath();
    g.fill();
    // Dark lapels over it.
    g.fillStyle = sitter.coat;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(X(hx + s * rx * 0.45), Y(neckY));
      g.lineTo(X(hx + s * rx * 0.2), Y(neckY - 1.0 * ry));
      g.lineTo(X(hx + s * rx * 1.1), Y(neckY - 0.9 * ry));
      g.closePath();
      g.fill();
    }
  } else {
    g.fillStyle = blend(sitter.coat, "#000000", 0.6);
    g.fillRect(X(hx - rx * 0.5), Y(neckY + 0.12 * ry), L(rx), L(ry * 0.28));
    g.fillStyle = "rgba(110, 105, 95, 0.35)";
    g.fillRect(X(hx - rx * 0.5), Y(neckY + 0.12 * ry), L(rx), Math.max(1, L(ry * 0.03)));
  }

  // The head: side-lit from the upper left.
  const face = g.createRadialGradient(X(hx - 0.35 * rx), Y(hy + 0.25 * ry), L(rx * 0.1), X(hx), Y(hy), L(ry * 1.05));
  face.addColorStop(0, skinLight);
  face.addColorStop(0.55, skinMid);
  face.addColorStop(1, skinDark);
  g.fillStyle = face;
  g.beginPath();
  g.ellipse(X(hx), Y(hy), L(rx), L(ry), 0, 0, Math.PI * 2);
  g.fill();

  // Hair.
  g.fillStyle = hairColour;
  if (sitter.hair === "parted" || sitter.hair === "bun") {
    g.beginPath();
    g.ellipse(X(hx), Y(hy + 0.45 * ry), L(rx * 1.06), L(ry * 0.62), 0, Math.PI, Math.PI * 2);
    g.fill();
    g.fillRect(X(hx - rx * 1.06), Y(hy + 0.45 * ry), L(rx * 0.24), L(ry * 0.5));
    g.fillRect(X(hx + rx * 0.82), Y(hy + 0.45 * ry), L(rx * 0.24), L(ry * 0.5));
    if (sitter.hair === "bun") {
      g.beginPath();
      g.arc(X(hx + 0.15 * rx), Y(hy + 1.12 * ry), L(rx * 0.42), 0, Math.PI * 2);
      g.fill();
    } else {
      g.strokeStyle = "rgba(90, 80, 70, 0.35)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(X(hx - 0.3 * rx), Y(hy + 1.05 * ry));
      g.lineTo(X(hx - 0.25 * rx), Y(hy + 0.55 * ry));
      g.stroke();
    }
  } else if (sitter.hair === "receding") {
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(X(hx + s * rx * 0.88), Y(hy + 0.05 * ry), L(rx * 0.2), L(ry * 0.55), 0, 0, Math.PI * 2);
      g.fill();
    }
  } else if (sitter.hair === "curls") {
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.05 + (0.9 * i) / 8);
      g.beginPath();
      g.arc(X(hx + Math.cos(a) * rx * 0.95), Y(hy + Math.sin(a) * ry * 0.82), L(rx * 0.27), 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // Bonnet band over the brow.
    g.beginPath();
    g.ellipse(X(hx), Y(hy + 0.7 * ry), L(rx * 1.1), L(ry * 0.45), 0, Math.PI, Math.PI * 2);
    g.fill();
  }

  // Features, soft-edged.
  g.filter = `blur(${Math.max(0.6, L(rx * 0.05))}px)`;
  // The shadow side of the face.
  g.fillStyle = "rgba(0, 0, 0, 0.28)";
  g.beginPath();
  g.ellipse(X(hx + 0.6 * rx), Y(hy - 0.1 * ry), L(rx * 0.45), L(ry * 0.8), 0, 0, Math.PI * 2);
  g.fill();
  for (const [ex, ey] of f.eyes) {
    // Socket and brow shadow.
    g.fillStyle = "rgba(20, 12, 8, 0.4)";
    g.beginPath();
    g.ellipse(X(ex), Y(ey + f.eyeH * 0.6), L(f.eyeW * 1.6), L(f.eyeH * 2.4), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.filter = `blur(${Math.max(0.4, L(f.eyeH * 0.15))}px)`;
  for (const [ex, ey] of f.eyes) {
    // The lighter almond the pupil moves in.
    g.fillStyle = blend("#b3ab9b", skinMid, 0.6);
    g.beginPath();
    g.ellipse(X(ex), Y(ey), L(f.eyeW), L(f.eyeH), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.filter = "none";
  g.strokeStyle = "rgba(15, 10, 8, 0.6)";
  g.lineWidth = Math.max(1, L(f.eyeH * 0.25));
  for (const [ex, ey] of f.eyes) {
    // A heavy upper lid.
    g.beginPath();
    g.ellipse(X(ex), Y(ey), L(f.eyeW * 1.02), L(f.eyeH * 1.05), 0, Math.PI * 1.08, Math.PI * 1.92);
    g.stroke();
  }
  // Nose and mouth.
  g.strokeStyle = "rgba(30, 18, 12, 0.4)";
  g.lineWidth = Math.max(1, L(rx * 0.05));
  g.beginPath();
  g.moveTo(X(hx + 0.06 * rx), Y(f.eyes[0][1] - f.eyeH));
  g.quadraticCurveTo(X(hx + 0.16 * rx), Y(hy - 0.3 * ry), X(hx + 0.02 * rx), Y(hy - 0.4 * ry));
  g.stroke();
  g.strokeStyle = "rgba(40, 20, 16, 0.55)";
  g.beginPath();
  g.moveTo(X(hx - 0.26 * rx), Y(hy - 0.6 * ry));
  g.quadraticCurveTo(X(hx), Y(hy - 0.64 * ry), X(hx + 0.26 * rx), Y(hy - 0.61 * ry));
  g.stroke();

  // Yellowed varnish, a faint sheen, fine cracks and a dark vignette.
  g.globalCompositeOperation = "multiply";
  g.fillStyle = rgba("#b9a27a", 0.55);
  g.fillRect(0, 0, wpx, hpx);
  g.globalCompositeOperation = "source-over";
  const sheen = g.createLinearGradient(0, 0, wpx * 0.7, hpx * 0.7);
  sheen.addColorStop(0, "rgba(255, 240, 210, 0.07)");
  sheen.addColorStop(0.45, "rgba(255, 240, 210, 0)");
  g.fillStyle = sheen;
  g.fillRect(0, 0, wpx, hpx);
  g.strokeStyle = "rgba(0, 0, 0, 0.18)";
  g.lineWidth = 0.6;
  for (let i = 0; i < 45; i++) {
    let x = rand() * wpx;
    let y = rand() * hpx;
    g.beginPath();
    g.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.5) * 18;
      y += (rand() - 0.5) * 18;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const vignette = g.createRadialGradient(wpx / 2, hpx / 2, Math.min(wpx, hpx) * 0.3, wpx / 2, hpx / 2, Math.max(wpx, hpx) * 0.72);
  vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
  vignette.addColorStop(1, "rgba(0, 0, 0, 0.7)");
  g.fillStyle = vignette;
  g.fillRect(0, 0, wpx, hpx);

  texture.needsUpdate = true;
  return texture;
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

/** A long pause (tab switch) must not jump the motion. */
const MAX_DELTA_SEC = 0.1;
const Y_AXIS = new Vector3(0, 1, 0);
/** Scratch objects for per-frame instance matrices (module level, so no hook value is ever mutated). */
const scratch = { matrix: new Matrix4(), position: new Vector3(), rotation: new Quaternion(), scale: new Vector3(), camera: new Vector3() };

function writeInstance(mesh: InstancedMesh, i: number, p: Vec3, yaw: number, sx: number, sy: number, sz: number): void {
  scratch.position.set(p[0], p[1], p[2]);
  scratch.rotation.setFromAxisAngle(Y_AXIS, yaw);
  scratch.scale.set(sx, sy, sz);
  mesh.setMatrixAt(i, scratch.matrix.compose(scratch.position, scratch.rotation, scratch.scale));
}

/** Keep the frame moulding; the painting replaces the model's own canvas. */
function frameOnly(meshName: string): boolean {
  return meshName !== "fancy_picture_frame_01_canvas";
}

/** Each gallery's own, slightly tarnished copy of the gilt (module level: stable for useManorModel). */
function tarnishFrame(root: Object3D): void {
  ignoreRaycasts(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material.clone();
    m.color.multiply(new Color("#8c8375"));
    m.roughness = Math.min(1, m.roughness * 1.15);
    o.material = m;
  });
}

/** A dusty, colder copy of the armchair's upholstery. */
function dustyChair(root: Object3D): void {
  ignoreRaycasts(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material.clone();
    m.color.multiply(new Color("#8e8d95"));
    o.material = m;
  });
}

/**
 * The model's own hands show about 10:37 (hallway/Hallway.tsx measured them:
 * the hour hand points 313° clockwise from 12, the minute hand 223°). The
 * clock faces +z, so a negative z rotation turns a hand clockwise.
 */
const HOUR_HAND_BASE_DEG = 313;
const MINUTE_HAND_BASE_DEG = 223;

/** Stops the gallery clock at 3:33. */
function stopAtThreeThirtyThree(root: Object3D): void {
  ignoreRaycasts(root);
  const turn = (hand: Object3D | undefined, baseDeg: number, wantDeg: number) => {
    if (hand) hand.rotation.z = -((wantDeg - baseDeg) * Math.PI) / 180;
  };
  turn(root.getObjectByName("vintage_grandfather_clock_01_HourHand"), HOUR_HAND_BASE_DEG, ((3 + 33 / 60) / 12) * 360);
  turn(root.getObjectByName("vintage_grandfather_clock_01_MinuteHand"), MINUTE_HAND_BASE_DEG, (33 / 60) * 360);
}

/** The painted canvases, one CanvasTexture each (disposed on unmount). */
function Paintings({ portraits }: { portraits: readonly PhantomPortrait[] }) {
  const textures = useMemo(() => portraits.map((p) => paintPortrait(p, portraitSitter(p))), [portraits]);
  useEffect(
    () => () => {
      for (const t of textures) t.dispose();
    },
    [textures],
  );
  return (
    <group name="phantom-paintings">
      {portraits.map((p, i) => {
        const { width, height } = canvasSize(p);
        return (
          <mesh
            key={p.index}
            name={`phantom-painting-${p.index}`}
            position={[...onPortrait(p, [0, 0, paintZ(p)])]}
            rotation={[0, p.yaw, 0]}
            raycast={() => undefined}
            receiveShadow
          >
            <planeGeometry args={[width, height]} />
            <meshStandardMaterial map={textures[i]} roughness={0.42} metalness={0} envMapIntensity={0.5} />
          </mesh>
        );
      })}
    </group>
  );
}

/** The portraits' pupils: one InstancedMesh, eased every frame towards the camera (still under reduced motion). */
function PortraitPupils({ layout, reducedMotion }: { layout: RoomLayout; reducedMotion: boolean }) {
  const eyes = useMemo(() => portraitEyes(layout), [layout]);
  const ref = useRef<InstancedMesh>(null);
  const gaze = useRef<Float32Array>(new Float32Array(0));
  const still = useLatest(reducedMotion);

  useFrame(({ camera }, delta) => {
    const mesh = ref.current;
    if (mesh === null) return;
    if (gaze.current.length !== eyes.length * 2) gaze.current = new Float32Array(eyes.length * 2);
    const g = gaze.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    // The camera in this mesh's frame, which is the room frame.
    const cam = mesh.worldToLocal(scratch.camera.copy(camera.position));
    const target: Vec3 | null = still.current ? null : [cam.x, cam.y, cam.z];
    eyes.forEach((eye, i) => {
      const [tx, ty] = portraitGaze(eye, target);
      if (target === null) {
        g[2 * i] = 0;
        g[2 * i + 1] = 0;
      } else {
        g[2 * i] = easeGaze(g[2 * i], tx, dt);
        g[2 * i + 1] = easeGaze(g[2 * i + 1], ty, dt);
      }
      const r = eye.pupilRadius;
      writeInstance(mesh, i, pupilCentre(eye, [g[2 * i], g[2 * i + 1]]), eye.yaw, r, r, 1);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={ref} name="phantom-pupils" args={[undefined, undefined, eyes.length]} frustumCulled={false} raycast={() => undefined}>
      <circleGeometry args={[1, PUPIL_SEGMENTS]} />
      <meshStandardMaterial color="#0b0908" roughness={0.3} metalness={0} />
    </instancedMesh>
  );
}

function Armchair({ shadows }: { shadows: boolean }) {
  const chair = useManorModel("ArmChair_01", { castShadow: shadows, prepare: dustyChair });
  return <primitive object={chair} name="phantom-armchair" position={[...PHANTOM_ARMCHAIR.position]} rotation={[0, PHANTOM_ARMCHAIR.yaw, 0]} />;
}

function GalleryClock({ shadows }: { shadows: boolean }) {
  const clock = useManorModel("vintage_grandfather_clock_01", { castShadow: shadows, prepare: stopAtThreeThirtyThree });
  return <primitive object={clock} name="phantom-clock" position={[...PHANTOM_CLOCK.position]} rotation={[0, PHANTOM_CLOCK.yaw, 0]} />;
}

/** A low gallery bench: dark oak frame and a cold, worn velvet cushion. */
function Bench() {
  const { centre, length, depth, seatY } = PHANTOM_BENCH;
  const wood = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", length, depth), { color: "#5a4a3e", roughness: 0.85 });
  const velvet = usePbrMaterial("dirty_carpet", tileRepeat("dirty_carpet", length, depth, 1.6), { color: "#3d465c", roughness: 1 });
  const legH = seatY - 0.13;
  const legX = length / 2 - 0.08;
  const legZ = depth / 2 - 0.05;
  return (
    <group name="phantom-bench" position={[centre[0], 0, centre[1]]}>
      <mesh position={[0, seatY - 0.04, 0]} material={velvet} receiveShadow raycast={() => undefined}>
        <boxGeometry args={[length - 0.04, 0.08, depth - 0.02]} />
      </mesh>
      <mesh position={[0, legH + 0.025, 0]} material={wood} receiveShadow raycast={() => undefined}>
        <boxGeometry args={[length, 0.05, depth]} />
      </mesh>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[sx * legX, legH / 2, sz * legZ]} material={wood} receiveShadow raycast={() => undefined}>
            <boxGeometry args={[0.06, legH, 0.06]} />
          </mesh>
        )),
      )}
      {[-1, 1].map((sz) => (
        <mesh key={sz} position={[0, 0.1, sz * legZ]} material={wood} raycast={() => undefined}>
          <boxGeometry args={[length - 0.2, 0.04, 0.04]} />
        </mesh>
      ))}
    </group>
  );
}

/** The skylight: a dark wooden frame with a cross bar and a pane of night sky. */
function Skylight({ layout }: { layout: RoomLayout }) {
  const { centre, width, depth, frame } = PHANTOM_SKYLIGHT;
  const wood = usePbrMaterial("dark_wooden_planks", [1, 0.2], { color: "#2e2620", roughness: 0.9 });
  const y = layout.height - frame / 2;
  return (
    <group name="phantom-skylight" position={[centre[0], 0, centre[1]]}>
      <mesh position={[0, layout.height - 0.012, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => undefined}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial color="#1a2438" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={`x${s}`} position={[s * (width / 2 - frame / 2), y, 0]} material={wood} raycast={() => undefined}>
          <boxGeometry args={[frame, frame, depth]} />
        </mesh>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={`z${s}`} position={[0, y, s * (depth / 2 - frame / 2)]} material={wood} raycast={() => undefined}>
          <boxGeometry args={[width, frame, frame]} />
        </mesh>
      ))}
      <mesh position={[0, y, 0]} material={wood} raycast={() => undefined}>
        <boxGeometry args={[0.04, 0.04, depth]} />
      </mesh>
      <mesh position={[0, y, 0]} material={wood} raycast={() => undefined}>
        <boxGeometry args={[width, 0.04, 0.04]} />
      </mesh>
    </group>
  );
}

function PhantomProps({ layout, quality, reducedMotion }: RoomCostumeContext) {
  const high = quality === "High";
  const portraits = useMemo(() => phantomPortraits(layout), [layout]);
  const frames = useMemo(() => portraits.map(frameTransform), [portraits]);
  return (
    <group name="phantom-props">
      <ModelInstances id="fancy_picture_frame_01" transforms={frames} include={frameOnly} prepare={tarnishFrame} name="phantom-frames" />
      <Paintings portraits={portraits} />
      <PortraitPupils layout={layout} reducedMotion={reducedMotion} />
      <Armchair shadows={high} />
      <GalleryClock shadows={high} />
      <Bench />
      <Skylight layout={layout} />
    </group>
  );
}

const SHAFT_VERTEX = /* glsl */ `
  uniform float uLength;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vAlong = position.y / uLength + 0.5;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewV = -mv.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

const SHAFT_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uStrength;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    // Brightest where the shaft is seen face-on, fading to nothing at its silhouette.
    float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
    float body = facing * facing;
    // Fades out just above the floor and thins towards the bottom.
    float along = smoothstep(0.0, 0.3, vAlong) * (0.5 + 0.5 * vAlong);
    gl_FragColor = vec4(uColour * uStrength * body * along, 1.0);
  }
`;

/** Peak strength of the moonbeam's shaft (additive, linear colour): faint haze, never a neon cone. */
const SHAFT_STRENGTH = 0.05;

function MoonShaftMesh({ layout, colour, shaftRef }: { layout: RoomLayout; colour: string; shaftRef: RefObject<Mesh | null> }) {
  const shaft = useMemo(() => moonShaft(layout), [layout]);
  const placement = useMemo(() => {
    const top = new Vector3(...shaft.top);
    const bottom = new Vector3(...shaft.bottom);
    const axis = top.clone().sub(bottom);
    const length = axis.length();
    const quaternion = new Quaternion().setFromUnitVectors(Y_AXIS, axis.normalize());
    const mid = top.clone().add(bottom).multiplyScalar(0.5);
    return { length, quaternion, mid: [mid.x, mid.y, mid.z] as [number, number, number] };
  }, [shaft.top, shaft.bottom]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: SHAFT_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: {
          uLength: { value: placement.length },
          uColour: { value: new Color(colour) },
          uStrength: { value: SHAFT_STRENGTH },
        },
      }),
    [placement.length, colour],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh
      ref={shaftRef}
      name="phantom-moon-shaft"
      position={placement.mid}
      quaternion={placement.quaternion}
      material={material}
      raycast={() => undefined}
      renderOrder={2}
    >
      <cylinderGeometry args={[shaft.topRadius, shaft.bottomRadius, placement.length, SHAFT_SEGMENTS, 1, true]} />
    </mesh>
  );
}

function PhantomLighting({ colour, quality, layout, reducedMotion, reducedScares }: RoomCostumeContext) {
  const spots = phantomLightSpots(quality, layout);
  const moonColour = blend(colour, "#e3ebf8", 0.24);
  const fillColour = blend(colour, "#6c7790", 0.3);
  const moonRef = useRef<SpotLight>(null);
  const targetRef = useRef<Object3D>(null);
  const shaftRef = useRef<Mesh>(null);
  const timeRef = useRef(0);
  const still = useLatest(reducedMotion || reducedScares);
  const moon = spots.find((s) => s.kind === "moon");
  const moonIntensity = moon?.intensity ?? 0;

  useLayoutEffect(() => {
    const light = moonRef.current;
    const target = targetRef.current;
    if (light && target) light.target = target;
  }, [quality]);

  useFrame((_, delta) => {
    if (!still.current) timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const k = moonDrift(timeRef.current, still.current);
    if (moonRef.current) moonRef.current.intensity = moonIntensity * k;
    const mat = shaftRef.current?.material;
    if (mat instanceof ShaderMaterial) mat.uniforms.uStrength.value = SHAFT_STRENGTH * k;
  });

  return (
    <group name="phantom-lighting">
      {spots.map((spot) =>
        spot.kind === "moon" ? (
          <group key="moon">
            <spotLight
              ref={moonRef}
              color={moonColour}
              position={[...spot.position]}
              intensity={spot.intensity}
              distance={spot.distance}
              angle={spot.angle}
              penumbra={spot.penumbra}
              decay={2}
            />
            <object3D ref={targetRef} position={[...(spot.target ?? MOON_TARGET)]} />
          </group>
        ) : (
          <pointLight
            key={spot.kind}
            color={spot.kind === "wash" ? moonColour : fillColour}
            position={[...spot.position]}
            intensity={spot.intensity}
            distance={spot.distance}
            decay={2}
          />
        ),
      )}
      <MoonShaftMesh layout={layout} colour={moonColour} shaftRef={shaftRef} />
    </group>
  );
}

const MIST_VERTEX = /* glsl */ `
  attribute vec4 seed;   // x: angle, y: radius share, z: height share, w: phase
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uAxis;
  varying float vBreath;
  void main() {
    float a = seed.x + uTime * (0.12 + 0.1 * seed.y);
    float r = 0.3 + 0.35 * seed.y;
    float y = 1.4 + 0.95 * seed.z + 0.04 * sin(uTime * 0.5 + seed.w);
    vec3 p = vec3(uAxis.x + sin(a) * r, y, uAxis.y + cos(a) * r);
    vBreath = 0.7 + 0.3 * sin(uTime * 0.6 + seed.w * 3.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * 80.0 / max(-mv.z, 0.3), 1.0, 160.0);
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying float vBreath;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    vec3 colour = vec3(0.022, 0.027, 0.04) + uColour * 0.035;
    gl_FragColor = vec4(colour, soft * soft * 0.3 * vBreath * uOpacity);
  }
`;

/** The dark mist halo round the veil and shoulders (frozen under reduced motion). */
function HaloMist({ count, colour, reducedMotion }: { count: number; colour: Color; reducedMotion: boolean }) {
  const pointsRef = useRef<Points>(null);
  const timeRef = useRef(0);
  const still = useLatest(reducedMotion);
  const geometry = useMemo(() => {
    const rand = seeded(0x4a10 + count);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seeds.set([rand() * Math.PI * 2, rand(), rand(), rand() * Math.PI * 2], i * 4);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("seed", new BufferAttribute(seeds, 4));
    return g;
  }, [count]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: MIST_VERTEX,
        fragmentShader: MIST_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1 },
          uAxis: { value: new Vector2(HALO_AXIS[0], HALO_AXIS[1]) },
          uColour: { value: colour.clone() },
          uOpacity: { value: 1 },
        },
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
  useFrame((state, delta) => {
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    if (!still.current) timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    mat.uniforms.uTime.value = timeRef.current;
    // The Ghost fades a feature through each material's opacity.
    mat.uniforms.uOpacity.value = mat.opacity;
    mat.uniforms.uPixelRatio.value = state.gl.getPixelRatio() * (state.size.height / 800);
  });
  if (count <= 0) return null;
  // frustumCulled off: the particles are placed in the shader.
  return <points ref={pointsRef} name="phantom-halo-mist" geometry={geometry} material={material} frustumCulled={false} raycast={() => null} renderOrder={3} />;
}

/**
 * The Phantom's feature: a dark mist halo round the veil, with half-open
 * pinpoint eyes floating in it. The halo sways slowly and the eyes blink;
 * both are still under reduced motion. Transparent, so the Ghost can fade it.
 */
function PhantomGhostFeature({ colour, glow, pulsing, reducedMotion, quality }: RoomCostumeContext) {
  const glintRef = useRef<InstancedMesh>(null);
  const matRef = useRef<MeshBasicMaterial>(null);
  const base = useMemo(() => mutedColour(colour, 0.7), [colour]);
  const live = useLatest({ glow, pulsing, reducedMotion });
  const timeRef = useRef(0);

  useFrame((_, delta) => {
    const { glow: g, pulsing: pulse, reducedMotion: still } = live.current;
    if (!still) timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const t = timeRef.current;
    if (matRef.current) matRef.current.color.copy(base).multiplyScalar(glintBrightness(g, pulse, t));
    const mesh = glintRef.current;
    if (mesh === null) return;
    haloGlints(t, still).forEach((glint, i) => {
      writeInstance(mesh, i, glint.position, 0, GLINT_RADIUS, GLINT_RADIUS * glint.open, GLINT_RADIUS);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="phantom-halo">
      <instancedMesh
        ref={glintRef}
        name="phantom-halo-eyes"
        args={[undefined, undefined, HALO_GLINT_COUNT]}
        frustumCulled={false}
        raycast={() => undefined}
        renderOrder={4}
      >
        <sphereGeometry args={[1, GLINT_SEGMENTS.width, GLINT_SEGMENTS.height]} />
        <meshBasicMaterial ref={matRef} color={base} transparent opacity={0.9} depthWrite={false} />
      </instancedMesh>
      <HaloMist count={HALO_MIST_COUNT[quality]} colour={base} reducedMotion={reducedMotion} />
    </group>
  );
}

export const phantomCostume: RoomCostume = {
  monsterType: "Phantom",
  surfaces: PHANTOM_SURFACES,
  // ROOM_FLOOR (camera/walk.ts) is ROOM_LAYOUT's floor; rooms/costumes.ts cannot be imported here (it imports this file).
  obstacles: phantomObstacles(ROOM_FLOOR),
  Props: PhantomProps,
  Lighting: PhantomLighting,
  GhostFeature: PhantomGhostFeature,
  ambientDrone: "phantom",
};
