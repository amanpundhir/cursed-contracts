"use client";

// Zombie costume: a damp, sickly cellar (Requirements 12.3, 12.5, 13.2;
// horror-design.md "Visual direction" and "Ghost visual rules"), rebuilt for
// the gritty PC-horror look with the local CC0 Poly Haven assets.
//
// What the room looks like:
// - Surfaces (the shell draws them, from ZOMBIE_SURFACES): full-height dark
//   brick walls (no wainscot), worn flagstones (the old_stone_wall set, dark
//   and a little glossy, as if damp), a stained plaster ceiling with dark oak
//   beams, dark oak skirting and door frame.
// - Barrels: seven CC0 `Barrel_01` (2,682 triangles each) as two
//   ModelInstances: a cluster of four in the back-right corner (one lying on
//   its side), two by the entrance on the right and one in the back-left
//   corner. They are 0.87 m tall, under the wall-text band (0.9 m), so they
//   may stand against the side walls below the notices.
// - Crates: dark-oak PBR boxes, one stack in the corner cluster and one low
//   stack left of the wraith, under the choice plaques (tops at 0.88 m, below
//   the lowest plaque at 1.09 m). From the spawn they frame the wraith: the
//   corner cluster on the right below the parchment, the crates and the
//   cellar door on the left.
// - The creaking cellar door: a plank door with iron straps in the back wall,
//   left of the wraith, that keeps creaking slowly open and easing shut. It
//   never slams; under reduced scares it opens less far, and under reduced
//   motion it stays ajar and still. Behind it is a pitch-dark void with a faint
//   sick-green seep: a sliver of light in the gap and low mist on the floor
//   (hallway/doorMist.ts), both stronger as the door opens.
// - A CC0 `caged_hanging_light` (22,893 triangles; an industrial cage lamp on
//   two chains, origin at the top of the chains) hangs from the back ceiling
//   beam above the door, swinging very slowly about its top (perfectly still
//   under reduced motion). Its bulbs glow through the emissive map and dim in
//   a slow, dying flicker (never brighter than steady; steady under reduced
//   scares or reduced motion).
// - Two dark, glossy puddles on the flagstones catch the flashlight.
//
// Lighting: the lamp's greenish-grey point light, swinging and flickering
// with it, and on High a faint green seep from the cellar door. Low keeps the
// lamp only. Neither casts shadows (the flashlight casts the only shadows).
//
// The wraith's feature (ZombieGhostFeature): two gaunt, shadowed arms reach
// out of the robe's sleeves at shoulder height, thin and bony, with long
// curled fingers, heavy iron shackles at the wrists and a short broken chain
// hanging from each. They sway slowly (still under reduced motion). A drift
// of small, sickly green-grey spores floats around the body (fewer on Low,
// frozen under reduced motion). The arms carry a faint inner glow in the
// muted monster colour that scales with the severity glow and pulses only
// when ctx.pulsing.
//
// Room frame (ROOM_LAYOUT, rooms/costumes.ts): origin at the floor centre, +y
// up, entrance at z = +5, back wall at z = -5, side walls at x = ±4, ceiling
// at 4 m. The pure helpers below (placements, prop boxes, obstacles, door,
// lamp, flicker and emissive maths, triangle estimate) are unit tested in
// tests/unit/game/zombieRoom.test.ts, including the shared keep-out rules
// (tests/unit/game/roomRules.ts).
//
// Assets load only through effects/manorAssets.ts (useManorModel,
// usePbrMaterial) and effects/ModelInstances.tsx. Geometry declared in JSX is
// disposed by React Three Fiber; geometry and materials made with `new` are
// disposed in effect cleanups. No prop blocks the crosshair.

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  type Group,
  type Object3D,
  type PointLight,
  type Points,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { MODEL_TRIANGLES } from "@/game/effects/assetIds";
import { tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
import ModelInstances, { type ModelTransform } from "@/game/effects/ModelInstances";
import { ROOM_FLOOR } from "@/game/camera/walk";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import { mutedColour } from "@/game/ghost/wraithMaterial";
import { createDoorCrack, createDoorMist, eerieTint } from "@/game/hallway/doorMist";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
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

/** The cellar's PBR surfaces: brick to the ceiling, damp flagstones, stained plaster, dark oak beams. */
export const ZOMBIE_SURFACES: RoomSurfaces = {
  floor: { texture: "old_stone_wall", tint: "#5d5f56", tileMetres: 1.6, roughness: 0.72 },
  wall: { texture: "dark_brick_wall", tint: "#8a8074", roughness: 0.95 },
  wainscot: null,
  ceiling: { texture: "damaged_plaster", tint: "#4d4f47" },
  beams: { texture: "dark_wooden_planks", tint: "#3b3229", roughness: 0.92 },
  trim: { texture: "dark_wooden_planks", tint: "#3a3027", roughness: 0.9 },
};

// ── Pure placement data (unit tested) ────────────────────────────────

/** The CC0 Barrel_01 model, measured from its file: radius and height (origin at the centre of its base). */
export const BARREL = { radius: 0.2815, height: 0.8734 } as const;
/** Barrels stand this far up, so the model's lowest vertex (y -0.0066) does not sink into the floor. */
const BARREL_LIFT = 0.007;

/** One barrel: standing upright (turned by `yaw`), or lying on its side with its axis along -x from (x, z). */
export interface BarrelSpot {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly lying?: boolean;
}

/** A crate: a dark-oak cube of side `size`, its base at `y`, turned by `yaw`. */
export interface CrateSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
  readonly yaw: number;
}

/** A puddle: an ellipse on the floor. */
export interface PuddleSpot {
  readonly x: number;
  readonly z: number;
  readonly radiusX: number;
  readonly radiusZ: number;
  readonly yaw: number;
}

/**
 * The creaking cellar door in the back wall, left of the wraith. The hinge is
 * the leaf's left edge (x = hingeX); the leaf runs towards +x and swings into
 * the room (+z).
 */
export const CELLAR_DOOR = { hingeX: -3.15, z: -4.93, width: 1.0, height: 2.1, thickness: 0.06 } as const;
/** The door's oak frame: jamb width and depth (out from the back wall). */
export const DOOR_FRAME = { thickness: 0.12, depth: 0.16 } as const;

/**
 * The caged hanging lamp. Its pivot (the top of its chains) is under the
 * shell's back ceiling beam (RoomShell: beams every 2.4 m at z ±1.2 and ±3.6,
 * 0.24 m deep, so the beam's underside is at 3.76 m), above and right of the
 * cellar door. The model is 1.16 m wide (x), 0.31 m deep and hangs 0.75 m.
 */
export const CAGED_LAMP = {
  pivot: [-2.0, 3.76, -3.6] as Vec3,
  halfWidth: 0.58,
  halfDepth: 0.16,
  drop: 0.75,
  /** The lamp's light hangs this far under the pivot, among the bulbs inside the cage. */
  lightDrop: 0.6,
} as const;

