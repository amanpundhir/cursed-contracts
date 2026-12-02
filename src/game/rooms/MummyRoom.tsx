// Mummy costume: a sealed crypt lit in the bone-white Mummy Monster_Colour,
// with stone sarcophagi, bandages and drifting dust; the ghost's feature is a
// set of bandage wraps (one across the mouth: "binds and gags you") and an
// iron chain with a padlock (Requirements 12.3, 12.7, 13.2, 13.6).
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance at
// z = +depth/2, the player looks towards -z. The shell owns the ghost spot
// (0, 0, -3), the parchment (1.6, 1.5, -2.0), the encounter's choice plaques
// (about x ±0.5…±1.75, y 0.6–1.0, z -1.7) and the wall-clause planes on both
// side walls (z 3.2 … -4.2, y 0.9–2.7). Props here keep clear of all of them:
//
// - Two sarcophagi lie along the side walls: one back-left (beside the ghost,
//   x -2.75) and one front-right with its lid pushed ajar (x 2.8). Their tops
//   (effigy included) stay below y 0.9, under the wall-text band.
// - The back wall is sealed by a stone slab with an X of bars and a round
//   seal. No wall clause sits on the back wall, so the slab hides nothing.
// - Two braziers flank the slab (x ±1.8, z -4.3), outside the ghost circle.
// - A beam under the ceiling at z -3.9 carries bandage strips whose lowest
//   end is at y 2.8, above the ghost's head and the parchment's top edge.
// - Urns, dust piles and rubble sit low along the walls and in the corners;
//   cobwebs hang in the top corners, above the wall-text band.
// - Dust motes drift down everywhere except the camera's path and the lines
//   of sight to the parchment and the plaques, so the text never gets specks.
//
// Performance: about 2.4k triangles in the props and about 1.4k on the ghost
// (7 wraps, 16 chain links, a padlock), plus one Points draw for the dust
// (300 motes on High, 110 on Low). Repeated parts are InstancedMeshes (about
// 30 draw calls). Three point lights on High, one on Low. No shadows.
//
// Disposal: geometry, materials and the dust sprite texture are declared in
// JSX, so React Three Fiber disposes them when the room unmounts. Nothing is
// created by hand.

import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  DoubleSide,
  Euler,
  FrontSide,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  RGBAFormat,
  Vector2,
  Vector3,
  type BufferAttribute,
  type Group,
  type InstancedMesh,
  type Points,
  type PointLight,
  type Side,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, Vec3 } from "@/game/rooms/costume";

// ── Pure placement data (unit tested) ────────────────────────────────

/** Where one instance of a repeated part goes, in the room frame (or the ghost frame for the chain). */
export interface Placement {
  readonly position: Vec3;
  /** Euler rotation in radians (XYZ). Default: none. */
  readonly rotation?: Vec3;
  /** Per-instance scale. Default: 1. */
  readonly scale?: Vec3;
}

const at = (x: number, y: number, z: number, rotation?: Vec3, scale?: Vec3): Placement => ({
  position: [x, y, z],
  ...(rotation === undefined ? {} : { rotation }),
  ...(scale === undefined ? {} : { scale }),
});

/** Stone sarcophagus sizes, in metres: plinth, chest and lid (width x, height y, length z). */
export const SARCOPHAGUS = {
  plinth: [1.0, 0.12, 2.4],
  body: [0.82, 0.5, 2.2],
  lid: [0.94, 0.1, 2.3],
} as const;
/** Height of the lid's top surface. */
const LID_TOP = SARCOPHAGUS.plinth[1] + SARCOPHAGUS.body[1] + SARCOPHAGUS.lid[1];
/** Effigy carved on the lid: capsule radius, straight length, and how much it is flattened. */
const EFFIGY = { radius: 0.15, length: 1.2, flatten: 0.45, z: 0.12 } as const;
const EFFIGY_HEAD = { radius: 0.13, z: -0.78 } as const;
/** Where along the lid (local z) the draped bandage crosses it: past the effigy's head. */
const DRAPE_Z = -1.02;

/**
 * The two sarcophagi: centre on the floor, and how the lid sits. The heads
 * point to the back wall (-z). The right one's lid is pushed ajar towards the
 * middle of the room.
 */
export const MUMMY_SARCOPHAGI = [
  { x: -2.75, z: -3.35, lidShift: [0, 0] as const, lidYaw: 0 },
  { x: 2.8, z: 1.0, lidShift: [-0.14, 0.18] as const, lidYaw: 0.14 },
] as const;

/** The ceiling beam that carries the hanging bandage strips. */
export const MUMMY_BEAM = { y: 3.72, z: -3.9, height: 0.18, depth: 0.2 } as const;
/** Hanging strips: x position and length. Each hangs from the beam's underside. */
const HANGING_STRIPS = [
  { x: -2.3, length: 0.85 },
  { x: -1.55, length: 0.6 },
  { x: -3.0, length: 0.5 },
  { x: 1.25, length: 0.9 },
  { x: 2.15, length: 0.55 },
] as const;
const STRIP_WIDTH = 0.11;

/** The sealed stone slab on the back wall. */
const SLAB = { width: 2.0, height: 2.6, depth: 0.14 } as const;
const SEAL_Y = 1.62;
const SEAL_RADIUS = 0.34;

/** The braziers flanking the slab (bowl rim at about y 1.13). */
export const MUMMY_BRAZIERS = [
  { x: -1.8, z: -4.3 },
  { x: 1.8, z: -4.3 },
] as const;
const BRAZIER_BOWL_Y = 1.05;
const BRAZIER_FLAME_Y = 1.24;