/** Everything the cellar's props are built from. */
export interface ZombiePlacements {
  /** The back-right cluster: cast shadows on High. */
  cornerBarrels: readonly BarrelSpot[];
  /** The other barrels: no shadows. */
  sideBarrels: readonly BarrelSpot[];
  crates: readonly CrateSpot[];
  puddles: readonly PuddleSpot[];
}

/** All prop placements for the cellar. Pure; depends only on the layout's walls. */
export function zombiePlacements(layout: RoomLayout): ZombiePlacements {
  const hw = layout.width / 2;
  const hd = layout.depth / 2;
  return {
    cornerBarrels: [
      { x: hw - 0.34, z: -hd + 0.34, yaw: 0.4 },
      { x: hw - 0.94, z: -hd + 0.32, yaw: 1.9 },
      { x: hw - 0.36, z: -hd + 0.94, yaw: 2.7 },
      // On its side in front of the cluster, its base towards the right wall.
      { x: hw - 1.05, z: -hd + 1.12, yaw: 0, lying: true },
    ],
    sideBarrels: [
      { x: hw - 0.34, z: hd - 1.58, yaw: 1.1 },
      { x: hw - 0.36, z: hd - 2.18, yaw: 2.4 },
      { x: -hw + 0.34, z: -hd + 0.38, yaw: 0.7 },
    ],
    crates: [
      // In the corner cluster, a small crate on a big one.
      { x: hw - 2.0, y: 0, z: -hd + 0.45, size: 0.6, yaw: 0.2 },
      { x: hw - 2.02, y: 0.6, z: -hd + 0.47, size: 0.36, yaw: -0.3 },
      // Left of the wraith, under the choice plaques (tops below 1.09 m).
      { x: -1.95, y: 0, z: -2.62, size: 0.56, yaw: 0.3 },
      { x: -1.97, y: 0.56, z: -2.6, size: 0.32, yaw: -0.4 },
    ],
    puddles: [
      { x: CELLAR_DOOR.hingeX + 0.6, z: -hd + 0.95, radiusX: 0.7, radiusZ: 0.36, yaw: 0.1 },
      { x: 1.15, z: 0.35, radiusX: 0.55, radiusZ: 0.3, yaw: -0.5 },
    ],
  };
}

/** The ModelInstances transform of a barrel. */
export function barrelTransform(b: BarrelSpot): ModelTransform {
  return b.lying
    ? // Rotating +90° about z turns the barrel's +y axis to -x; it rests on its staves.
      { position: [b.x, BARREL.radius + BARREL_LIFT, b.z], rotation: [0, b.yaw, Math.PI / 2] }
    : { position: [b.x, BARREL_LIFT, b.z], rotation: b.yaw };
}

/** A prop's 3D box in the room frame (the same fields as the room-rules PropBox). */
export interface ZombiePropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  allowInWallBand?: boolean;
}

function barrelBox(name: string, b: BarrelSpot): ZombiePropBox {
  const r = BARREL.radius;
  if (b.lying) {
    // Lying barrels are placed with yaw 0: the axis runs along -x from (x, z).
    return { name, minX: b.x - BARREL.height, maxX: b.x + 0.01, minY: 0, maxY: 2 * r + BARREL_LIFT, minZ: b.z - r, maxZ: b.z + r };
  }
  return { name, minX: b.x - r, maxX: b.x + r, minY: 0, maxY: BARREL.height + BARREL_LIFT, minZ: b.z - r, maxZ: b.z + r };
}

function crateBox(name: string, c: CrateSpot): ZombiePropBox {
  const half = (c.size / 2) * (Math.abs(Math.cos(c.yaw)) + Math.abs(Math.sin(c.yaw)));
  return { name, minX: c.x - half, maxX: c.x + half, minY: c.y, maxY: c.y + c.size, minZ: c.z - half, maxZ: c.z + half };
}

/**
 * Every prop as a box in the room frame, for the shared room rules: barrels,
 * crates, the door with its frame and its whole swing, the floor mist and
 * puddles, the lamp with its swing. Pure.
 */
export function zombiePropBoxes(layout: RoomLayout): ZombiePropBox[] {
  const p = zombiePlacements(layout);
  const d = CELLAR_DOOR;
  const ft = DOOR_FRAME.thickness;
  const backZ = -layout.depth / 2;
  const [lx, ly, lz] = CAGED_LAMP.pivot;
  // The lamp's lowest point moves sideways by drop × sin(swing) as it swings.
  const reachX = CAGED_LAMP.drop * Math.sin(LAMP_SWING.amplitudeZ) + 0.02;
  const reachZ = CAGED_LAMP.drop * Math.sin(LAMP_SWING.amplitudeX) + 0.02;
  const swingOut = d.width * Math.sin(DOOR_OPEN_ANGLE) + d.thickness;
  return [
    ...p.cornerBarrels.map((b, i) => barrelBox(`corner barrel ${i + 1}`, b)),
    ...p.sideBarrels.map((b, i) => barrelBox(`side barrel ${i + 1}`, b)),
    ...p.crates.map((c, i) => crateBox(`crate ${i + 1}`, c)),
    { name: "door frame", minX: d.hingeX - ft, maxX: d.hingeX + d.width + ft, minY: 0, maxY: d.height + ft, minZ: backZ, maxZ: backZ + DOOR_FRAME.depth },
    { name: "door swing", minX: d.hingeX, maxX: d.hingeX + d.width + d.thickness, minY: 0, maxY: d.height + 0.02, minZ: backZ, maxZ: d.z + swingOut },
    { name: "door mist", minX: DOOR_MIST.x - DOOR_MIST.width / 2, maxX: DOOR_MIST.x + DOOR_MIST.width / 2, minY: 0, maxY: 0.02, minZ: backZ, maxZ: backZ + DOOR_MIST.depth },
    ...p.puddles.map((q, i) => ({
      name: `puddle ${i + 1}`,
      minX: q.x - q.radiusX,
      maxX: q.x + q.radiusX,
      minY: 0,
      maxY: 0.01,
      minZ: q.z - q.radiusX,
      maxZ: q.z + q.radiusX,
    })),
    {
      name: "caged lamp",
      minX: lx - CAGED_LAMP.halfWidth - reachX,
      maxX: lx + CAGED_LAMP.halfWidth + reachX,
      minY: ly - CAGED_LAMP.drop,
      maxY: layout.height,
      minZ: lz - CAGED_LAMP.halfDepth - reachZ,
      maxZ: lz + CAGED_LAMP.halfDepth + reachZ,
    },
  ];
}

/**
 * The props the player walks around (camera/walk.ts): each is against a wall
 * or leaves a walkway of 1.1 m or more. `floor` is the room's floor size.
 */