/** Every repeated prop part, by name. Each name is drawn as one InstancedMesh. */
export interface MummyPlacements {
  plinths: Placement[];
  chests: Placement[];
  lids: Placement[];
  effigies: Placement[];
  effigyHeads: Placement[];
  /** Flat cloth strips on and around the sarcophagi (unit box, scaled per instance). */
  drapes: Placement[];
  /** Strips hanging from the beam (unit plane, scaled per instance). */
  hangingStrips: Placement[];
  /** Stone blocks of the sealed doorway: slab, jambs, lintel, the X bars (unit box, scaled). */
  sealStones: Placement[];
  brazierBases: Placement[];
  brazierPoles: Placement[];
  brazierBowls: Placement[];
  brazierCoals: Placement[];
  flames: Placement[];
  urns: Placement[];
  dustPiles: Placement[];
  rubble: Placement[];
}

/** Turns a point given in a lid's own frame into the room frame. */
function onLid(s: (typeof MUMMY_SARCOPHAGI)[number], lx: number, y: number, lz: number): Vec3 {
  const c = Math.cos(s.lidYaw);
  const n = Math.sin(s.lidYaw);
  return [s.x + s.lidShift[0] + lx * c + lz * n, y, s.z + s.lidShift[1] - lx * n + lz * c];
}

/** All prop placements for the crypt. Pure; depends only on the layout. */
export function mummyPlacements(layout: RoomLayout): MummyPlacements {
  const S = SARCOPHAGUS;
  const plinths: Placement[] = [];
  const chests: Placement[] = [];
  const lids: Placement[] = [];
  const effigies: Placement[] = [];
  const effigyHeads: Placement[] = [];
  const drapes: Placement[] = [];
  for (const s of MUMMY_SARCOPHAGI) {
    plinths.push(at(s.x, S.plinth[1] / 2, s.z, undefined, S.plinth));
    chests.push(at(s.x, S.plinth[1] + S.body[1] / 2, s.z, undefined, S.body));
    lids.push({ position: onLid(s, 0, LID_TOP - S.lid[1] / 2, 0), rotation: [0, s.lidYaw, 0], scale: S.lid });
    // A capsule lies along z after a quarter turn about x; its local z (flattened) becomes world y.
    effigies.push({
      position: onLid(s, 0, LID_TOP + 0.03, EFFIGY.z),
      rotation: [Math.PI / 2, 0, -s.lidYaw],
      scale: [1, 1, EFFIGY.flatten],
    });
    effigyHeads.push({
      position: onLid(s, 0, LID_TOP + 0.035, EFFIGY_HEAD.z),
      rotation: [0, s.lidYaw, 0],
      scale: [1, 0.5, 1.15],
    });
    // A bandage across the lid past the head, hanging down the side that faces
    // the middle of the room, then trailing on the floor.
    const inward = s.x < 0 ? 1 : -1;
    drapes.push({
      position: onLid(s, 0, LID_TOP + 0.004, DRAPE_Z),
      rotation: [0, s.lidYaw + 0.12, 0],
      scale: [S.lid[0] + 0.03, 0.008, 0.13],
    });
    drapes.push({
      position: onLid(s, inward * (S.lid[0] / 2 + 0.006), LID_TOP - 0.2, DRAPE_Z),
      rotation: [0, s.lidYaw, inward * 0.05],
      scale: [0.008, 0.4, 0.13],
    });
    drapes.push(at(s.x + inward * 0.62, 0.004, s.z + DRAPE_Z + 0.22, [0, inward * 0.6, 0], [0.13, 0.006, 0.8]));
  }

  const hangingStrips = HANGING_STRIPS.map(({ x, length }, i) =>
    at(
      x,
      MUMMY_BEAM.y - MUMMY_BEAM.height / 2 - length / 2,
      MUMMY_BEAM.z + (i % 2 === 0 ? 0.03 : -0.03),
      [0, (i - 2) * 0.25, 0],
      [STRIP_WIDTH, length, 1],
    ),
  );

  // The sealed doorway on the back wall: slab, two jambs, a lintel and an X of stone bars.
  const backZ = -layout.depth / 2;
  const sealStones: Placement[] = [
    at(0, SLAB.height / 2, backZ + SLAB.depth / 2 + 0.01, undefined, [SLAB.width, SLAB.height, SLAB.depth]),
    at(-(SLAB.width / 2 + 0.13), 1.475, backZ + 0.12, undefined, [0.26, 2.95, 0.24]),
    at(SLAB.width / 2 + 0.13, 1.475, backZ + 0.12, undefined, [0.26, 2.95, 0.24]),
    at(0, 3.06, backZ + 0.14, undefined, [SLAB.width + 0.6, 0.32, 0.28]),
    at(0, 1.3, backZ + 0.17, [0, 0, 0.86], [2.6, 0.1, 0.04]),
    at(0, 1.3, backZ + 0.17, [0, 0, -0.86], [2.6, 0.1, 0.04]),
  ];

  const brazierBases: Placement[] = [];
  const brazierPoles: Placement[] = [];
  const brazierBowls: Placement[] = [];
  const brazierCoals: Placement[] = [];
  const flames: Placement[] = [];
  for (const b of MUMMY_BRAZIERS) {
    brazierBases.push(at(b.x, 0.025, b.z));
    brazierPoles.push(at(b.x, 0.05 + 0.475, b.z));
    brazierBowls.push(at(b.x, BRAZIER_BOWL_Y, b.z));
    brazierCoals.push(at(b.x, BRAZIER_BOWL_Y + 0.07, b.z));
    flames.push(at(b.x, BRAZIER_FLAME_Y, b.z));
    flames.push(at(b.x + 0.08, BRAZIER_FLAME_Y - 0.03, b.z + 0.03, [0, 0, -0.2], [0.8, 0.7, 0.8]));
    flames.push(at(b.x - 0.07, BRAZIER_FLAME_Y - 0.035, b.z - 0.04, [0, 0, 0.2], [0.75, 0.65, 0.75]));
  }

  const halfW = layout.width / 2;
  const halfD = layout.depth / 2;
  const urn = (x: number, z: number, s: number, yaw: number) => at(x, 0, z, [0, yaw, 0], [s, s, s]);
  const urns: Placement[] = [
    urn(halfW - 0.75, -halfD + 0.5, 1.05, 0.3),
    urn(halfW - 1.2, -halfD + 0.38, 0.75, 1.1),
    urn(-1.35, -halfD + 0.38, 0.7, 2.0),
    urn(halfW - 0.65, -2.4, 0.85, 0.7),
    urn(-halfW + 0.7, halfD - 1.3, 0.9, 1.6),
    urn(halfW - 0.7, halfD - 1.15, 1.1, 0.4),
  ];

  const pile = (x: number, z: number, s: number) => at(x, 0.035, z, undefined, [s, 1, s * 0.8]);
  const dustPiles: Placement[] = [
    pile(halfW - 0.5, -3.7, 1.0),
    pile(-0.75, -halfD + 0.3, 0.8),
    pile(0.9, -halfD + 0.32, 1.1),
    pile(-halfW + 0.5, -1.4, 0.9),
    pile(-halfW + 0.5, halfD - 0.8, 1.0),
    pile(halfW - 0.45, 2.7, 0.8),
  ];

  const rock = (x: number, z: number, s: number, r: number) => at(x, 0.04 * s, z, [r, r * 1.7, r * 0.6], [s, s * 0.7, s]);
  const rubble: Placement[] = [
    rock(-0.6, -4.55, 1.0, 0.3),
    rock(-0.95, -4.7, 0.7, 1.1),
    rock(0.75, -4.6, 1.2, 2.1),
    rock(1.05, -4.75, 0.6, 0.8),
    rock(halfW - 0.4, -3.4, 0.9, 1.7),
    rock(-halfW + 0.45, -1.75, 0.8, 2.6),
    rock(-halfW + 0.55, halfD - 1.0, 1.1, 0.5),
    rock(halfW - 0.55, 2.4, 0.7, 1.4),
  ];

  return {
    plinths,
    chests,
    lids,
    effigies,
    effigyHeads,
    drapes,
    hangingStrips,
    sealStones,
    brazierBases,
    brazierPoles,
    brazierBowls,
    brazierCoals,
    flames,
    urns,
    dustPiles,
    rubble,
  };
}