export function zombieObstacles(floor: { width: number; depth: number }): WalkObstacle[] {
  const hw = floor.width / 2;
  const hd = floor.depth / 2;
  return [
    // The back-right cluster of barrels and crates.
    { minX: hw - 2.4, maxX: hw, minZ: -hd, maxZ: -hd + 1.45 },
    // The two barrels by the entrance, against the right wall.
    { minX: hw - 0.7, maxX: hw, minZ: hd - 2.5, maxZ: hd - 1.25 },
    // The back-left barrel and the cellar door's swing.
    { minX: -hw, maxX: CELLAR_DOOR.hingeX + CELLAR_DOOR.width + 0.1, minZ: -hd, maxZ: -hd + 0.85 },
    // The low crates left of the wraith.
    { minX: -2.32, maxX: -1.58, minZ: -3.0, maxZ: -2.25 },
  ];
}

// ── The creaking door (pure, unit tested) ───────────────────────────

/** The door's resting angle: never quite shut. */
export const DOOR_REST_ANGLE = 0.05;
/** How far it creaks open, in radians. */
export const DOOR_OPEN_ANGLE = 0.8;
/** How far it creaks open under reduced scares (a smaller, calmer swing). */
export const DOOR_GENTLE_OPEN_ANGLE = 0.5;
/** The fixed angle under reduced motion: left ajar, never moving. */
export const DOOR_AJAR_ANGLE = 0.3;
/** One creak cycle: rest, creak open, hold, ease shut, rest. */
export const DOOR_CYCLE_SEC = 10;
const DOOR_OPEN_START = 1.5;
const DOOR_OPEN_END = 5;
const DOOR_CLOSE_START = 6.5;
const DOOR_CLOSE_END = 9.3;

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
/** Smooth ease in and out on 0..1. */
function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

/**
 * The door's opening angle (radians, 0 = shut) `timeSec` into the room. It
 * rests nearly shut, creaks open over 3.5 s in small stutters (the speed dips
 * but never reverses), holds, eases shut over 2.8 s, and repeats. It never
 * slams: both ends of every move ease in and out. Under reduced motion it is
 * fixed at DOOR_AJAR_ANGLE; under reduced scares it opens less far.
 */
export function cellarDoorAngle(timeSec: number, reducedMotion: boolean, reducedScares: boolean): number {
  if (reducedMotion) return DOOR_AJAR_ANGLE;
  const open = reducedScares ? DOOR_GENTLE_OPEN_ANGLE : DOOR_OPEN_ANGLE;
  const t = ((timeSec % DOOR_CYCLE_SEC) + DOOR_CYCLE_SEC) % DOOR_CYCLE_SEC;
  if (t < DOOR_OPEN_START) return DOOR_REST_ANGLE;
  if (t < DOOR_OPEN_END) {
    const p = (t - DOOR_OPEN_START) / (DOOR_OPEN_END - DOOR_OPEN_START);
    // The stutter term keeps p strictly increasing (0.035 · 8π < 1).
    const creaky = p + 0.035 * Math.sin(8 * Math.PI * p);
    return DOOR_REST_ANGLE + (open - DOOR_REST_ANGLE) * smooth(creaky);
  }
  if (t < DOOR_CLOSE_START) return open;
  if (t < DOOR_CLOSE_END) {
    const p = (t - DOOR_CLOSE_START) / (DOOR_CLOSE_END - DOOR_CLOSE_START);
    return open - (open - DOOR_REST_ANGLE) * smooth(p);
  }
  return DOOR_REST_ANGLE;
}

/** The seep from the cellar grows as the door opens: 40 % when shut, 100 % fully open. Never above 1. */
export function doorwayGlow(angle: number): number {
  return 0.4 + 0.6 * clamp01(angle / DOOR_OPEN_ANGLE);
}

/** The free edge of the leaf (room frame, x and z) at `angle`: where it reaches into the room. */
export function doorFreeEdge(angle: number): { x: number; z: number } {
  return { x: CELLAR_DOOR.hingeX + CELLAR_DOOR.width * Math.cos(angle), z: CELLAR_DOOR.z + CELLAR_DOOR.width * Math.sin(angle) };
}

/** Low floor mist creeping out under the door, in the room frame. */
const DOOR_MIST = { x: CELLAR_DOOR.hingeX + CELLAR_DOOR.width / 2, width: 1.4, depth: 1.1 } as const;
/** The gap (the leaf's free edge at rest) across the mist plane, 0 … 1. */
const DOOR_MIST_GAP_U = 0.5 + CELLAR_DOOR.width / 2 / DOOR_MIST.width;
/** Mist and sliver strength at full glow (doorwayGlow 1). Faint: a hint, never a neon panel. */
const DOOR_MIST_STRENGTH = 0.11;
const DOOR_CRACK_STRENGTH = 0.28;

// ── The caged lamp (pure, unit tested) ──────────────────────────────

/** The lamp's slow pendulum: amplitudes (radians) and periods (seconds) about x and z. */
export const LAMP_SWING = { amplitudeX: 0.05, periodX: 4.6, amplitudeZ: 0.018, periodZ: 6.7 } as const;

/**
 * The lamp's swing about its pivot at `timeSec`: a slow rock about x (the
 * lamp nods towards and away from the player) and a smaller one about z.
 * Exactly still under reduced motion.
 */
export function lampSwing(timeSec: number, reducedMotion: boolean): { x: number; z: number } {
  if (reducedMotion) return { x: 0, z: 0 };
  return {
    x: LAMP_SWING.amplitudeX * Math.sin((2 * Math.PI * timeSec) / LAMP_SWING.periodX),
    z: LAMP_SWING.amplitudeZ * Math.sin((2 * Math.PI * timeSec) / LAMP_SWING.periodZ + 1.1),
  };
}

/** Lowest brightness of the lamp's flicker, as a share of steady. */
export const LAMP_FLICKER_MIN = 0.66;

/**
 * The lamp's dying-bulb flicker, LAMP_FLICKER_MIN … 1: a slow, uneven buzz
 * and now and then a soft dip, all smooth (no steps, so no flashes). It only
 * dims: never brighter than steady. Exactly 1 when `steady` (reduced scares
 * or reduced motion).
 */
export function lampFlicker(timeSec: number, steady: boolean): number {
  if (steady) return 1;
  const buzz = 0.95 + 0.025 * Math.sin(timeSec * 3.1) + 0.025 * Math.sin(timeSec * 7.3 + 1.2);
  const dip = Math.max(0, Math.sin(timeSec * 0.7 + 0.4)) ** 30 * 0.26;
  return Math.min(1, Math.max(LAMP_FLICKER_MIN, buzz - dip));
}

/** One of the room's own point lights. */
export interface CellarLightSpot {
  readonly kind: "lamp" | "seep";
  /** Where the light is when everything is still (the lamp light swings about CAGED_LAMP.pivot). */
  readonly position: Vec3;
  readonly intensity: number;
  readonly distance: number;
}

/**
 * The room's point lights. "High": the caged lamp's light and a faint green
 * seep at the cellar door (2 lights). "Low": the lamp only, a little brighter.
 * Intensities are physical (candela, decay 2) and dim: the flashlight does
 * the real work.
 */