/** One cobweb in a top corner: where its corner is, which way it opens, and its plane's yaw. */
export interface Cobweb {
  readonly position: Vec3;
  readonly thetaStart: number;
  readonly yaw: number;
}

/** Cobwebs in the four top corners, flat on the back and entrance walls, above the wall-text band. */
export function mummyCobwebs(layout: RoomLayout): Cobweb[] {
  const x = layout.width / 2 - 0.02;
  const y = layout.height - 0.02;
  const zBack = -layout.depth / 2 + 0.03;
  const zFront = layout.depth / 2 - 0.03;
  // A circle sector from thetaStart through a quarter turn; on the back wall
  // -π/2 opens right-and-down, π opens left-and-down. Yaw π flips x for the
  // entrance wall, which faces -z.
  return [
    { position: [-x, y, zBack], thetaStart: -Math.PI / 2, yaw: 0 },
    { position: [x, y, zBack], thetaStart: Math.PI, yaw: 0 },
    { position: [-x, y, zFront], thetaStart: Math.PI, yaw: Math.PI },
    { position: [x, y, zFront], thetaStart: -Math.PI / 2, yaw: Math.PI },
  ];
}
const COBWEB_RADIUS = 0.7;

// ── Dust motes ───────────────────────────────────────────────────────

/** Dust mote count per quality. */
export const DUST_COUNT: Readonly<Record<Quality, number>> = { High: 300, Low: 110 };

/** One drifting mote: base position, fall speed (m/s), sideways wobble phase and rate. */
export interface DustMote {
  readonly base: Vec3;
  readonly speed: number;
  readonly phase: number;
  readonly wobbleHz: number;
}

/** How far a mote wobbles sideways around its base x and z. */
export const DUST_WOBBLE = 0.06;

/** A floor rectangle (x and z ranges) that motes keep out of, so they never speck the view or the text. */
export interface DustKeepOut {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Motes stay out of the camera's glide path (doorway to the close
 * viewpoint), and out of the lines of sight from the close viewpoint to the
 * parchment and to the choice plaques. Motes fall straight down with only a
 * small wobble, so a keep-out on the floor plan holds at every height.
 */
export const DUST_KEEP_OUT: readonly DustKeepOut[] = [
  { minX: -0.9, maxX: 0.9, minZ: -0.6, maxZ: 5 },
  { minX: 0.3, maxX: 2.5, minZ: -2.15, maxZ: 0.6 },
  { minX: -1.9, maxX: 1.9, minZ: -1.85, maxZ: 0.6 },
];

/** The box the motes drift in: inside the walls, from just above the floor to just under the ceiling. */
export function dustBounds(layout: RoomLayout) {
  return {
    minX: -layout.width / 2 + 0.3,
    maxX: layout.width / 2 - 0.3,
    minY: 0.05,
    maxY: layout.height - 0.15,
    minZ: -layout.depth / 2 + 0.3,
    maxZ: layout.depth / 2 - 0.6,
  };
}

/** True if (x, z) is within `margin` of a keep-out rectangle. */
export function inDustKeepOut(x: number, z: number, margin = 0): boolean {
  return DUST_KEEP_OUT.some(
    (r) => x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin,
  );
}

/** Small seeded random number generator (mulberry32), so the dust is the same on every visit. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` motes spread through the room outside the keep-outs. Pure and deterministic. */
export function dustMotes(count: number, layout: RoomLayout): DustMote[] {
  const b = dustBounds(layout);
  const rand = seededRandom(0x6d756d);
  const motes: DustMote[] = [];
  const lerp = (lo: number, hi: number) => lo + (hi - lo) * rand();
  while (motes.length < count) {
    const x = lerp(b.minX + DUST_WOBBLE, b.maxX - DUST_WOBBLE);
    const z = lerp(b.minZ + DUST_WOBBLE, b.maxZ - DUST_WOBBLE);
    const y = lerp(b.minY, b.maxY);
    const speed = lerp(0.025, 0.07);
    const phase = lerp(0, Math.PI * 2);
    const wobbleHz = lerp(0.05, 0.15);
    if (inDustKeepOut(x, z, DUST_WOBBLE + 0.02)) continue;
    motes.push({ base: [x, y, z], speed, phase, wobbleHz });
  }
  return motes;
}

/**
 * Where a mote is after `timeSec` of drifting: it sinks slowly, wraps back to
 * the top when it reaches the floor, and wobbles a little sideways. Pure.
 */
export function dustPosition(mote: DustMote, timeSec: number, layout: RoomLayout): Vec3 {
  const b = dustBounds(layout);
  const span = b.maxY - b.minY;
  const fallen = (((mote.base[1] - b.minY - mote.speed * timeSec) % span) + span) % span;
  const w = 2 * Math.PI * mote.wobbleHz * timeSec + mote.phase;
  return [mote.base[0] + DUST_WOBBLE * Math.sin(w), b.minY + fallen, mote.base[2] + DUST_WOBBLE * Math.cos(w * 0.8)];
}

// ── Lights ───────────────────────────────────────────────────────────

/** One point light: where it sits, how bright it is, and whether (and with what phase) it flickers. */
export interface CryptLightSpot {
  readonly position: Vec3;
  readonly intensity: number;
  readonly distance: number;
  readonly phase: number;
  readonly flickers: boolean;
}

/** Where the shaft of light from the ceiling crack falls: onto the back-left sarcophagus. */
export const MUMMY_SHAFT = { x: -2.6, z: -3.3, topRadius: 0.1, bottomRadius: 0.5 } as const;

/**
 * The crypt's point lights. "High": a pale glow over each brazier plus the
 * light from the ceiling crack (3 lights). "Low": one light behind the ghost.
 * Intensities are physical (candela, decay 2) and kept modest: the bone-white
 * colour is light, and the bloom threshold is low.
 */
export function mummyLightSpots(quality: Quality): readonly CryptLightSpot[] {
  if (quality === "Low") {
    return [{ position: [0, 2.2, -3.9], intensity: 6, distance: 10, phase: 0, flickers: true }];
  }
  return [
    ...MUMMY_BRAZIERS.map(
      (b, i): CryptLightSpot => ({
        position: [b.x, BRAZIER_FLAME_Y + 0.3, b.z + 0.15],
        intensity: 3.2,
        distance: 6.5,
        phase: 1.9 * (i + 1),
        flickers: true,
      }),
    ),
    { position: [MUMMY_SHAFT.x, 3.3, MUMMY_SHAFT.z], intensity: 2.0, distance: 4.5, phase: 0, flickers: false },
  ];
}

/** Dim bone-white fill so the room reads outside the braziers' reach. */
export const MUMMY_FILL_INTENSITY = 0.3;

/** Largest change in a brazier light's brightness, as a fraction (±12 %). */
export const TORCH_FLICKER_DEPTH = 0.12;

/**
 * Brightness multiplier for a brazier light at `timeSec`: a smooth sum of
 * three slow sines (no steps, so no flashes) within 1 ± TORCH_FLICKER_DEPTH.
 * Exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function torchFlicker(timeSec: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const wave =
    0.5 * Math.sin(timeSec * 5.1 + phase) +
    0.3 * Math.sin(timeSec * 11.3 + phase * 1.7) +
    0.2 * Math.sin(timeSec * 19.7 + phase * 2.9);
  return 1 + TORCH_FLICKER_DEPTH * wave;
}

// ── The ghost's bandages and chain (ghost frame, see GHOST_SHAPE) ─────

/**
 * The ghost body's radius by height, hem to crown. Mirrors the lathe profile
 * in Ghost.tsx (which is not exported), so wraps and the chain sit on the body.
 */
const BODY_RADII: readonly (readonly [number, number])[] = [
  [GHOST_SHAPE.hemRadius, 0],
  [0.5, 0.35],
  [0.43, 0.8],
  [0.38, 1.2],
  [GHOST_SHAPE.waistRadius, 1.38],
  [GHOST_SHAPE.headRadius, 1.66],
  [0.33, 1.88],
  [0.2, 2.03],
  [0, GHOST_SHAPE.height],
];

/** Radius of the ghost body at height `y` (ghost frame), by straight lines between profile points. */
export function ghostBodyRadius(y: number): number {
  if (y <= BODY_RADII[0][1]) return BODY_RADII[0][0];
  for (let i = 1; i < BODY_RADII.length; i += 1) {
    const [r1, y1] = BODY_RADII[i];
    if (y <= y1) {
      const [r0, y0] = BODY_RADII[i - 1];
      return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
    }
  }
  return 0;
}

/** One bandage wrap: a short open cone around the body. */
export interface BandageWrap {
  /** Centre height in the ghost frame. */
  readonly y: number;
  readonly height: number;
  readonly radiusTop: number;
  readonly radiusBottom: number;
  readonly tiltX: number;
  readonly tiltZ: number;
}