export function zombieLightSpots(quality: Quality): readonly CellarLightSpot[] {
  const [px, py, pz] = CAGED_LAMP.pivot;
  const lampAt: Vec3 = [px, py - CAGED_LAMP.lightDrop, pz];
  if (quality === "Low") return [{ kind: "lamp", position: lampAt, intensity: 6.5, distance: 10 }];
  return [
    { kind: "lamp", position: lampAt, intensity: 5.5, distance: 9 },
    { kind: "seep", position: [DOOR_MIST.x, 0.55, CELLAR_DOOR.z + 0.25], intensity: 1.3, distance: 3.4 },
  ];
}

/** A whisper of sick green-grey fill, so the brick never goes fully flat black. */
export const ZOMBIE_AMBIENT_INTENSITY = 0.06;

// ── The ghost's reaching arms (pure, unit tested) ───────────────────

/** Upper arm and forearm length, in metres. */
export const ARM_UPPER_LENGTH = 0.42;
export const ARM_FORE_LENGTH = 0.4;
/** From the wrist to the fingertips (palm and straight fingers). */
export const ARM_HAND_REACH = 0.26;
/** Where the arms start, in the ghost frame (x for the right arm): inside the robe, just under the shoulders. */
export const ARM_SHOULDER: Vec3 = [GHOST_SHAPE.shoulderHalfWidth - 0.06, GHOST_SHAPE.shoulderY - 0.04, 0];

/** Joint angles of one arm (radians, three.js Euler XYZ). */
export interface ArmPose {
  /** Shoulder: negative x swings the arm forward (+z); z tilts it outwards. */
  readonly shoulderX: number;
  readonly shoulderZ: number;
  /** Elbow and wrist bend about x (negative lifts the forearm, positive drops the hand). */
  readonly elbowX: number;
  readonly wristX: number;
  /** Finger curl at the knuckles (positive curls them down). */
  readonly curl: number;
  /** Swing of the broken chain under the shackle. */
  readonly chain: number;
}

const ARM_SWAY_HZ = 0.2;

/**
 * The pose of the arm on `side` (-1 left, +1 right) at `timeSec`: reaching
 * forward out of the sleeves at shoulder height, the forearms level, the hands
 * drooping and the long fingers curled. The arms sway slowly, each lower joint
 * lagging the one above, and the fingers flex; the two arms are out of step.
 * Fixed under reduced motion.
 */
export function armPose(side: -1 | 1, timeSec: number, reducedMotion: boolean): ArmPose {
  const base: ArmPose = { shoulderX: -1.35, shoulderZ: side * 0.14, elbowX: -0.3, wristX: 0.22, curl: 0.32, chain: 0 };
  if (reducedMotion) return base;
  const w = 2 * Math.PI * ARM_SWAY_HZ * timeSec + (side === 1 ? 2.1 : 0);
  return {
    shoulderX: base.shoulderX + 0.07 * Math.sin(w),
    shoulderZ: base.shoulderZ + side * 0.03 * Math.sin(w * 0.6 + 0.7),
    elbowX: base.elbowX + 0.09 * Math.sin(w - 0.8),
    wristX: base.wristX + 0.08 * Math.sin(w - 1.6),
    curl: base.curl + 0.12 * Math.sin(w * 1.7 + 0.5),
    chain: 0.12 * Math.sin(w * 1.3 - 0.4),
  };
}

type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

/** The rotation matrix of a three.js Euler (order XYZ): Rx · Ry · Rz, row-major. */
function eulerXYZ(ax: number, ay: number, az: number): Mat3 {
  const [a, b] = [Math.cos(ax), Math.sin(ax)];
  const [c, d] = [Math.cos(ay), Math.sin(ay)];
  const [e, f] = [Math.cos(az), Math.sin(az)];
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c];
}
function mul(m: Mat3, n: Mat3): Mat3 {
  const r = (i: number, j: number) => m[i * 3] * n[j] + m[i * 3 + 1] * n[3 + j] + m[i * 3 + 2] * n[6 + j];
  return [r(0, 0), r(0, 1), r(0, 2), r(1, 0), r(1, 1), r(1, 2), r(2, 0), r(2, 1), r(2, 2)];
}
/** p + m · (0, -length, 0): one bone hanging down its own -y axis. */
function along(p: Vec3, m: Mat3, length: number): Vec3 {
  return [p[0] - m[1] * length, p[1] - m[4] * length, p[2] - m[7] * length];
}

/**
 * Where an arm's joints are in the ghost frame for `pose` (forward
 * kinematics, matching the component's groups): shoulder, elbow, wrist and
 * the tip of the straightened hand.
 */
export function armJoints(side: -1 | 1, pose: ArmPose): { shoulder: Vec3; elbow: Vec3; wrist: Vec3; tip: Vec3 } {
  const shoulder: Vec3 = [side * ARM_SHOULDER[0], ARM_SHOULDER[1], ARM_SHOULDER[2]];
  const rs = eulerXYZ(pose.shoulderX, 0, pose.shoulderZ);
  const elbow = along(shoulder, rs, ARM_UPPER_LENGTH);
  const re = mul(rs, eulerXYZ(pose.elbowX, 0, 0));
  const wrist = along(elbow, re, ARM_FORE_LENGTH);
  const rw = mul(re, eulerXYZ(pose.wristX, 0, 0));
  return { shoulder, elbow, wrist, tip: along(wrist, rw, ARM_HAND_REACH) };
}

/** The arms' emissive at the steady glow: a base plus a share per unit of severityGlow. */
export const LIMB_EMISSIVE_BASE = 0.04;
export const LIMB_EMISSIVE_PER_GLOW = 0.14;

/**
 * Emissive intensity of the arms: steady at BASE + PER_GLOW × glow; when
 * `pulsing` (a Killer with reduced motion off) the glow part swells between
 * 75 % and 100 % at KILLER_PULSE_HZ. Never above the steady value.
 */
export function limbEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return LIMB_EMISSIVE_BASE + LIMB_EMISSIVE_PER_GLOW * g;
}

/**
 * Brightness of the spores (a multiplier on their muted colour), the same
 * way: faint, well under the bloom threshold, pulsing only when `pulsing`.
 */
export function sporeBrightness(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.2 + 0.16 * g;
}

/** Spore particles per quality. */
export const ZOMBIE_SPORE_COUNT: Readonly<Record<Quality, number>> = { High: 90, Low: 30 };

// ── Geometry sizes shared by the components and the triangle estimate ──

const SEG = {
  sleeve: 8,
  upper: 6,
  joint: [6, 4] as const,
  bone: 5,
  palm: [7, 5] as const,
  finger: 5,
  shackle: [6, 14] as const,
  link: [4, 10] as const,
  knuckle: 6,
  ring: [6, 12] as const,
  puddle: 24,
} as const;

/** Fingers of a hand: x offset on the palm, knuckle-to-tip length and sideways splay. */
const FINGERS = [
  { x: -0.027, length: 0.17, splay: -0.12 },
  { x: -0.009, length: 0.19, splay: -0.04 },
  { x: 0.009, length: 0.185, splay: 0.04 },
  { x: 0.027, length: 0.155, splay: 0.12 },
] as const;
const PALM_LENGTH = 0.07;
const THUMB_LENGTH = 0.11;
const CHAIN_LINKS = 3;