/** How far a wrap sits outside the body surface. */
const WRAP_GAP = 0.014;

const wrap = (y: number, height: number, tiltX: number, tiltZ: number): BandageWrap => ({
  y,
  height,
  radiusTop: ghostBodyRadius(y + height / 2) + WRAP_GAP,
  radiusBottom: ghostBodyRadius(y - height / 2) + WRAP_GAP,
  tiltX,
  tiltZ,
});

/**
 * The wraps, top to bottom: a brow band above the eyes, a gag across the
 * mouth, a neck band under it and four body wraps. The eye holes
 * (GHOST_SHAPE.eyeY ± about 0.09) stay uncovered.
 */
export const GHOST_WRAPS: readonly BandageWrap[] = [
  wrap(1.97, 0.06, 0, 0.18),
  wrap(GHOST_SHAPE.mouth[1], 0.075, 0, 0.03),
  wrap(1.33, 0.07, 0.04, -0.1),
  wrap(1.1, 0.08, 0.05, 0.16),
  wrap(0.86, 0.08, -0.04, -0.2),
  wrap(0.62, 0.085, -0.06, 0.12),
  wrap(0.36, 0.08, 0.03, -0.08),
];

/** Chain link: ring radius, wire radius, stretch along the chain, distance between link centres. */
const LINK = { radius: 0.028, tube: 0.008, stretch: 1.5, pitch: 0.078 } as const;
/** How far the chain's centre line sits outside the body surface. */
const CHAIN_GAP = 0.04;
/** The chain crosses the front from the right shoulder to the left hip, then hangs down. */
const CHAIN_PATH = { phiStart: 0.95, phiEnd: -0.85, yStart: 1.18, yHip: 0.62, yEnd: 0.3 } as const;

function chainPoint(phi: number, y: number): Vector3 {
  const r = ghostBodyRadius(y) + CHAIN_GAP;
  return new Vector3(r * Math.sin(phi), y, r * Math.cos(phi));
}

/**
 * The chain links in the ghost frame. Each link's long axis follows the
 * chain; links alternate between lying flat on the body and standing edge-on,
 * like a real chain. Pure.
 */
export function ghostChainLinks(): Placement[] {
  const p = CHAIN_PATH;
  const pts: Vector3[] = [];
  const DIAG = 60;
  const HANG = 20;
  for (let i = 0; i <= DIAG; i += 1) {
    const s = i / DIAG;
    pts.push(chainPoint(p.phiStart + (p.phiEnd - p.phiStart) * s, p.yStart + (p.yHip - p.yStart) * s));
  }
  for (let i = 1; i <= HANG; i += 1) {
    pts.push(chainPoint(p.phiEnd, p.yHip + ((p.yEnd - p.yHip) * i) / HANG));
  }
  const cumulative = [0];
  for (let i = 1; i < pts.length; i += 1) cumulative.push(cumulative[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = cumulative[cumulative.length - 1];

  const links: Placement[] = [];
  const basis = new Matrix4();
  const euler = new Euler();
  let seg = 1;
  for (let k = 0, d = LINK.pitch / 2; d <= total - LINK.pitch / 2; k += 1, d += LINK.pitch) {
    while (cumulative[seg] < d) seg += 1;
    const a = pts[seg - 1];
    const b = pts[seg];
    const f = (d - cumulative[seg - 1]) / (cumulative[seg] - cumulative[seg - 1]);
    const pos = a.clone().lerp(b, f);
    const tangent = b.clone().sub(a).normalize();
    const outward = new Vector3(pos.x, 0, pos.z).normalize();
    const normal = outward.sub(tangent.clone().multiplyScalar(outward.dot(tangent))).normalize();
    const side = new Vector3().crossVectors(tangent, normal);
    // Even links lie flat (ring facing outwards); odd links turn a quarter about the chain.
    if (k % 2 === 0) basis.makeBasis(side, tangent, normal);
    else basis.makeBasis(normal, tangent, side.clone().negate());
    euler.setFromRotationMatrix(basis);
    links.push({
      position: [pos.x, pos.y, pos.z],
      rotation: [euler.x, euler.y, euler.z],
      scale: [1, LINK.stretch, 1],
    });
  }
  return links;
}

/** The chain's links, worked out once (stable identity, so the InstancedMesh is filled once). */
const GHOST_CHAIN_LINKS: readonly Placement[] = ghostChainLinks();

/** The padlock at the end of the hanging chain (ghost frame): centre and yaw (facing outwards). */
export const GHOST_PADLOCK = (() => {
  const y = CHAIN_PATH.yEnd - 0.07;
  const r = ghostBodyRadius(y) + CHAIN_GAP + 0.01;
  return {
    position: [r * Math.sin(CHAIN_PATH.phiEnd), y, r * Math.cos(CHAIN_PATH.phiEnd)] as Vec3,
    yaw: CHAIN_PATH.phiEnd,
  };
})();

/** The loose strip trailing from the lowest-but-one wrap on the right side. */
const LOOSE_STRIP = { phi: 1.2, y: 0.62, length: 0.55, width: 0.075, lean: -0.18 } as const;
const LOOSE_SWAY_ANGLE = 0.14;
const LOOSE_SWAY_HZ = 0.35;
const HANGING_SWAY_ANGLE = 0.04;
const HANGING_SWAY_HZ = 0.12;

/**
 * Emissive intensity of the ghost's bandages. Steady at `0.05 + 0.12 * glow`
 * (kept low so the wraps read as cloth on the glowing body, not gold rings);
 * when `pulsing` (a Killer with reduced motion off) it swells at
 * KILLER_PULSE_HZ between 75 % and 100 % of the glow part, with the body.
 */
export function bandageEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.05 + 0.12 * g;
}

// ── Colours (each mesh declares its own material) ────────────────────

const STONE: HexColour = "#4A443B";
const DARK_STONE: HexColour = "#2E2A25";
const PALE_STONE: HexColour = "#5C554A";
const LINEN: HexColour = "#8C826C";
const DUST: HexColour = "#5E5649";
const CLAY: HexColour = "#4F4033";
const IRON: HexColour = "#2E2A26";
const WEB: HexColour = "#A39B88";
/** Warm light mixed into the room colour for the brazier flames. */
const FLAME_WARM: HexColour = "#FFD49A";
/** Bandage cloth on the ghost: a warmer, darker linen than the glowing body, so the wraps read. */
const GHOST_LINEN: HexColour = "#A9A08C";
const GHOST_LINEN_SHADOW: HexColour = "#6B5B3E";
const GHOST_IRON: HexColour = "#4A4640";

/** Urn silhouette (radius, height), turned on a lathe. */
const URN_PROFILE: Vector2[] = (
  [
    [0, 0],
    [0.09, 0],
    [0.15, 0.1],
    [0.17, 0.24],
    [0.12, 0.38],
    [0.075, 0.43],
    [0.1, 0.48],
  ] as const
).map(([r, y]) => new Vector2(r, y));

// ── Components ───────────────────────────────────────────────────────

/** Keeps the latest value in a ref, so useFrame reads live settings every frame. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

const NO_ROTATION: Vec3 = [0, 0, 0];
const UNIT_SCALE: Vec3 = [1, 1, 1];

/** One InstancedMesh: the child geometry and material, drawn once per placement. */
function Instanced({
  placements,
  renderOrder,
  children,
}: {
  placements: readonly Placement[];
  renderOrder?: number;
  children: ReactNode;
}) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const euler = new Euler();
    const scale = new Vector3();
    placements.forEach((p, i) => {
      const [rx, ry, rz] = p.rotation ?? NO_ROTATION;
      const [sx, sy, sz] = p.scale ?? UNIT_SCALE;
      position.set(p.position[0], p.position[1], p.position[2]);
      rotation.setFromEuler(euler.set(rx, ry, rz));
      scale.set(sx, sy, sz);
      mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, placements.length]} renderOrder={renderOrder}>
      {children}
    </instancedMesh>
  );
}