/** Triangles of three.js geometry, from its segment counts. */
const tri = {
  box: 12,
  plane: 2,
  circle: (segments: number) => segments,
  cylinder: (radial: number, capped = true) => radial * 2 + (capped ? radial * 2 : 0),
  sphere: (w: number, h: number) => 2 * w * (h - 1),
  torus: (radial: number, tubular: number) => 2 * radial * tubular,
};

/** Triangles in the ghost feature (both arms; the spores are points, not triangles). */
export function zombieFeatureTriangles(): number {
  const fingers = (FINGERS.length + 1) * 2 * tri.cylinder(SEG.finger);
  const arm =
    tri.cylinder(SEG.sleeve, false) +
    tri.cylinder(SEG.upper) +
    2 * tri.sphere(...SEG.joint) +
    2 * tri.cylinder(SEG.bone) +
    tri.sphere(...SEG.palm) +
    fingers +
    tri.torus(...SEG.shackle) +
    CHAIN_LINKS * tri.torus(...SEG.link);
  return 2 * arm;
}

/** Triangles in the procedural props (door, frame, seep planes, crates, puddles, the lamp's hook). */
function proceduralPropTriangles(): number {
  const door =
    3 * tri.box + // planks
    3 * tri.box + // straps
    3 * tri.cylinder(SEG.knuckle) + // hinge knuckles
    tri.box + // handle plate
    tri.torus(...SEG.ring) + // ring handle
    3 * tri.box + // frame
    3 * tri.plane; // void, sliver, mist
  const crates = 4 * tri.box;
  const puddles = 2 * tri.circle(SEG.puddle);
  return door + crates + puddles + tri.box;
}

/**
 * The room's added triangles: the glTF models (MODEL_TRIANGLES × copies),
 * the procedural props and the ghost feature. Must stay within
 * ROOM_PROP_TRIANGLE_BUDGET (rooms/roomGeometry.ts).
 */
export function zombieTriangleEstimate(layout: RoomLayout = ZOMBIE_ESTIMATE_LAYOUT): number {
  const p = zombiePlacements(layout);
  const barrels = p.cornerBarrels.length + p.sideBarrels.length;
  return (
    barrels * MODEL_TRIANGLES.Barrel_01 +
    MODEL_TRIANGLES.caged_hanging_light +
    proceduralPropTriangles() +
    zombieFeatureTriangles()
  );
}

/** Only the walls matter for counting props; the shared floor size is enough. */
const ZOMBIE_ESTIMATE_LAYOUT: RoomLayout = {
  width: ROOM_FLOOR.width,
  depth: ROOM_FLOOR.depth,
  height: 4,
  ghostSpot: [0, 0, -3],
  ghostClearRadius: 1.3,
  parchmentSpot: [0, 0, 0],
  wallTextMinY: 0.9,
  wallTextMaxY: 2.7,
  wallTextDepth: 0.5,
};

// ── Colours ──────────────────────────────────────────────────────────

const DOOR_TINT = "#5b4b3d";
const FRAME_TINT = "#43372c";
const CRATE_TINT = "#6a5848";
const IRON: HexColour = "#24231f";
const PUDDLE: HexColour = "#090b08";
/** Lamp light: grey-white tungsten, pulled a little towards the sick green. */
const LAMP_WHITE: HexColour = "#d6d3c2";
/** The lamp's bulbs (its emissive map), bright enough to bloom. */
const LAMP_BULB: HexColour = "#e4e8c6";
const LAMP_EMISSIVE = 2.6;
/** The arms: near-black, ashen; the robe's sleeves the wraith's charcoal. */
const LIMB: HexColour = "#181a16";
const SLEEVE: HexColour = "#1c1c20";

const MAX_DELTA_SEC = 0.1;
const NO_RAYCAST = () => undefined;

// ── Props ────────────────────────────────────────────────────────────

/** Each lamp's own copy of its material, lit through the emissive map so it can flicker. */
function lightLamp(root: Object3D): void {
  root.traverse((o) => {
    o.raycast = NO_RAYCAST;
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material.clone();
    m.emissive.set(LAMP_BULB);
    m.emissiveIntensity = LAMP_EMISSIVE;
    m.name = "zombie-lamp-lit";
    o.material = m;
  });
}

function setEmissive(materials: readonly MeshStandardMaterial[], intensity: number): void {
  for (const m of materials) m.emissiveIntensity = intensity;
}

/** The caged lamp on its chains, swinging about its pivot and flickering. */
function CagedLamp({ steady, reducedMotion }: { steady: boolean; reducedMotion: boolean }) {
  const lamp = useManorModel("caged_hanging_light", { castShadow: false, prepare: lightLamp });
  const swingRef = useRef<Group>(null);
  const litRef = useRef<MeshStandardMaterial[]>([]);
  useEffect(() => {
    const found: MeshStandardMaterial[] = [];
    lamp.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.name === "zombie-lamp-lit") found.push(o.material);
    });
    litRef.current = found;
  }, [lamp]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const s = lampSwing(t, reducedMotion);
    swingRef.current?.rotation.set(s.x, 0, s.z);
    const k = lampFlicker(t, steady);
    setEmissive(litRef.current, LAMP_EMISSIVE * k);
  });
  return (
    <group name="zombie-lamp" position={[...CAGED_LAMP.pivot]}>
      {/* An iron hook under the beam */}
      <mesh position={[0, -0.02, 0]} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.08, 0.04, 0.08]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.6} />
      </mesh>
      <group ref={swingRef}>
        <primitive object={lamp} />
      </group>
    </group>
  );
}

/** Three vertical planks across the door leaf (x centres from the hinge). */
const PLANK_GAP = 0.012;
const PLANK_WIDTH = (CELLAR_DOOR.width - 2 * PLANK_GAP) / 3;
const PLANK_XS = [0, 1, 2].map((i) => PLANK_WIDTH / 2 + i * (PLANK_WIDTH + PLANK_GAP));
const STRAP_YS = [0.32, 1.05, 1.78] as const;

/** The creaking cellar door: oak frame, a dark void with a faint green seep, and the leaf on its hinge. */
function CellarDoor({ colour, reducedMotion, reducedScares, layout, quality }: RoomCostumeContext) {
  const d = CELLAR_DOOR;
  const ft = DOOR_FRAME.thickness;
  const backZ = -layout.depth / 2;
  const leafWood = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", d.width, d.height), {
    color: DOOR_TINT,
    roughness: 0.92,
  });
  const frameWood = usePbrMaterial("dark_wooden_planks", [0.08, 1.1], { color: FRAME_TINT, roughness: 0.9 });
  const tint = eerieTint(colour, 0.6);
  const mist = useMemo(() => createDoorMist(tint, DOOR_MIST_GAP_U), [tint]);
  const crack = useMemo(() => createDoorCrack(tint, 1), [tint]);
  useEffect(
    () => () => {
      mist.dispose();
      crack.dispose();
    },
    [mist, crack],
  );

  const hingeRef = useRef<Group>(null);
  const mistMeshRef = useRef<Mesh>(null);
  const crackMeshRef = useRef<Mesh>(null);
  const driftRef = useRef(0);
  useFrame(({ clock }, delta) => {
    if (!reducedMotion) driftRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const angle = cellarDoorAngle(clock.elapsedTime, reducedMotion, reducedScares);
    // A negative turn about y swings the leaf's free edge (+x) into the room (+z).
    if (hingeRef.current) hingeRef.current.rotation.y = -angle;
    const k = doorwayGlow(angle);
    for (const [mesh, strength] of [
      [mistMeshRef.current, DOOR_MIST_STRENGTH],
      [crackMeshRef.current, DOOR_CRACK_STRENGTH],
    ] as const) {
      const m = mesh?.material;
      if (!(m instanceof ShaderMaterial)) continue;
      m.uniforms.uStrength.value = strength * k;
      m.uniforms.uTime.value = driftRef.current;
    }
  });

  const centreX = d.hingeX + d.width / 2;
  const startAngle = cellarDoorAngle(0, reducedMotion, reducedScares);
  return (
    <group name="zombie-cellar-door">
      {/* Frame: two jambs and a header, proud of the brick */}
      {[d.hingeX - ft / 2, d.hingeX + d.width + ft / 2].map((x) => (
        <mesh key={x} position={[x, (d.height + ft) / 2, backZ + DOOR_FRAME.depth / 2]} material={frameWood} receiveShadow raycast={NO_RAYCAST}>
          <boxGeometry args={[ft, d.height + ft, DOOR_FRAME.depth]} />
        </mesh>
      ))}
      <mesh position={[centreX, d.height + ft / 2, backZ + DOOR_FRAME.depth / 2]} material={frameWood} receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[d.width + 2 * ft, ft, DOOR_FRAME.depth]} />
      </mesh>

      {/* The dark beyond, and a faint sick-green sliver seeping through the gap */}
      <mesh position={[centreX, d.height / 2, backZ + 0.012]} raycast={NO_RAYCAST}>
        <planeGeometry args={[d.width, d.height]} />
        <meshBasicMaterial color="#030503" />
      </mesh>
      <mesh ref={crackMeshRef} position={[centreX, d.height / 2, backZ + 0.02]} material={crack} raycast={NO_RAYCAST}>
        <planeGeometry args={[d.width, d.height]} />
      </mesh>
      <mesh
        ref={mistMeshRef}
        position={[DOOR_MIST.x, 0.012, backZ + DOOR_MIST.depth / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={mist}
        raycast={NO_RAYCAST}
      >
        <planeGeometry args={[DOOR_MIST.width, DOOR_MIST.depth]} />
      </mesh>

      {/* The leaf on its hinge */}
      <group ref={hingeRef} position={[d.hingeX, 0, d.z]} rotation={[0, -startAngle, 0]}>
        {PLANK_XS.map((x) => (
          <mesh key={x} position={[x, d.height / 2 + 0.01, 0]} material={leafWood} castShadow={quality === "High"} receiveShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[PLANK_WIDTH, d.height, d.thickness]} />
          </mesh>
        ))}
        {STRAP_YS.map((y) => (
          <group key={y}>
            <mesh position={[d.width / 2 - 0.03, y, d.thickness / 2 + 0.007]} raycast={NO_RAYCAST}>
              <boxGeometry args={[d.width - 0.1, 0.07, 0.014]} />
              <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.55} />
            </mesh>
            <mesh position={[-0.01, y, 0]} raycast={NO_RAYCAST}>
              <cylinderGeometry args={[0.022, 0.022, 0.12, SEG.knuckle]} />
              <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.55} />
            </mesh>
          </group>
        ))}
        <mesh position={[d.width - 0.13, 1.0, d.thickness / 2 + 0.008]} raycast={NO_RAYCAST}>
          <boxGeometry args={[0.07, 0.12, 0.012]} />
          <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.55} />
        </mesh>
        <mesh position={[d.width - 0.13, 0.95, d.thickness / 2 + 0.03]} raycast={NO_RAYCAST}>
          <torusGeometry args={[0.05, 0.01, SEG.ring[0], SEG.ring[1]]} />
          <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.5} />
        </mesh>
      </group>
    </group>
  );
}

function ZombieProps(ctx: RoomCostumeContext) {
  const { layout, quality, reducedMotion, reducedScares } = ctx;
  const high = quality === "High";
  const p = useMemo(() => zombiePlacements(layout), [layout]);
  const cornerBarrels = useMemo(() => p.cornerBarrels.map(barrelTransform), [p]);
  const sideBarrels = useMemo(() => p.sideBarrels.map(barrelTransform), [p]);
  const crateWood = usePbrMaterial("dark_wooden_planks", [0.32, 0.32], { color: CRATE_TINT, roughness: 0.92 });

  return (
    <group name="zombie-props">
      <ModelInstances id="Barrel_01" transforms={cornerBarrels} castShadow={high} name="zombie-barrels-corner" />
      <ModelInstances id="Barrel_01" transforms={sideBarrels} name="zombie-barrels-side" />

      {p.crates.map((c) => (
        <mesh
          key={`${c.x}-${c.y}`}
          position={[c.x, c.y + c.size / 2, c.z]}
          rotation={[0, c.yaw, 0]}
          material={crateWood}
          receiveShadow
          raycast={NO_RAYCAST}
        >
          <boxGeometry args={[c.size, c.size, c.size]} />
        </mesh>
      ))}

      {/* Dark, still water on the flagstones: glossy, so the flashlight glints in it */}
      {p.puddles.map((q) => (
        <mesh
          key={q.x}
          position={[q.x, 0.003, q.z]}
          rotation={[-Math.PI / 2, 0, q.yaw]}
          scale={[q.radiusX, q.radiusZ, 1]}
          receiveShadow
          raycast={NO_RAYCAST}
        >
          <circleGeometry args={[1, SEG.puddle]} />
          <meshStandardMaterial
            color={PUDDLE}
            roughness={0.05}
            metalness={0.1}
            envMapIntensity={1.4}
            transparent
            opacity={0.8}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-4}
          />
        </mesh>
      ))}

      <CellarDoor {...ctx} />
      <CagedLamp steady={reducedScares || reducedMotion} reducedMotion={reducedMotion} />
    </group>
  );
}

// ── Lighting ─────────────────────────────────────────────────────────

/** The lamp's light: hangs under the pivot, swinging and flickering with the lamp. */
function LampLight({ spot, colour, steady, reducedMotion }: { spot: CellarLightSpot; colour: string; steady: boolean; reducedMotion: boolean }) {
  const swingRef = useRef<Group>(null);
  const lightRef = useRef<PointLight>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const s = lampSwing(t, reducedMotion);
    swingRef.current?.rotation.set(s.x, 0, s.z);
    if (lightRef.current) lightRef.current.intensity = spot.intensity * lampFlicker(t, steady);
  });
  return (
    <group ref={swingRef} position={[...CAGED_LAMP.pivot]}>
      <pointLight ref={lightRef} color={colour} intensity={spot.intensity} distance={spot.distance} decay={2} position={[0, -CAGED_LAMP.lightDrop, 0]} />
    </group>
  );
}