/** The bandage strips hanging from the beam; they sway very slightly unless reduced motion is on. */
function HangingStrips({ placements, still }: { placements: readonly Placement[]; still: boolean }) {
  const refs = useRef<(Group | null)[]>([]);
  const stillRef = useLatest(still);
  const time = useRef(0);
  useFrame((_, delta) => {
    if (stillRef.current) return;
    time.current += Math.min(0.1, delta);
    refs.current.forEach((g, i) => {
      if (g !== null) g.rotation.z = HANGING_SWAY_ANGLE * Math.sin(2 * Math.PI * HANGING_SWAY_HZ * time.current + i * 1.3);
    });
  });
  return (
    <group name="mummy-hanging-strips">
      {placements.map((p, i) => {
        const length = p.scale?.[1] ?? 1;
        const top: Vec3 = [p.position[0], p.position[1] + length / 2, p.position[2]];
        return (
          // The pivot is the strip's top, under the beam, so it swings from there.
          <group
            key={i}
            ref={(g) => {
              refs.current[i] = g;
            }}
            position={top as [number, number, number]}
          >
            <mesh position={[0, -length / 2, 0]} rotation={(p.rotation ?? NO_ROTATION) as [number, number, number]}>
              <planeGeometry args={[p.scale?.[0] ?? STRIP_WIDTH, length, 1, 3]} />
              <meshStandardMaterial color={LINEN} roughness={1} side={DoubleSide} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

const DUST_SPRITE_SIZE = 32;

/** Pixels of a soft round sprite for the dust motes (32×32 RGBA, white with a radial alpha falloff). */
const DUST_SPRITE: Uint8Array = (() => {
  const size = DUST_SPRITE_SIZE;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.hypot(dx, dy) * 2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(255 * (1 - d) * (1 - d));
    }
  }
  return data;
})();

/** Dust motes drifting slowly down through the crypt. Frozen in place under reduced motion. */
function DriftingDust({ colour, layout, quality, reducedMotion }: RoomCostumeContext) {
  const count = DUST_COUNT[quality];
  const motes = useMemo(() => dustMotes(count, layout), [count, layout]);
  const positions = useMemo(() => {
    const array = new Float32Array(motes.length * 3);
    motes.forEach((m, i) => array.set(dustPosition(m, 0, layout), i * 3));
    return array;
  }, [motes, layout]);
  const ref = useRef<Points>(null);
  const time = useRef(0);
  const still = useLatest(reducedMotion);
  useFrame((_, delta) => {
    const points = ref.current;
    if (points === null || still.current) return;
    time.current += Math.min(0.1, delta);
    const attr = points.geometry.getAttribute("position") as BufferAttribute;
    const array = attr.array as Float32Array;
    for (let i = 0; i < motes.length; i += 1) array.set(dustPosition(motes[i], time.current, layout), i * 3);
    attr.needsUpdate = true;
  });

  return (
    // Keyed by count, so a quality change builds a fresh geometry and R3F disposes the old one.
    <points key={count} ref={ref} name="mummy-dust" frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        color={blend(colour, DUST, 0.75)}
        size={0.055}
        sizeAttenuation
        transparent
        opacity={0.65}
        depthWrite={false}
      >
        {/* Declared in JSX, so R3F disposes the texture with the material. */}
        <dataTexture attach="map" args={[DUST_SPRITE, DUST_SPRITE_SIZE, DUST_SPRITE_SIZE, RGBAFormat]} needsUpdate />
      </pointsMaterial>
    </points>
  );
}

function MummyProps(ctx: RoomCostumeContext) {
  const { colour, layout, reducedMotion } = ctx;
  const p = useMemo(() => mummyPlacements(layout), [layout]);
  const webs = useMemo(() => mummyCobwebs(layout), [layout]);
  const flameColour = blend(colour, FLAME_WARM, 0.55);
  const b = MUMMY_BEAM;

  return (
    <group name="mummy-props">
      {/* Sarcophagi: plinth, chest, lid, and a worn effigy carved on the lid. */}
      <Instanced placements={p.plinths}>
        <boxGeometry />
        <meshStandardMaterial color={DARK_STONE} roughness={0.95} />
      </Instanced>
      <Instanced placements={p.chests}>
        <boxGeometry />
        <meshStandardMaterial color={STONE} roughness={0.95} />
      </Instanced>
      <Instanced placements={p.lids}>
        <boxGeometry />
        <meshStandardMaterial color={PALE_STONE} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.effigies}>
        <capsuleGeometry args={[EFFIGY.radius, EFFIGY.length, 3, 8]} />
        <meshStandardMaterial color={PALE_STONE} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.effigyHeads}>
        <sphereGeometry args={[EFFIGY_HEAD.radius, 8, 6]} />
        <meshStandardMaterial color={PALE_STONE} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.drapes}>
        <boxGeometry />
        <meshStandardMaterial color={LINEN} roughness={1} />
      </Instanced>

      {/* The beam and the bandage strips hanging from it. */}
      <mesh position={[0, b.y, b.z]}>
        <boxGeometry args={[layout.width - 0.02, b.height, b.depth]} />
        <meshStandardMaterial color={DARK_STONE} roughness={0.95} />
      </mesh>
      <HangingStrips placements={p.hangingStrips} still={reducedMotion} />

      {/* The sealed doorway on the back wall, with a round seal. */}
      <Instanced placements={p.sealStones}>
        <boxGeometry />
        <meshStandardMaterial color={DARK_STONE} roughness={0.95} />
      </Instanced>
      <mesh position={[0, SEAL_Y, -layout.depth / 2 + 0.2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[SEAL_RADIUS, SEAL_RADIUS, 0.05, 16]} />
        <meshStandardMaterial color={STONE} roughness={0.9} />
      </mesh>
      <mesh position={[0, SEAL_Y, -layout.depth / 2 + 0.23]}>
        <torusGeometry args={[SEAL_RADIUS, 0.035, 4, 16]} />
        <meshStandardMaterial color={PALE_STONE} roughness={0.9} />
      </mesh>

      {/* Braziers: base, pole, bowl, embers and pale flames (unlit, so the bloom picks them up). */}
      <Instanced placements={p.brazierBases}>
        <cylinderGeometry args={[0.16, 0.2, 0.05, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </Instanced>
      <Instanced placements={p.brazierPoles}>
        <cylinderGeometry args={[0.035, 0.035, 0.95, 6]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </Instanced>
      <Instanced placements={p.brazierBowls}>
        <cylinderGeometry args={[0.24, 0.1, 0.16, 10]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </Instanced>
      <Instanced placements={p.brazierCoals}>
        <cylinderGeometry args={[0.2, 0.2, 0.02, 10]} />
        <meshStandardMaterial color={DARK_STONE} emissive={flameColour} emissiveIntensity={0.25} roughness={1} />
      </Instanced>
      <Instanced placements={p.flames}>
        <coneGeometry args={[0.06, 0.2, 6]} />
        <meshBasicMaterial color={flameColour} toneMapped={false} />
      </Instanced>

      {/* Urns, dust piles and rubble, low along the walls and in the corners. */}
      <Instanced placements={p.urns}>
        <latheGeometry args={[URN_PROFILE, 10]} />
        <meshStandardMaterial color={CLAY} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.dustPiles}>
        <coneGeometry args={[0.4, 0.07, 9]} />
        <meshStandardMaterial color={DUST} roughness={1} />
      </Instanced>
      <Instanced placements={p.rubble}>
        <dodecahedronGeometry args={[0.07, 0]} />
        <meshStandardMaterial color={STONE} roughness={0.95} />
      </Instanced>

      {/* Cobwebs in the top corners: two wireframe sectors each. */}
      {webs.map((w, i) => (
        <group key={i} position={w.position as [number, number, number]} rotation={[0, w.yaw, 0]}>
          {[COBWEB_RADIUS, COBWEB_RADIUS * 0.55].map((r) => (
            <mesh key={r}>
              <circleGeometry args={[r, 5, w.thetaStart, Math.PI / 2]} />
              <meshBasicMaterial color={WEB} wireframe transparent opacity={0.22} depthWrite={false} />
            </mesh>
          ))}
        </group>
      ))}

      <DriftingDust {...ctx} />
    </group>
  );
}

/** One brazier (or crack) light. Flickers only when allowed; reads `steady` every frame. */
function CryptLight({ spot, colour, steady }: { spot: CryptLightSpot; colour: HexColour; steady: boolean }) {
  const ref = useRef<PointLight>(null);
  const steadyRef = useLatest(steady || !spot.flickers);
  useFrame(({ clock }) => {
    const light = ref.current;
    if (light === null) return;
    light.intensity = spot.intensity * torchFlicker(clock.elapsedTime, spot.phase, steadyRef.current);
  });
  return (
    <pointLight
      ref={ref}
      color={colour}
      intensity={spot.intensity}
      distance={spot.distance}
      decay={2}
      position={spot.position as [number, number, number]}
    />
  );
}

function MummyLighting({ colour, quality, reducedScares, reducedMotion, layout }: RoomCostumeContext) {
  const spots = mummyLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  const s = MUMMY_SHAFT;
  const shaftTop = layout.height;
  const shaftBottom = LID_TOP;
  const shaftHeight = shaftTop - shaftBottom;
  return (
    <group name="mummy-lighting">
      <ambientLight color={colour} intensity={MUMMY_FILL_INTENSITY} />
      {spots.map((spot) => (
        <CryptLight key={`${quality}-${spot.position.join(",")}`} spot={spot} colour={colour} steady={steady} />
      ))}
      {/* A faint shaft of pale light from a crack in the ceiling onto the back-left sarcophagus. */}
      <mesh position={[s.x, shaftBottom + shaftHeight / 2, s.z]}>
        <cylinderGeometry args={[s.topRadius, s.bottomRadius, shaftHeight, 12, 1, true]} />
        <meshBasicMaterial
          color={colour}
          transparent
          opacity={0.04}
          blending={AdditiveBlending}
          depthWrite={false}
          side={DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[s.x, shaftTop - 0.005, s.z]} rotation={[Math.PI / 2, 0, 0.5]}>
        <planeGeometry args={[0.45, 0.05]} />
        <meshBasicMaterial color={colour} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Marks the ghost's bandage materials, so useFrame can find them for the Killer pulse. */
const BANDAGE_DATA = { mummyBandage: true } as const;

/**
 * Bandage wraps around the ghost (one gagging the mouth, eye holes left
 * clear), a loose trailing strip, and an iron chain from shoulder to hip with
 * a padlock. All materials are transparent, so the Ghost can fade them.
 */
function MummyGhostFeature({ colour, glow, pulsing, quality, reducedMotion }: RoomCostumeContext) {
  const rootRef = useRef<Group>(null);
  const looseRef = useRef<Group>(null);
  const live = useLatest({ glow, pulsing, reducedMotion });
  const time = useRef(0);
  useFrame(({ clock }, delta) => {
    const l = live.current;
    const intensity = bandageEmissive(l.glow, l.pulsing, clock.elapsedTime);
    rootRef.current?.traverse((obj) => {
      const m = (obj as { material?: unknown }).material;
      if (m instanceof MeshStandardMaterial && m.userData.mummyBandage === true) m.emissiveIntensity = intensity;
    });
    if (!l.reducedMotion) time.current += Math.min(0.1, delta);
    if (looseRef.current !== null) {
      looseRef.current.rotation.z = LOOSE_SWAY_ANGLE * Math.sin(2 * Math.PI * LOOSE_SWAY_HZ * time.current);
    }
  });

  const segments = quality === "Low" ? 12 : 20;
  const emissive = blend(colour, GHOST_LINEN_SHADOW, 0.5);
  const bandage = (side: Side = FrontSide) => (
    <meshStandardMaterial
      color={GHOST_LINEN}
      emissive={emissive}
      emissiveIntensity={bandageEmissive(glow, false, 0)}
      roughness={1}
      transparent
      opacity={0.92}
      depthWrite={false}
      side={side}
      userData={BANDAGE_DATA}
    />
  );
  const iron = (
    <meshStandardMaterial
      color={GHOST_IRON}
      emissive={colour}
      emissiveIntensity={0.06}
      metalness={0.6}
      roughness={0.45}
      transparent
      opacity={0.95}
      depthWrite={false}
    />
  );
  const loose = LOOSE_STRIP;
  const looseR = ghostBodyRadius(loose.y) + WRAP_GAP + 0.006;
  const lock = GHOST_PADLOCK;

  return (
    <group ref={rootRef} name="mummy-bandages">
      {/* Wraps drawn after the body (renderOrder 2) so they sit on top of it, and the gag covers the mouth. */}
      {GHOST_WRAPS.map((w) => (
        <mesh key={w.y} position={[0, w.y, 0]} rotation={[w.tiltX, 0, w.tiltZ]} renderOrder={2}>
          <cylinderGeometry args={[w.radiusTop, w.radiusBottom, w.height, segments, 1, true]} />
          {bandage()}
        </mesh>
      ))}
      {/* A loose end trailing from a wrap, swaying gently (still under reduced motion). */}
      <group position={[looseR * Math.sin(loose.phi), loose.y, looseR * Math.cos(loose.phi)]} rotation={[0, loose.phi, 0]}>
        <group ref={looseRef}>
          <mesh position={[0, -loose.length / 2, 0]} rotation={[loose.lean, 0, 0]} renderOrder={2}>
            <planeGeometry args={[loose.width, loose.length, 1, 3]} />
            {bandage(DoubleSide)}
          </mesh>
        </group>
      </group>
      {/* The chain and its padlock, drawn last so they sit on the wraps. */}
      <Instanced placements={GHOST_CHAIN_LINKS} renderOrder={3}>
        <torusGeometry args={[LINK.radius, LINK.tube, 4, 8]} />
        {iron}
      </Instanced>
      <group position={lock.position as [number, number, number]} rotation={[0, lock.yaw, 0]}>
        <mesh renderOrder={3}>
          <boxGeometry args={[0.085, 0.07, 0.035]} />
          {iron}
        </mesh>
        <mesh position={[0, 0.035, 0]} renderOrder={3}>
          <torusGeometry args={[0.026, 0.008, 4, 8, Math.PI]} />
          {iron}
        </mesh>
      </group>
    </group>
  );
}

export const mummyCostume: RoomCostume = {
  monsterType: "Mummy",
  Props: MummyProps,
  Lighting: MummyLighting,
  GhostFeature: MummyGhostFeature,
  ambientDrone: "mummy",
};