/** The seep from the cellar door: brighter as the door opens. */
function SeepLight({ spot, colour, reducedMotion, reducedScares }: { spot: CellarLightSpot; colour: string; reducedMotion: boolean; reducedScares: boolean }) {
  const lightRef = useRef<PointLight>(null);
  useFrame(({ clock }) => {
    if (lightRef.current) lightRef.current.intensity = spot.intensity * doorwayGlow(cellarDoorAngle(clock.elapsedTime, reducedMotion, reducedScares));
  });
  return <pointLight ref={lightRef} color={colour} intensity={spot.intensity} distance={spot.distance} decay={2} position={[...spot.position]} />;
}

function ZombieLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = zombieLightSpots(quality);
  const lampColour = blend(colour, LAMP_WHITE, 0.2);
  const seepColour = eerieTint(colour, 0.7);
  const steady = reducedScares || reducedMotion;
  return (
    <group name="zombie-lighting">
      <ambientLight color={blend(colour, "#8a8f86", 0.3)} intensity={ZOMBIE_AMBIENT_INTENSITY} />
      {spots.map((spot) =>
        spot.kind === "lamp" ? (
          <LampLight key={`${quality}-lamp`} spot={spot} colour={lampColour} steady={steady} reducedMotion={reducedMotion} />
        ) : (
          <SeepLight key={`${quality}-seep`} spot={spot} colour={seepColour} reducedMotion={reducedMotion} reducedScares={reducedScares} />
        ),
      )}
    </group>
  );
}

// ── Ghost feature ────────────────────────────────────────────────────

interface ArmGeometry {
  sleeve: CylinderGeometry;
  upper: CylinderGeometry;
  joint: SphereGeometry;
  bone: CylinderGeometry;
  palm: SphereGeometry;
  fingers: CylinderGeometry[];
  thumb: CylinderGeometry;
  shackle: TorusGeometry;
  link: TorusGeometry;
  brokenLink: TorusGeometry;
}

interface ArmMaterials {
  limb: MeshStandardMaterial;
  sleeve: MeshStandardMaterial;
  iron: MeshStandardMaterial;
}

/** A finger bone along its own -y axis: from the knuckle (y 0) down to a thin tip. */
function fingerGeometry(length: number): CylinderGeometry {
  const g = new CylinderGeometry(0.0045, 0.009, length, SEG.finger);
  g.translate(0, -length / 2, 0);
  return g;
}

/** One gaunt arm: sleeve, upper arm, elbow, two forearm bones, a shackled wrist, a drooping hand with long fingers. */
function ReachingArm({ side, geo, mat, reducedMotion }: { side: -1 | 1; geo: ArmGeometry; mat: ArmMaterials; reducedMotion: boolean }) {
  const shoulderRef = useRef<Group>(null);
  const elbowRef = useRef<Group>(null);
  const wristRef = useRef<Group>(null);
  const chainRef = useRef<Group>(null);
  const fingerRefs = useRef<(Group | null)[]>([]);
  useFrame(({ clock }) => {
    const p = armPose(side, clock.elapsedTime, reducedMotion);
    shoulderRef.current?.rotation.set(p.shoulderX, 0, p.shoulderZ);
    elbowRef.current?.rotation.set(p.elbowX, 0, 0);
    wristRef.current?.rotation.set(p.wristX, 0, 0);
    chainRef.current?.rotation.set(p.chain, 0, 0);
    fingerRefs.current.forEach((g, i) => g?.rotation.set(p.curl, 0, i < FINGERS.length ? FINGERS[i].splay : -side * 0.55));
  });

  const pose = armPose(side, 0, true);
  const [sx, sy, sz] = ARM_SHOULDER;
  const U = ARM_UPPER_LENGTH;
  const F = ARM_FORE_LENGTH;
  const fingerSpots = [
    ...FINGERS.map((f) => ({ x: f.x, y: -PALM_LENGTH, splay: f.splay })),
    // The thumb, on the inner side of the hand.
    { x: -side * 0.03, y: -0.025, splay: -side * 0.55 },
  ];
  return (
    <group ref={shoulderRef} position={[side * sx, sy, sz]} rotation={[pose.shoulderX, 0, pose.shoulderZ]}>
      {/* The robe's tattered sleeve, the arm sliding out of it */}
      <mesh geometry={geo.sleeve} material={mat.sleeve} position={[0, -0.12, 0]} raycast={NO_RAYCAST} />
      <mesh geometry={geo.upper} material={mat.limb} position={[0, -U / 2, 0]} raycast={NO_RAYCAST} />
      <group ref={elbowRef} position={[0, -U, 0]} rotation={[pose.elbowX, 0, 0]}>
        <mesh geometry={geo.joint} material={mat.limb} raycast={NO_RAYCAST} />
        {/* Two thin forearm bones under taut skin */}
        <mesh geometry={geo.bone} material={mat.limb} position={[0.012, -F / 2, 0.004]} raycast={NO_RAYCAST} />
        <mesh geometry={geo.bone} material={mat.limb} position={[-0.012, -F / 2, -0.004]} raycast={NO_RAYCAST} />
        {/* The shackle round the wrist, and its broken chain hanging below (local -z is down when the arm reaches) */}
        <mesh geometry={geo.shackle} material={mat.iron} position={[0, -F + 0.06, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={NO_RAYCAST} />
        <group ref={chainRef} position={[0, -F + 0.06, -0.04]}>
          {Array.from({ length: CHAIN_LINKS }, (_, i) => (
            <mesh
              key={i}
              geometry={i === CHAIN_LINKS - 1 ? geo.brokenLink : geo.link}
              material={mat.iron}
              position={[0, 0, -0.012 - i * 0.034]}
              rotation={i % 2 === 0 ? [0, Math.PI / 2, 0] : [Math.PI / 2, 0, 0]}
              scale={i % 2 === 0 ? [1.45, 1, 1] : [1, 1.45, 1]}
              raycast={NO_RAYCAST}
            />
          ))}
        </group>
        <group ref={wristRef} position={[0, -F, 0]} rotation={[pose.wristX, 0, 0]}>
          <mesh geometry={geo.joint} material={mat.limb} scale={0.8} raycast={NO_RAYCAST} />
          <mesh geometry={geo.palm} material={mat.limb} position={[0, -PALM_LENGTH / 2 - 0.01, 0]} scale={[0.042, PALM_LENGTH / 2 + 0.01, 0.014]} raycast={NO_RAYCAST} />
          {fingerSpots.map((f, i) => (
            <group
              key={i}
              ref={(g) => {
                fingerRefs.current[i] = g;
              }}
              position={[f.x, f.y, 0]}
              rotation={[pose.curl, 0, f.splay]}
            >
              {/* Knuckle to middle joint, then a second bone curled further */}
              <mesh geometry={i < FINGERS.length ? geo.fingers[i] : geo.thumb} material={mat.limb} scale={[1, 0.55, 1]} raycast={NO_RAYCAST} />
              <group position={[0, -(i < FINGERS.length ? FINGERS[i].length : THUMB_LENGTH) * 0.55, 0]} rotation={[pose.curl * 1.3, 0, 0]}>
                <mesh geometry={i < FINGERS.length ? geo.fingers[i] : geo.thumb} material={mat.limb} scale={[0.75, 0.45, 0.75]} raycast={NO_RAYCAST} />
              </group>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}

const SPORE_VERTEX = /* glsl */ `
  attribute vec4 seed;   // x: angle, y: radius share, z: phase, w: height share
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vLife;
  void main() {
    float life = fract(seed.z + uTime * 0.035);
    vLife = life;
    float r = 0.35 + seed.y * 0.6;
    float a = seed.x + uTime * 0.07 + 0.25 * sin(uTime * 0.3 + seed.z * 6.2831);
    float y = 0.15 + seed.w * 1.9 + life * 0.5;
    vec3 p = vec3(cos(a) * r, y, sin(a) * r * 0.85 + 0.05);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * 9.0 / max(-mv.z, 0.3), 1.0, 8.0);
  }
`;

const SPORE_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uBright;
  uniform float uOpacity;
  varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.1, d);
    float alpha = soft * 0.55 * sin(vLife * 3.14159) * uOpacity;
    gl_FragColor = vec4(uColour * uBright, alpha);
  }
`;

/** Deterministic pseudo-random numbers, so the spores drift the same way every visit. */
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

/**
 * Necrotic spores drifting slowly round the body: small, soft, sickly
 * green-grey points, placed in the shader from one time uniform (frozen under
 * reduced motion). They fade with the ghost: the Ghost sets this material's
 * `opacity`, and the shader reads it every frame.
 */
function SporeMist({ count, colour, glow, pulsing, reducedMotion }: { count: number; colour: Color; glow: number; pulsing: boolean; reducedMotion: boolean }) {
  const pointsRef = useRef<Points>(null);
  const timeRef = useRef(0);
  const geometry = useMemo(() => {
    const rand = seeded(0x2b0b + count);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seeds.set([rand() * Math.PI * 2, rand(), rand(), rand()], i * 4);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("seed", new BufferAttribute(seeds, 4));
    return g;
  }, [count]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: SPORE_VERTEX,
        fragmentShader: SPORE_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1 },
          uColour: { value: colour.clone() },
          uBright: { value: 0.3 },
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
    if (!reducedMotion) timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const m = pointsRef.current?.material;
    if (!(m instanceof ShaderMaterial)) return;
    m.uniforms.uTime.value = timeRef.current;
    m.uniforms.uBright.value = sporeBrightness(glow, pulsing, state.clock.elapsedTime);
    m.uniforms.uOpacity.value = m.opacity;
    m.uniforms.uPixelRatio.value = state.gl.getPixelRatio() * (state.size.height / 800);
  });
  if (count <= 0) return null;
  // frustumCulled off: the spores are placed in the shader, so the empty position buffer says nothing about their bounds.
  return <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} raycast={NO_RAYCAST} renderOrder={3} />;
}

/** Two gaunt reaching arms in iron shackles, and a drift of spores, on the wraith. */
function ZombieGhostFeature({ colour, glow, pulsing, reducedMotion, quality }: RoomCostumeContext) {
  const accent = useMemo(() => mutedColour(colour, 0.45), [colour]);
  const sporeColour = useMemo(() => mutedColour(colour, 0.4), [colour]);
  const geo = useMemo<ArmGeometry>(
    () => ({
      sleeve: new CylinderGeometry(0.05, 0.085, 0.26, SEG.sleeve, 1, true),
      upper: new CylinderGeometry(0.03, 0.022, ARM_UPPER_LENGTH, SEG.upper),
      joint: new SphereGeometry(0.028, SEG.joint[0], SEG.joint[1]),
      bone: new CylinderGeometry(0.014, 0.01, ARM_FORE_LENGTH, SEG.bone),
      palm: new SphereGeometry(1, SEG.palm[0], SEG.palm[1]),
      fingers: FINGERS.map((f) => fingerGeometry(f.length)),
      thumb: fingerGeometry(THUMB_LENGTH),
      shackle: new TorusGeometry(0.036, 0.011, SEG.shackle[0], SEG.shackle[1]),
      link: new TorusGeometry(0.016, 0.005, SEG.link[0], SEG.link[1]),
      brokenLink: new TorusGeometry(0.016, 0.005, SEG.link[0], SEG.link[1], Math.PI * 1.5),
    }),
    [],
  );
  const mat = useMemo<ArmMaterials>(
    () => ({
      limb: new MeshStandardMaterial({
        color: LIMB,
        roughness: 0.85,
        emissive: accent,
        emissiveIntensity: limbEmissive(glow, false, 0),
        transparent: true,
        opacity: 0.96,
      }),
      sleeve: new MeshStandardMaterial({ color: SLEEVE, roughness: 0.95, side: DoubleSide, transparent: true, opacity: 0.94 }),
      iron: new MeshStandardMaterial({ color: IRON, metalness: 0.75, roughness: 0.5, transparent: true, opacity: 1 }),
    }),
    [accent, glow],
  );
  useEffect(
    () => () => {
      for (const g of Object.values(geo).flat()) g.dispose();
    },
    [geo],
  );
  useEffect(
    () => () => {
      mat.limb.dispose();
      mat.sleeve.dispose();
      mat.iron.dispose();
    },
    [mat],
  );
  // The limb material, reached through a ref for the per-frame glow.
  const limbRef = useRef<MeshStandardMaterial | null>(null);
  useEffect(() => {
    limbRef.current = mat.limb;
  }, [mat]);
  useFrame(({ clock }) => {
    if (limbRef.current) limbRef.current.emissiveIntensity = limbEmissive(glow, pulsing, clock.elapsedTime);
  });

  return (
    <group name="zombie-feature">
      <ReachingArm side={-1} geo={geo} mat={mat} reducedMotion={reducedMotion} />
      <ReachingArm side={1} geo={geo} mat={mat} reducedMotion={reducedMotion} />
      <SporeMist count={ZOMBIE_SPORE_COUNT[quality]} colour={sporeColour} glow={glow} pulsing={pulsing} reducedMotion={reducedMotion} />
    </group>
  );
}

export const zombieCostume: RoomCostume = {
  monsterType: "Zombie",
  surfaces: ZOMBIE_SURFACES,
  obstacles: zombieObstacles(ROOM_FLOOR),
  Props: ZombieProps,
  Lighting: ZombieLighting,
  GhostFeature: ZombieGhostFeature,
  ambientDrone: "zombie",
};
