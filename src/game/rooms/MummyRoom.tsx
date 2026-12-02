"use client";

// Mummy costume: a sealed, dusty stone crypt (PC-horror Pass B; Requirements
// 12.2, 12.3, 12.7, 13.2, 13.6; horror-design.md "Visual direction" and
// "Ghost visual rules"). "Binds and gags you": everything here is sealed,
// chained or wrapped.
//
// What the player sees from the room spawn (0.1, 1.7, 1.3), looking at the
// wraith 4.5 m away:
// - Surfaces (the shell draws them): full-height old_stone_wall walls (no
//   wainscot), a dark flagstone floor in the same set, a damaged_plaster
//   vault with heavy stone ribs, and brick skirting and door frame.
// - Behind the wraith, on the back wall: a stone archway (two pillars and a
//   ring of nine voussoirs) around a sealed slab, a brick tympanum and a round
//   carved seal, with two iron chains crossed over the slab in an X.
// - Mid-ground, low on either side of the aisle: two stone sarcophagi with a
//   worn effigy on each lid. The left one is bound shut by two chains; the
//   right one's lid is pushed ajar (a black gap) and its broken chain trails
//   onto the floor. Both stay below 0.9 m, under the plaques and parchment.
// - Back corners: a square plinth with a lidded urn (one more urn beside it,
//   the left one toppled) and a low iron fire bowl with a flickering flame.
// - Overhead: a chain sagging across the crypt from the back rib (never lower
//   than 3.27 m), two short chains hanging from the front ribs, and a barred
//   grate in the vault with a cold pale light falling through it.
// - Crypt dust drifting slowly down through the room. It is almost invisible
//   in the dark and lights up in the flashlight's cone and in the pale shaft.
//   It keeps out of the lines of sight to the parchment and the plaques.
// - Stone rubble low along the walls.
//
// Lighting (Lighting slot): a dim, cold, bone-white spot light from the grate
// that rims the wraith from above and behind, plus a faint visible shaft; and
// warm light from the fire bowls, which flickers by dimming only. High: the
// spot and both fire bowls (3 lights). Low: the spot and the right fire bowl
// (2). No shadows of its own: the flashlight casts the only shadows.
//
// The ghost's feature (GhostFeature slot): seven bands of stained linen hug
// the wraith's measured outline (ghost/shape.ts): a brow band above the eyes
// and a gag across the mouth (the pinpoint eyes peer out between them), a
// collar, and four wraps round the chest and robe, plus a short loose end.
// A dark iron chain winds 1.1 times round the body, from the chest at the
// front to a padlock at the front-right hip. The chain's edges catch a faint
// bone-white glow that scales with ctx.glow and pulses only when ctx.pulsing.
// All feature materials are transparent, so the Ghost fades them.
//
// Comfort: under reduced motion the dust and the loose wrap freeze; under
// reduced scares or reduced motion the fire bowls burn steady. Nothing here
// flashes, slams or jumps.
//
// Budget (mummyTriangleEstimate): about 22,900 triangles, under
// ROOM_PROP_TRIANGLE_BUDGET (60,000): 224 room chain links (about 14,300),
// about 4,900 of stone and iron props, and about 3,700 on the ghost (39
// links, the wraps and the padlock). No glTF model is used. Repeated parts
// are InstancedMeshes. Points (dust) add no triangles.
//
// Disposal: declarative geometry and materials are disposed by R3F; the wrap
// geometry and the dust geometry and shader material are made with `new` in
// useMemo and disposed in effect cleanups; the PBR materials come from
// usePbrMaterial, which disposes its own.

import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Euler,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Group,
  type InstancedMesh,
  type Material,
  type MeshBasicMaterial,
  type Points,
  type PointLight,
  type SpotLight,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { usePbrMaterial } from "@/game/effects/manorAssets";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { FACE_VOID as SHARED_FACE_VOID, GHOST_OUTLINE, GHOST_SHAPE, ghostFrontZAt, ghostHalfWidthAt } from "@/game/ghost/shape";
import { mutedColour } from "@/game/ghost/wraithMaterial";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, Vec3, WalkObstacle } from "@/game/rooms/costume";

// ── Shared pure helpers ──────────────────────────────────────────────

/** Where one instance of a repeated part goes (room frame, or the ghost frame for the feature). */
export interface Placement {
  readonly position: Vec3;
  /** Euler rotation in radians (XYZ order). Default: none. */
  readonly rotation?: Vec3;
  /** Per-instance scale (for unit boxes: the box size). Default: 1. */
  readonly scale?: Vec3;
}

const at = (x: number, y: number, z: number, rotation?: Vec3, scale?: Vec3): Placement => ({
  position: [x, y, z],
  ...(rotation === undefined ? {} : { rotation }),
  ...(scale === undefined ? {} : { scale }),
});

/** An axis-aligned box in the room frame (the same fields as the room-rules PropBox). */
export interface MummyPropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Set (with a reason in the code) only where a prop sits in the wall-text band on purpose. */
  allowInWallBand?: boolean;
}

const NO_ROTATION: Vec3 = [0, 0, 0];
const UNIT_SCALE: Vec3 = [1, 1, 1];

/** The matrix of a placement. */
function placementMatrix(p: Placement, out = new Matrix4()): Matrix4 {
  const [rx, ry, rz] = p.rotation ?? NO_ROTATION;
  const [sx, sy, sz] = p.scale ?? UNIT_SCALE;
  return out.compose(
    new Vector3(p.position[0], p.position[1], p.position[2]),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz)),
    new Vector3(sx, sy, sz),
  );
}

/**
 * The room-frame box around a placed part whose own (local, unscaled) bounds
 * are `localMin`..`localMax`. Default: a unit box centred on the origin.
 */
export function placementBox(
  name: string,
  p: Placement,
  localMin: Vec3 = [-0.5, -0.5, -0.5],
  localMax: Vec3 = [0.5, 0.5, 0.5],
): MummyPropBox {
  const m = placementMatrix(p);
  const v = new Vector3();
  const box: MummyPropBox = { name, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? localMax[0] : localMin[0], i & 2 ? localMax[1] : localMin[1], i & 4 ? localMax[2] : localMin[2]).applyMatrix4(m);
    box.minX = Math.min(box.minX, v.x);
    box.maxX = Math.max(box.maxX, v.x);
    box.minY = Math.min(box.minY, v.y);
    box.maxY = Math.max(box.maxY, v.y);
    box.minZ = Math.min(box.minZ, v.z);
    box.maxZ = Math.max(box.maxZ, v.z);
  }
  return box;
}

/** The smallest box around several boxes. */
function unionBox(name: string, boxes: readonly MummyPropBox[], allowInWallBand?: boolean): MummyPropBox {
  return {
    name,
    minX: Math.min(...boxes.map((b) => b.minX)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
    minZ: Math.min(...boxes.map((b) => b.minZ)),
    maxZ: Math.max(...boxes.map((b) => b.maxZ)),
    ...(allowInWallBand ? { allowInWallBand } : {}),
  };
}

/** Small seeded random number generator (mulberry32), so the room is the same on every visit. */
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

/** Smooth 1D value noise in -1 … 1. Pure and deterministic. */
export function valueNoise(x: number): number {
  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
}

// ── Chains (room and ghost) ──────────────────────────────────────────

/** One chain link: a torus of `radius` with a `tube` wire, stretched `stretch` times along the chain. */
export interface LinkSize {
  readonly radius: number;
  readonly tube: number;
  readonly stretch: number;
}

/** Heavy forged links for the crypt's chains. */
export const ROOM_LINK: LinkSize = { radius: 0.038, tube: 0.011, stretch: 1.5 };
/** Lighter links for the chain wound round the wraith. */
export const GHOST_LINK: LinkSize = { radius: 0.026, tube: 0.008, stretch: 1.5 };
/** Torus segments of one link: radial (wire) × tubular (ring). Square wire, like forged iron. */
const LINK_SEGMENTS = { radial: 4, tubular: 8 } as const;

/** Distance between link centres: a link's inside length, so each link threads the next. */
export function linkPitch(link: LinkSize): number {
  return 2 * (link.radius * link.stretch - link.tube);
}

/** Half the outer length of a link (its reach along the chain). */
function linkReach(link: LinkSize): number {
  return link.radius * link.stretch + link.tube;
}

/** Which way a flat link's ring faces at a point of the chain (any vector; it is made square to the chain). */
export type LinkNormal = (point: Vector3, tangent: Vector3) => Vector3;

/**
 * Links spaced one pitch apart along a polyline, centred on it. Each link's
 * long axis follows the chain. Links alternate between lying flat (ring
 * facing `normalAt`) and standing edge-on, like a real chain. Pure.
 */
export function chainLinks(path: readonly Vec3[], link: LinkSize, normalAt: LinkNormal): Placement[] {
  const pts = path.map(([x, y, z]) => new Vector3(x, y, z));
  const cumulative = [0];
  for (let i = 1; i < pts.length; i++) cumulative.push(cumulative[i - 1] + pts[i].distanceTo(pts[i - 1]));
  const total = cumulative[cumulative.length - 1];
  const pitch = linkPitch(link);
  const count = Math.max(1, Math.floor(total / pitch));
  const start = (total - (count - 1) * pitch) / 2;

  const links: Placement[] = [];
  const basis = new Matrix4();
  const euler = new Euler();
  let seg = 1;
  for (let k = 0; k < count; k++) {
    const d = start + k * pitch;
    while (seg < pts.length - 1 && cumulative[seg] < d) seg++;
    const a = pts[seg - 1];
    const b = pts[seg];
    const span = cumulative[seg] - cumulative[seg - 1];
    const f = span > 0 ? (d - cumulative[seg - 1]) / span : 0;
    const pos = a.clone().lerp(b, f);
    const tangent = b.clone().sub(a).normalize();
    const normal = normalAt(pos, tangent).clone();
    normal.addScaledVector(tangent, -normal.dot(tangent));
    if (normal.lengthSq() < 1e-8) {
      // The asked-for normal runs along the chain: use the axis least in line with it instead.
      normal.set(Math.abs(tangent.x) < 0.9 ? 1 : 0, Math.abs(tangent.x) < 0.9 ? 0 : 1, 0);
      normal.addScaledVector(tangent, -normal.dot(tangent));
    }
    normal.normalize();
    const side = new Vector3().crossVectors(tangent, normal);
    // The torus lies in its local XY plane (ring axis +z) and is stretched along local y.
    if (k % 2 === 0) basis.makeBasis(side, tangent, normal);
    else basis.makeBasis(normal, tangent, side.negate());
    euler.setFromRotationMatrix(basis);
    links.push({ position: [pos.x, pos.y, pos.z], rotation: [euler.x, euler.y, euler.z], scale: [1, link.stretch, 1] });
  }
  return links;
}

/** A link normal that is "up" (links lie flat on a floor or lid), or `fallback` where the chain runs nearly vertical. */
function upOr(fallback: Vec3): LinkNormal {
  const up = new Vector3(0, 1, 0);
  const alt = new Vector3(...fallback);
  return (_, t) => (Math.abs(t.y) > 0.8 ? alt : up);
}

/** A fixed link normal (links lie flat against a wall facing this way). */
function facing(normal: Vec3): LinkNormal {
  const n = new Vector3(...normal);
  return () => n;
}

/** Points of a chain hung from `a` to `b`, sagging `sag` metres in the middle and bowing by `bulge`. */
export function sagPath(a: Vec3, b: Vec3, sag: number, steps = 24, bulge: Vec3 = [0, 0, 0]): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const w = 4 * s * (1 - s);
    out.push([
      a[0] + (b[0] - a[0]) * s + bulge[0] * w,
      a[1] + (b[1] - a[1]) * s - sag * w + bulge[1] * w,
      a[2] + (b[2] - a[2]) * s + bulge[2] * w,
    ]);
  }
  return out;
}

/** The room-frame box around a chain's links. */
function chainBox(name: string, links: readonly Placement[], link: LinkSize): MummyPropBox {
  const r = linkReach(link);
  return {
    name,
    minX: Math.min(...links.map((l) => l.position[0])) - r,
    maxX: Math.max(...links.map((l) => l.position[0])) + r,
    minY: Math.max(0, Math.min(...links.map((l) => l.position[1])) - r),
    maxY: Math.max(...links.map((l) => l.position[1])) + r,
    minZ: Math.min(...links.map((l) => l.position[2])) - r,
    maxZ: Math.max(...links.map((l) => l.position[2])) + r,
  };
}

// ── The crypt's layout (room frame) ──────────────────────────────────

/** Stone sarcophagus sizes, in metres (width x, height y, length z): plinth base, chest and lid. */
export const SARCOPHAGUS = {
  base: [0.95, 0.1, 2.3],
  chest: [0.8, 0.52, 2.15],
  lid: [0.9, 0.12, 2.25],
} as const;
const LID_BOTTOM = SARCOPHAGUS.base[1] + SARCOPHAGUS.chest[1];
/** Height of a lid's top surface. */
export const LID_TOP = LID_BOTTOM + SARCOPHAGUS.lid[1];
/** The effigy carved on each lid: capsule radius, straight length, flattening, and where it lies along the lid. */
const EFFIGY = { radius: 0.13, length: 1.2, flatten: 0.45, z: 0.12 } as const;
const EFFIGY_HEAD = { radius: 0.11, flatten: 0.55, z: -0.8 } as const;

/**
 * The two sarcophagi, lengthwise either side of the aisle to the wraith
 * (heads to the back wall). The left one is chained shut; the right one's lid
 * is pushed ajar (shifted outwards and turned a little).
 */
export const MUMMY_SARCOPHAGI = [
  { x: -1.9, z: -1.5, lid: { dx: 0, dz: 0, yaw: 0 }, chained: true },
  { x: 1.9, z: -1.5, lid: { dx: 0.08, dz: 0.12, yaw: -0.07 }, chained: false },
] as const;
type Sarcophagus = (typeof MUMMY_SARCOPHAGI)[number];

/** Turns a point in a lid's own frame (centred on the lid) into the room frame. */
function onLid(s: Sarcophagus, lx: number, y: number, lz: number): Vec3 {
  const c = Math.cos(s.lid.yaw);
  const n = Math.sin(s.lid.yaw);
  return [s.x + s.lid.dx + lx * c + lz * n, y, s.z + s.lid.dz - lx * n + lz * c];
}

/**
 * A strap of chain over a sarcophagus, across its width: (dx, y) from the
 * outer floor, up the side, over the lid and the effigy, and down to the
 * floor of the aisle, where the end lies loose.
 */
const STRAP_PROFILE: readonly (readonly [number, number])[] = [
  [-0.66, 0.03],
  [-0.52, 0.03],
  [-0.5, 0.12],
  [-0.43, 0.17],
  [-0.43, 0.6],
  [-0.47, 0.65],
  [-0.47, 0.755],
  [-0.4, 0.775],
  [-0.17, 0.78],
  [-0.1, 0.825],
  [0.1, 0.825],
  [0.17, 0.78],
  [0.4, 0.775],
  [0.47, 0.755],
  [0.47, 0.65],
  [0.43, 0.6],
  [0.43, 0.17],
  [0.5, 0.12],
  [0.52, 0.03],
  [0.72, 0.03],
  [0.86, 0.05],
];
/** Where along a chained sarcophagus (local z) its two straps cross it. */
const STRAP_Z = [-0.4, 0.5] as const;

/** The archway on the back wall: pillar centres at ±halfSpan, the arch springing at springY. */
export const MUMMY_ARCH = {
  halfSpan: 1.25,
  springY: 2.45,
  /** Arch centre-line radius; the voussoirs are `ring` deep and `depth` thick. */
  ring: 0.36,
  depth: 0.3,
  voussoirs: 9,
} as const;
/** The sealed slab between the pillars (and the round seal carved on it). */
const SLAB = { halfWidth: MUMMY_ARCH.halfSpan - 0.18, depth: 0.1 } as const;
export const MUMMY_SEAL = { y: 1.45, radius: 0.32 } as const;

/** The corner plinths, against both walls in the back corners, beyond the last wall clause (z < -4.2). */
export const MUMMY_PLINTHS = [
  { x: -3.65, z: -4.65 },
  { x: 3.65, z: -4.65 },
] as const;
const PLINTH = { base: [0.7, 0.14, 0.7], shaft: [0.56, 0.86, 0.56], cap: [0.66, 0.1, 0.66] } as const;
const PLINTH_TOP = PLINTH.base[1] + PLINTH.shaft[1] + PLINTH.cap[1];

/** Urn outline (radius, height), turned on a lathe; 0.46 m tall. Its lid sits on top. */
const URN_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.1, 0],
  [0.12, 0.03],
  [0.18, 0.12],
  [0.19, 0.22],
  [0.15, 0.34],
  [0.09, 0.4],
  [0.085, 0.43],
  [0.11, 0.46],
  [0, 0.46],
];
const URN_HEIGHT = 0.46;
const URN_RADIUS = 0.19;
const URN_LID_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.115, 0],
  [0.11, 0.02],
  [0.07, 0.05],
  [0.03, 0.07],
  [0.035, 0.1],
  [0, 0.11],
];
const URN_LID_HEIGHT = 0.11;
const LATHE_SEGMENTS = 12;

/**
 * The low iron fire bowls in the back corners, beside the plinths. Their
 * flames sit low, under the parchment and the plaques as seen from the spawn,
 * so the flames never shine from behind the text. `phase` keeps the two
 * flickers apart (the bowl's light uses the same phase).
 */
export const MUMMY_BRAZIERS = [
  { x: -3.0, z: -4.4, phase: 0.7 },
  { x: 3.0, z: -4.4, phase: 2.3 },
] as const;
/** Fire-bowl shape: rim height, rim radius, bowl depth, and how far the feet spread. */
export const BRAZIER = { rimY: 0.42, rimRadius: 0.2, bowlDepth: 0.12, footSpread: 0.22, flameY: 0.5 } as const;
/** Height of the fire bowls' lights, above the flames. */
const BRAZIER_LIGHT_Y = 0.9;

/** The barred grate in the vault, between the back wall and the back rib. */
export const MUMMY_GRATE = { x: 0, z: -4.3, width: 0.7, depth: 0.5 } as const;

/**
 * The shell's stone ribs run across the vault every 2.4 m (RoomShell beams,
 * z -3.6, -1.2, 1.2, 3.6) with their undersides at 3.76 m. Chains hang from
 * rings just under them.
 */
const RIB_UNDERSIDE = 3.76;
const BACK_RIB_Z = -3.6;
/** The chain sagging across the crypt from the back rib: its ends and how far it sags (lowest point 3.32 m). */
export const MUMMY_SAG_CHAIN = { halfSpan: 2.9, y: RIB_UNDERSIDE - 0.06, sag: 0.38, z: BACK_RIB_Z } as const;

/** Every repeated prop part, by kind. Each list is drawn as one InstancedMesh. */
export interface MummyPlacements {
  /** Unit boxes scaled to size: sarcophagus bases and chests (large stone). */
  sarcStones: Placement[];
  /** Unit boxes: the lids. */
  sarcLids: Placement[];
  /** Unit boxes: the black gap inside the ajar sarcophagus. */
  sarcVoids: Placement[];
  /** Capsules: the effigies' bodies. */
  effigies: Placement[];
  /** Spheres: the effigies' heads. */
  effigyHeads: Placement[];
  /** Unit boxes: pillar bases, shafts and capitals, and the plinths (small-tile stone). */
  carvedStones: Placement[];
  /** Unit boxes: the arch's voussoirs. */
  voussoirs: Placement[];
  /** Unit boxes: the sealed slab. */
  slab: Placement[];
  /** Lathe: urns (origin at the foot). */
  urns: Placement[];
  /** Lathe: urn lids (origin at the rim). */
  urnLids: Placement[];
  /** Dodecahedra: rubble. */
  rubble: Placement[];
  /** Tori: iron rings that hold the chains. */
  rings: Placement[];
  /** Every room chain's links (ROOM_LINK). */
  links: Placement[];
}

/** A named room chain: its links and the prop box around them. */
export interface RoomChain {
  name: string;
  links: Placement[];
}

/** The crypt's chains: straps on the left sarcophagus, the X on the slab, the sag across the vault, two hanging ones and the broken one. Pure. */
export function mummyChains(layout: RoomLayout): RoomChain[] {
  const backZ = -layout.depth / 2;
  const chains: RoomChain[] = [];
  for (const s of MUMMY_SARCOPHAGI) {
    if (!s.chained) continue;
    STRAP_Z.forEach((lz, i) => {
      const path = STRAP_PROFILE.map(([dx, y]): Vec3 => [s.x + dx, y, s.z + lz]);
      chains.push({ name: `sarcophagus strap ${i}`, links: chainLinks(path, ROOM_LINK, upOr([1, 0, 0])) });
    });
  }
  // The X over the slab: from the rings at its corners, bowed out over the seal.
  const x = SLAB.halfWidth - 0.15;
  chains.push({
    name: "slab chain A",
    links: chainLinks(sagPath([-x, 2.22, backZ + 0.15], [x, 0.38, backZ + 0.15], 0.1, 24, [0, 0, 0.06]), ROOM_LINK, facing([0, 0, 1])),
  });
  chains.push({
    name: "slab chain B",
    links: chainLinks(sagPath([x, 2.22, backZ + 0.15], [-x, 0.38, backZ + 0.15], 0.1, 24, [0, 0, 0.085]), ROOM_LINK, facing([0, 0, 1])),
  });
  const c = MUMMY_SAG_CHAIN;
  chains.push({
    name: "chain across the vault",
    links: chainLinks(sagPath([-c.halfSpan, c.y, c.z], [c.halfSpan, c.y, c.z], c.sag, 32), ROOM_LINK, upOr([0, 0, 1])),
  });
  chains.push({
    name: "hanging chain front-left",
    links: chainLinks(sagPath([-2.4, RIB_UNDERSIDE - 0.06, 3.6], [-2.36, 2.55, 3.6], 0, 8, [0.03, 0, 0]), ROOM_LINK, upOr([0, 0, 1])),
  });
  chains.push({
    name: "hanging chain right",
    links: chainLinks(sagPath([2.6, RIB_UNDERSIDE - 0.06, 1.2], [2.63, 2.85, 1.2], 0, 8, [-0.02, 0, 0]), ROOM_LINK, upOr([0, 0, 1])),
  });
  // The broken chain of the ajar sarcophagus: across its lid, over the edge and onto the floor of the aisle.
  const r = MUMMY_SARCOPHAGI[1];
  chains.push({
    name: "broken chain",
    links: chainLinks(
      [
        [r.x + 0.1, LID_TOP + 0.03, r.z + 0.45],
        [r.x - 0.4, LID_TOP + 0.03, r.z + 0.5],
        [r.x - 0.48, LID_TOP - 0.12, r.z + 0.52],
        [r.x - 0.5, 0.15, r.z + 0.55],
        [r.x - 0.6, 0.03, r.z + 0.6],
        [r.x - 0.85, 0.03, r.z + 0.75],
        [r.x - 1.0, 0.03, r.z + 1.0],
      ],
      ROOM_LINK,
      upOr([1, 0, 0]),
    ),
  });
  return chains;
}

/** The rings that hold the chains: four on the slab's corners, two under the back rib, two for the hanging chains. */
function chainRings(layout: RoomLayout): Placement[] {
  const backZ = -layout.depth / 2;
  const x = SLAB.halfWidth - 0.15;
  const c = MUMMY_SAG_CHAIN;
  return [
    at(-x, 2.22, backZ + 0.13),
    at(x, 2.22, backZ + 0.13),
    at(-x, 0.38, backZ + 0.13),
    at(x, 0.38, backZ + 0.13),
    at(-c.halfSpan, RIB_UNDERSIDE - 0.03, c.z),
    at(c.halfSpan, RIB_UNDERSIDE - 0.03, c.z),
    at(-2.4, RIB_UNDERSIDE - 0.03, 3.6, [0, Math.PI / 2, 0]),
    at(2.6, RIB_UNDERSIDE - 0.03, 1.2, [0, Math.PI / 2, 0]),
  ];
}
/** Iron ring size (torus radius, wire). */
const RING = { radius: 0.045, tube: 0.011 } as const;

/** The rubble: (x, z, size, turn). Low chunks along the walls, at the pillars' feet and in the corners. */
const RUBBLE: readonly (readonly [number, number, number, number])[] = [
  [-0.85, -4.6, 1.0, 0.3],
  [0.9, -4.55, 1.2, 2.1],
  [1.12, -4.75, 0.7, 0.8],
  [-1.55, -4.7, 0.9, 1.4],
  [-3.75, -2.0, 0.9, 2.6],
  [3.78, 0.3, 0.8, 1.7],
  [-3.7, 3.4, 1.1, 0.5],
  [3.7, 3.9, 0.7, 1.1],
  [-2.65, -3.45, 0.6, 2.2],
  [2.3, 4.6, 0.8, 0.9],
];
const RUBBLE_RADIUS = 0.07;

/** All prop placements for the crypt. Pure; depends only on the layout. */
export function mummyPlacements(layout: RoomLayout): MummyPlacements {
  const S = SARCOPHAGUS;
  const sarcStones: Placement[] = [];
  const sarcLids: Placement[] = [];
  const sarcVoids: Placement[] = [];
  const effigies: Placement[] = [];
  const effigyHeads: Placement[] = [];
  for (const s of MUMMY_SARCOPHAGI) {
    sarcStones.push(at(s.x, S.base[1] / 2, s.z, undefined, S.base));
    sarcStones.push(at(s.x, S.base[1] + S.chest[1] / 2, s.z, undefined, S.chest));
    sarcLids.push({ position: onLid(s, 0, LID_BOTTOM + S.lid[1] / 2, 0), rotation: [0, s.lid.yaw, 0], scale: S.lid });
    if (s.lid.dx !== 0 || s.lid.dz !== 0 || s.lid.yaw !== 0) {
      // Seen where the lid no longer covers the chest: the dark inside of the tomb.
      sarcVoids.push(at(s.x, LID_BOTTOM + 0.003, s.z, undefined, [S.chest[0] - 0.12, 0.004, S.chest[2] - 0.14]));
    }
    // A capsule lies along z after a quarter turn about x; its local z (flattened) becomes world y.
    effigies.push({
      position: onLid(s, 0, LID_TOP + 0.02, EFFIGY.z),
      rotation: [Math.PI / 2, 0, -s.lid.yaw],
      scale: [1, 1, EFFIGY.flatten],
    });
    effigyHeads.push({
      position: onLid(s, 0, LID_TOP + 0.03, EFFIGY_HEAD.z),
      rotation: [0, s.lid.yaw, 0],
      scale: [1, EFFIGY_HEAD.flatten, 1.1],
    });
  }

  // The archway: pillar bases, shafts and capitals.
  const backZ = -layout.depth / 2;
  const A = MUMMY_ARCH;
  const carvedStones: Placement[] = [];
  for (const side of [-1, 1]) {
    const x = side * A.halfSpan;
    carvedStones.push(at(x, 0.075, backZ + 0.2, undefined, [0.5, 0.15, 0.4]));
    carvedStones.push(at(x, 0.15 + 2.15 / 2, backZ + 0.15, undefined, [0.36, 2.15, 0.3]));
    carvedStones.push(at(x, 2.375, backZ + 0.2, undefined, [0.5, 0.15, 0.4]));
  }
  // The corner plinths: base, shaft and cap.
  for (const p of MUMMY_PLINTHS) {
    carvedStones.push(at(p.x, PLINTH.base[1] / 2, p.z, undefined, PLINTH.base));
    carvedStones.push(at(p.x, PLINTH.base[1] + PLINTH.shaft[1] / 2, p.z, undefined, PLINTH.shaft));
    carvedStones.push(at(p.x, PLINTH_TOP - PLINTH.cap[1] / 2, p.z, undefined, PLINTH.cap));
  }

  // The arch: a half ring of voussoirs, the keystone a little deeper.
  const voussoirs: Placement[] = [];
  const tangential = (Math.PI * A.halfSpan) / A.voussoirs - 0.015;
  for (let k = 0; k < A.voussoirs; k++) {
    const phi = (Math.PI * (k + 0.5)) / A.voussoirs;
    const keystone = k === (A.voussoirs - 1) / 2;
    const radial = keystone ? A.ring * 1.2 : A.ring;
    voussoirs.push(
      at(A.halfSpan * Math.cos(phi), A.springY + A.halfSpan * Math.sin(phi), backZ + A.depth / 2 + (keystone ? 0.03 : 0), [0, 0, phi], [
        radial,
        tangential,
        A.depth + (keystone ? 0.06 : 0),
      ]),
    );
  }
  const slab = [at(0, A.springY / 2, backZ + 0.02 + SLAB.depth / 2, undefined, [SLAB.halfWidth * 2, A.springY, SLAB.depth])];

  // Urns: one lidded urn on each plinth; beside them, one more upright (right) and one toppled (left).
  const urns: Placement[] = [];
  const urnLids: Placement[] = [];
  for (const p of MUMMY_PLINTHS) {
    urns.push(at(p.x, PLINTH_TOP, p.z, [0, p.x * 0.4, 0]));
    urnLids.push(at(p.x, PLINTH_TOP + URN_HEIGHT, p.z, [0, 0.3, 0.04]));
  }
  const small = 0.8;
  urns.push(at(3.62, 0, -4.1, [0, 1.1, 0], [small, small, small]));
  urnLids.push(at(3.62, URN_HEIGHT * small, -4.1, [0.05, 0, -0.06], [small, small, small]));
  urns.push(at(-3.45, URN_RADIUS * small, -4.08, [0, -0.5, Math.PI / 2], [small, small, small]));
  urnLids.push(at(-3.15, 0.07, -4.0, [0.35, 0.6, 0.25], [small, small, small]));

  const rubble = RUBBLE.map(([x, z, s, r]) => at(x, RUBBLE_RADIUS * s * 0.7, z, [r, r * 1.7, r * 0.6], [s, s * 0.7, s]));

  return {
    sarcStones,
    sarcLids,
    sarcVoids,
    effigies,
    effigyHeads,
    carvedStones,
    voussoirs,
    slab,
    urns,
    urnLids,
    rubble,
    rings: chainRings(layout),
    links: mummyChains(layout).flatMap((c) => c.links),
  };
}

/** The parts of one fire bowl, in the room frame. Pure. */
export function brazierParts(b: (typeof MUMMY_BRAZIERS)[number]) {
  const B = BRAZIER;
  const bowlBottomY = B.rimY - B.bowlDepth;
  const legs = [0, 1, 2].map((i) => {
    const a = (i * 2 * Math.PI) / 3 + 0.4;
    const top = new Vector3(b.x + 0.09 * Math.cos(a), bowlBottomY + 0.02, b.z + 0.09 * Math.sin(a));
    const foot = new Vector3(b.x + B.footSpread * Math.cos(a), 0, b.z + B.footSpread * Math.sin(a));
    const dir = top.clone().sub(foot);
    const length = dir.length();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
    const e = new Euler().setFromQuaternion(q);
    const mid = top.clone().add(foot).multiplyScalar(0.5);
    return { position: [mid.x, mid.y, mid.z] as Vec3, rotation: [e.x, e.y, e.z] as Vec3, length };
  });
  return {
    legs,
    bowl: [b.x, bowlBottomY, b.z] as Vec3,
    ring: [b.x, 0.12, b.z] as Vec3,
    coals: [b.x, B.rimY - 0.035, b.z] as Vec3,
    flames: [
      { position: [b.x, B.flameY, b.z] as Vec3, scale: [0.06, 0.12, 0.06] as Vec3 },
      { position: [b.x + 0.07, B.flameY - 0.03, b.z + 0.03] as Vec3, scale: [0.04, 0.08, 0.04] as Vec3 },
      { position: [b.x - 0.06, B.flameY - 0.035, b.z - 0.04] as Vec3, scale: [0.04, 0.07, 0.04] as Vec3 },
    ],
  };
}
/** Bowl outline (radius, height above the bowl's foot). */
const BOWL_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.08, 0],
  [0.15, 0.04],
  [0.19, 0.09],
  [BRAZIER.rimRadius, BRAZIER.bowlDepth],
  [0.18, BRAZIER.bowlDepth],
];

/**
 * Every prop as a 3D box in the room frame, for the shared room rules
 * (tests/unit/game/roomRules.ts). Pure.
 */
export function mummyPropBoxes(layout: RoomLayout): MummyPropBox[] {
  const p = mummyPlacements(layout);
  const boxes: MummyPropBox[] = [];
  MUMMY_SARCOPHAGI.forEach((s, i) => {
    const parts = [
      placementBox("base", p.sarcStones[i * 2]),
      placementBox("chest", p.sarcStones[i * 2 + 1]),
      placementBox("lid", p.sarcLids[i]),
      placementBox("effigy", p.effigies[i], [-EFFIGY.radius, -(EFFIGY.length / 2 + EFFIGY.radius), -EFFIGY.radius], [
        EFFIGY.radius,
        EFFIGY.length / 2 + EFFIGY.radius,
        EFFIGY.radius,
      ]),
      placementBox("head", p.effigyHeads[i], [-EFFIGY_HEAD.radius, -EFFIGY_HEAD.radius, -EFFIGY_HEAD.radius], [
        EFFIGY_HEAD.radius,
        EFFIGY_HEAD.radius,
        EFFIGY_HEAD.radius,
      ]),
    ];
    boxes.push(unionBox(`sarcophagus ${s.x < 0 ? "left" : "right"}`, parts));
  });
  for (const c of mummyChains(layout)) boxes.push(chainBox(c.name, c.links, ROOM_LINK));

  // Pillars (base, shaft, capital) and the two plinths (base, shaft, cap): three boxes each.
  for (let i = 0; i < p.carvedStones.length; i += 3) {
    const parts = p.carvedStones.slice(i, i + 3).map((s) => placementBox("stone", s));
    const pillar = i < 6;
    // The plinths stand in the back corners, beyond the last wall clause
    // (z < -4.2), so they hide no clause even though they rise into the band.
    boxes.push(unionBox(pillar ? `arch pillar ${i / 3}` : `corner plinth ${(i - 6) / 3}`, parts, !pillar));
  }
  boxes.push(unionBox("arch", p.voussoirs.map((v) => placementBox("voussoir", v))));
  boxes.push(placementBox("sealed slab", p.slab[0]));
  const backZ = -layout.depth / 2;
  boxes.push({
    name: "tympanum",
    minX: -SLAB.halfWidth,
    maxX: SLAB.halfWidth,
    minY: MUMMY_ARCH.springY,
    maxY: MUMMY_ARCH.springY + SLAB.halfWidth,
    minZ: backZ,
    maxZ: backZ + 0.08,
  });
  boxes.push({
    name: "seal",
    minX: -MUMMY_SEAL.radius - 0.03,
    maxX: MUMMY_SEAL.radius + 0.03,
    minY: MUMMY_SEAL.y - MUMMY_SEAL.radius - 0.03,
    maxY: MUMMY_SEAL.y + MUMMY_SEAL.radius + 0.03,
    minZ: backZ,
    maxZ: backZ + 0.19,
  });
  p.urns.forEach((u, i) => {
    // The urns on the plinths (the first two) share the plinths' corner reason.
    boxes.push({
      ...placementBox(`urn ${i}`, u, [-URN_RADIUS, 0, -URN_RADIUS], [URN_RADIUS, URN_HEIGHT, URN_RADIUS]),
      ...(i < 2 ? { allowInWallBand: true } : {}),
    });
  });
  p.urnLids.forEach((u, i) => {
    boxes.push({
      ...placementBox(`urn lid ${i}`, u, [-0.115, 0, -0.115], [0.115, URN_LID_HEIGHT, 0.115]),
      ...(i < 2 ? { allowInWallBand: true } : {}),
    });
  });
  for (const b of MUMMY_BRAZIERS) {
    const r = BRAZIER.footSpread;
    boxes.push({ name: `fire bowl ${b.x < 0 ? "left" : "right"}`, minX: b.x - r, maxX: b.x + r, minY: 0, maxY: BRAZIER.flameY + 0.12, minZ: b.z - r, maxZ: b.z + r });
  }
  p.rubble.forEach((r, i) => {
    // A chunk fits in a sphere of RUBBLE_RADIUS × its largest scale. Chunks
    // are half sunk into the floor; the part below it is never seen.
    const s = RUBBLE_RADIUS * Math.max(...(r.scale ?? UNIT_SCALE));
    const [x, y, z] = r.position;
    boxes.push({ name: `rubble ${i}`, minX: x - s, maxX: x + s, minY: Math.max(0, y - s), maxY: y + s, minZ: z - s, maxZ: z + s });
  });
  p.rings.forEach((r, i) => {
    const s = RING.radius + RING.tube;
    boxes.push(placementBox(`ring ${i}`, r, [-s, -s, -RING.tube], [s, s, RING.tube]));
  });
  const g = MUMMY_GRATE;
  boxes.push({
    name: "ceiling grate",
    minX: g.x - g.width / 2 - 0.05,
    maxX: g.x + g.width / 2 + 0.05,
    minY: layout.height - 0.06,
    maxY: layout.height,
    minZ: g.z - g.depth / 2 - 0.05,
    maxZ: g.z + g.depth / 2 + 0.05,
  });
  return boxes;
}

/**
 * The props the player walks around: the two sarcophagi, and the two back
 * corners (plinth, urns and fire bowl as one block against both walls).
 * Walkways: 2.85 m between the sarcophagi, 1.6 m to the side walls, 1.25 m
 * from a sarcophagus to a corner block.
 */
export const MUMMY_OBSTACLES: readonly WalkObstacle[] = [
  ...MUMMY_SARCOPHAGI.map(
    (s): WalkObstacle => ({
      minX: s.x - SARCOPHAGUS.base[0] / 2,
      maxX: s.x + SARCOPHAGUS.base[0] / 2,
      minZ: s.z - SARCOPHAGUS.base[2] / 2,
      maxZ: s.z + SARCOPHAGUS.base[2] / 2,
    }),
  ),
  { minX: -4, maxX: -2.75, minZ: -5, maxZ: -3.9 },
  { minX: 2.75, maxX: 4, minZ: -5, maxZ: -3.9 },
];

// ── Lights ───────────────────────────────────────────────────────────

/** One of the crypt's lights. */
export interface CryptLight {
  readonly kind: "shaft" | "fire";
  readonly position: Vec3;
  /** Spot lights only: where the beam points. */
  readonly target?: Vec3;
  /** Candela (physical lights, decay 2). */
  readonly intensity: number;
  readonly distance: number;
  /** Spot lights only: half-angle and penumbra. */
  readonly angle?: number;
  readonly penumbra?: number;
  /** Fire bowls flicker (dimming only); the shaft is steady. */
  readonly flickers: boolean;
  readonly phase: number;
}

/**
 * The pale shaft from the grate: from just under it to a point just behind
 * the wraith's waist, so it lights the crown and shoulders from above and
 * behind (a rim light) and the visible shaft stays behind the veiled face.
 */
export const MUMMY_SHAFT = {
  from: [MUMMY_GRATE.x, 3.9, MUMMY_GRATE.z] as Vec3,
  to: [0, 1.0, -3.2] as Vec3,
  intensity: 8,
  distance: 8,
  angle: 0.3,
  penumbra: 0.9,
  /** The faint visible shaft: radius at the grate and at the floor. */
  topRadius: 0.2,
  bottomRadius: 0.7,
} as const;

const FIRE_INTENSITY = 2.0;
const FIRE_DISTANCE = 5;

/**
 * The crypt's lights. High: the shaft and both fire bowls (3). Low: the shaft
 * and the right fire bowl (2); the left bowl's flame still burns, unlit.
 */
export function mummyLightSpots(quality: Quality): readonly CryptLight[] {
  const s = MUMMY_SHAFT;
  const shaft: CryptLight = {
    kind: "shaft",
    position: s.from,
    target: s.to,
    intensity: s.intensity,
    distance: s.distance,
    angle: s.angle,
    penumbra: s.penumbra,
    flickers: false,
    phase: 0,
  };
  const fires = MUMMY_BRAZIERS.map(
    (b): CryptLight => ({
      kind: "fire",
      position: [b.x, BRAZIER_LIGHT_Y, b.z + 0.1],
      intensity: FIRE_INTENSITY,
      distance: FIRE_DISTANCE,
      flickers: true,
      phase: b.phase,
    }),
  );
  return quality === "Low" ? [shaft, fires[1]] : [shaft, ...fires];
}

/** Deepest dip of a fire bowl's flicker, as a fraction (it only ever dims). */
export const TORCH_FLICKER_DEPTH = 0.18;

/**
 * Brightness multiplier for a fire bowl (light and flame) at `timeSec`: a
 * smooth sum of three slow sines (no steps, so no flashes) between
 * 1 - TORCH_FLICKER_DEPTH and 1, never brighter than steady. Exactly 1 when
 * `steady` (reduced scares or reduced motion).
 */
export function torchFlicker(timeSec: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const wave =
    0.5 * Math.sin(timeSec * 5.1 + phase) + 0.3 * Math.sin(timeSec * 11.3 + phase * 1.7) + 0.2 * Math.sin(timeSec * 19.7 + phase * 2.9);
  return 1 - TORCH_FLICKER_DEPTH * (0.5 + 0.5 * wave);
}

/** The visible shaft as an open cone: centre, rotation (its +y points up the shaft) and length. Pure. */
export function shaftCone(): { position: Vec3; rotation: Vec3; length: number } {
  const s = MUMMY_SHAFT;
  const top = new Vector3(...s.from);
  const dir = new Vector3(...s.to).sub(top).normalize();
  // Down to the floor along the beam.
  const length = top.y / -dir.y;
  const bottom = top.clone().addScaledVector(dir, length);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().negate());
  const e = new Euler().setFromQuaternion(q);
  const mid = top.add(bottom).multiplyScalar(0.5);
  return { position: [mid.x, mid.y, mid.z], rotation: [e.x, e.y, e.z], length };
}

// ── Crypt dust ───────────────────────────────────────────────────────

/** Dust mote count per quality. */
export const DUST_COUNT: Readonly<Record<Quality, number>> = { High: 260, Low: 90 };

/** One drifting mote: base position, fall speed (m/s), sideways wobble phase and rate. */
export interface DustMote {
  readonly base: Vec3;
  readonly speed: number;
  readonly phase: number;
  readonly wobbleHz: number;
}

/** How far a mote wobbles sideways around its base x and z. */
export const DUST_WOBBLE = 0.06;

/** A floor rectangle (x and z ranges) that motes keep out of. */
export interface DustKeepOut {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Motes stay out of the camera's glide path and out of the lines of sight
 * from the spawn to the parchment and to the plaques, so the text never gets
 * specks. Motes fall straight down with only a small wobble, so a keep-out on
 * the floor plan holds at every height. They do drift through the pale shaft
 * round the wraith, where they catch the light.
 */
export const DUST_KEEP_OUT: readonly DustKeepOut[] = [
  { minX: -0.9, maxX: 0.9, minZ: -0.6, maxZ: 5 },
  { minX: -2.1, maxX: 2.5, minZ: -2.4, maxZ: 1.4 },
];

/** The box the motes drift in: inside the walls, from just above the floor to just under the vault. */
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
  return DUST_KEEP_OUT.some((r) => x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin);
}

/** `count` motes spread through the crypt outside the keep-outs. Pure and deterministic. */
export function dustMotes(count: number, layout: RoomLayout): DustMote[] {
  const b = dustBounds(layout);
  const rand = seededRandom(0x6d756d);
  const motes: DustMote[] = [];
  const lerp = (lo: number, hi: number) => lo + (hi - lo) * rand();
  while (motes.length < count) {
    const x = lerp(b.minX + DUST_WOBBLE, b.maxX - DUST_WOBBLE);
    const z = lerp(b.minZ + DUST_WOBBLE, b.maxZ - DUST_WOBBLE);
    const y = lerp(b.minY, b.maxY);
    const speed = lerp(0.02, 0.06);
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

/** A cone of light: apex, unit direction, and the cosine of its half-angle. */
export interface LightCone {
  readonly position: Vec3;
  readonly direction: Vec3;
  readonly cosAngle: number;
}

/** A mote's brightness in the dark: barely there. */
export const DUST_BASE_BRIGHTNESS = 0.04;
const DUST_BEAM_GAIN = 1.4;
const DUST_SHAFT_GAIN = 0.45;

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function coneShare(cone: LightCone, p: Vec3, softness: number): { share: number; dist: number } {
  const d: Vec3 = [p[0] - cone.position[0], p[1] - cone.position[1], p[2] - cone.position[2]];
  const dist = Math.max(1e-4, Math.hypot(d[0], d[1], d[2]));
  const cos = (d[0] * cone.direction[0] + d[1] * cone.direction[1] + d[2] * cone.direction[2]) / dist;
  return { share: smoothstep(cone.cosAngle, cone.cosAngle + (1 - cone.cosAngle) * softness, cos), dist };
}

/**
 * How bright a mote at `p` looks: faint everywhere, bright in the flashlight's
 * cone (fading with distance), and a little brighter in the pale shaft. The
 * dust shader does the same sums on the GPU (DUST_VERTEX); this copy is for
 * the tests. Pure.
 */
export function moteBrightness(p: Vec3, beam: LightCone | null, shaft: LightCone): number {
  let v = DUST_BASE_BRIGHTNESS;
  if (beam) {
    const b = coneShare(beam, p, 0.55);
    v += (DUST_BEAM_GAIN * b.share) / (1 + b.dist * b.dist * 0.35);
  }
  v += DUST_SHAFT_GAIN * coneShare(shaft, p, 0.4).share;
  return v;
}

/** The pale shaft as a light cone, for the dust. */
export function shaftLightCone(): LightCone {
  const s = MUMMY_SHAFT;
  const dir = new Vector3(...s.to).sub(new Vector3(...s.from)).normalize();
  const length = s.from[1] / -dir.y;
  return { position: s.from, direction: [dir.x, dir.y, dir.z], cosAngle: Math.cos(Math.atan(s.bottomRadius / length)) };
}

// ── The ghost's wraps and chain (ghost frame, see ghost/shape.ts) ────

/** The measured back (-z) surface of the wraith at height `y`, like ghostFrontZAt. */
export function ghostBackZAt(y: number): number {
  const rows = GHOST_OUTLINE;
  if (y <= rows[0][0]) return rows[0][3];
  for (let i = 1; i < rows.length; i++) {
    const [y1, , , z1] = rows[i];
    const [y0, , , z0] = rows[i - 1];
    if (y <= y1) return z0 + ((z1 - z0) * (y - y0)) / (y1 - y0);
  }
  return rows[rows.length - 1][3];
}

/**
 * The face void under the veil (Ghost.tsx draws it; ghost/shape.ts FACE_VOID). Bands at face height pass in
 * front of it, so they are not hidden by it.
 */
export const FACE_VOID = SHARED_FACE_VOID;

/** The face void's half-width and front at height `y`, or null outside it. */
function faceVoidAt(y: number): { halfX: number; front: number } | null {
  const k = (y - FACE_VOID.y) / FACE_VOID.halfY;
  if (Math.abs(k) >= 1) return null;
  const s = Math.sqrt(1 - k * k);
  return { halfX: FACE_VOID.halfX * s, front: FACE_VOID.z + FACE_VOID.halfZ * s };
}

/** A horizontal cross-section of the body: half-width, front and back (ghost frame). */
export interface BodySection {
  readonly halfWidth: number;
  readonly front: number;
  readonly back: number;
}

/** How round a cross-section is: 2 is an ellipse; a little more hugs the robe's squarer outline. */
export const SECTION_EXPONENT = 2.6;
/** How far a wrap sits outside the body surface. */
export const WRAP_GAP = 0.012;
/** Each band sits a little further out than the one above, so where tilted bands cross they layer instead of z-fighting. */
export const WRAP_LAYER = 0.003;

/** The gap of wrap band `index` (GHOST_WRAP_BANDS order) off the body. */
export function wrapGap(index: number): number {
  return WRAP_GAP + WRAP_LAYER * index;
}
/** How far the chain's centre line sits outside the body surface (edge-on links still clear it). */
export const CHAIN_GAP = 0.035;

/** The body's cross-section at `y`, grown by `gap`; with `face`, also clear of the face void. */
export function bodySection(y: number, gap: number, face = false): BodySection {
  let halfWidth = ghostHalfWidthAt(y);
  let front = ghostFrontZAt(y);
  if (face) {
    const v = faceVoidAt(y);
    if (v) {
      halfWidth = Math.max(halfWidth, v.halfX);
      front = Math.max(front, v.front);
    }
  }
  return { halfWidth: halfWidth + gap, front: front + gap, back: ghostBackZAt(y) - gap };
}

/** A point on a cross-section's outline at angle `theta` (0 = front, +π/2 = the ghost's +x side). */
export function sectionPoint(s: BodySection, theta: number, n = SECTION_EXPONENT): [x: number, z: number] {
  const c = (s.front + s.back) / 2;
  const bz = (s.front - s.back) / 2;
  const sn = Math.sin(theta);
  const cs = Math.cos(theta);
  return [s.halfWidth * Math.sign(sn) * Math.abs(sn) ** (2 / n), c + bz * Math.sign(cs) * Math.abs(cs) ** (2 / n)];
}

/** The centre (z) of the body's cross-section at `y`. */
function sectionCentreZ(y: number): number {
  return (ghostFrontZAt(y) + ghostBackZAt(y)) / 2;
}

/** One linen band round the body: centre height, height, tilt (dy per metre of x and of z), and a seed for its stains. */
export interface WrapBand {
  readonly y: number;
  readonly height: number;
  readonly slopeX: number;
  readonly slopeZ: number;
  /** At face height: kept in front of the face void. */
  readonly face?: boolean;
  readonly seed: number;
}

/**
 * The wraps, top to bottom: a brow band above the eyes and a gag across the
 * mouth (the pinpoint eyes look out between them), a collar, and four wraps
 * round the chest and the robe. None crosses 1.05 … 1.37 m, where the hands
 * and the book stand out from the body.
 */
export const GHOST_WRAP_BANDS: readonly WrapBand[] = [
  { y: 2.06, height: 0.03, slopeX: 0.12, slopeZ: 0, face: true, seed: 1 },
  { y: GHOST_SHAPE.mouth[1], height: 0.035, slopeX: -0.06, slopeZ: 0, face: true, seed: 2 },
  { y: 1.62, height: 0.055, slopeX: 0.1, slopeZ: -0.05, seed: 3 },
  { y: 1.47, height: 0.065, slopeX: -0.12, slopeZ: 0.04, seed: 4 },
  { y: 0.94, height: 0.07, slopeX: 0.12, slopeZ: -0.04, seed: 5 },
  { y: 0.78, height: 0.075, slopeX: -0.1, slopeZ: 0.05, seed: 6 },
  { y: 0.6, height: 0.075, slopeX: 0.14, slopeZ: -0.03, seed: 7 },
];

/** Wrap segments round the body per quality. */
export const WRAP_SEGMENTS: Readonly<Record<Quality, number>> = { High: 40, Low: 24 };
/** Rows of vertices across a band: bottom edge, middle (bulging a little), top edge. */
const WRAP_ROWS = 3;

/** The wraps as one ribbon mesh: positions, a stain value per vertex (0 = dark grime, 1 = clean linen) and triangles. */
export interface WrapRibbons {
  positions: Float32Array;
  stain: Float32Array;
  indices: Uint16Array;
  /** For each band: [first vertex, vertex count]. */
  bands: [number, number][];
}

/**
 * Builds the wrap ribbons for `bands`, `segments` quads round the body each.
 * Each band follows the body's cross-section at its height (bodySection),
 * tilted by its slopes, with ragged edges and blotchy stains from
 * deterministic noise. Triangles face outwards. Pure.
 */
export function wrapRibbons(bands: readonly WrapBand[], segments: number): WrapRibbons {
  const perBand = (segments + 1) * WRAP_ROWS;
  const positions = new Float32Array(bands.length * perBand * 3);
  const stain = new Float32Array(bands.length * perBand);
  const indices = new Uint16Array(bands.length * segments * (WRAP_ROWS - 1) * 6);
  const ranges: [number, number][] = [];
  let v = 0;
  let t = 0;
  bands.forEach((band, bi) => {
    const sec = bodySection(band.y, wrapGap(bi), band.face);
    const c = (sec.front + sec.back) / 2;
    const first = v;
    for (let i = 0; i <= segments; i++) {
      const theta = (2 * Math.PI * i) / segments;
      const [x0, z0] = sectionPoint(sec, theta);
      const u = (i % segments) / segments;
      const ragged = 1 + 0.18 * valueNoise(band.seed * 13.7 + u * 23);
      const grime = valueNoise(band.seed * 7.3 + u * 9.1);
      const blotch = Math.max(0, valueNoise(band.seed * 3.1 + u * 31 + 5));
      for (let r = 0; r < WRAP_ROWS; r++) {
        const across = r / (WRAP_ROWS - 1) - 0.5;
        const bulge = r === 1 ? 1.004 : 1;
        const x = x0 * bulge;
        const z = c + (z0 - c) * bulge;
        const y = band.y + across * band.height * (r === 1 ? 1 : ragged) + band.slopeX * x + band.slopeZ * (z - c);
        positions.set([x, y, z], v * 3);
        const edge = r === 1 ? 0 : 0.14;
        stain[v] = Math.min(0.95, Math.max(0.2, 0.66 + 0.22 * grime - 0.35 * blotch - edge));
        v++;
      }
    }
    for (let i = 0; i < segments; i++) {
      for (let r = 0; r < WRAP_ROWS - 1; r++) {
        const a = first + i * WRAP_ROWS + r;
        const b = a + 1;
        const cNext = a + WRAP_ROWS;
        const d = cNext + 1;
        indices.set([a, cNext, b, b, cNext, d], t);
        t += 6;
      }
    }
    ranges[bi] = [first, v - first];
  });
  return { positions, stain, indices, bands: ranges };
}

/** The loose end trailing from the lowest wrap, on the front-right of the robe. */
export const GHOST_TAIL = { theta: 0.4, length: 0.28, width: 0.055, lean: 0.25 } as const;
const TAIL_SWAY_ANGLE = 0.12;
const TAIL_SWAY_HZ = 0.3;

/** Where the loose end hangs from (ghost frame), and its yaw (facing outwards). */
export function ghostTailAnchor(): { position: Vec3; yaw: number } {
  const band = GHOST_WRAP_BANDS[GHOST_WRAP_BANDS.length - 1];
  const sec = bodySection(band.y, wrapGap(GHOST_WRAP_BANDS.length - 1) + 0.004);
  const [x, z] = sectionPoint(sec, GHOST_TAIL.theta);
  const y = band.y - band.height / 2 + band.slopeX * x;
  return { position: [x, y, z], yaw: Math.atan2(x, z - (sec.front + sec.back) / 2) };
}

/** The chain wound round the wraith: from the chest at the front, 1.1 turns down to the front-right hip. */
export const GHOST_CHAIN = { yStart: 1.55, yEnd: 0.9, thetaStart: 0, thetaEnd: 2 * Math.PI + 0.6 } as const;

/** Points along the wound chain's centre line (ghost frame). Pure. */
export function ghostChainPath(steps = 120): Vec3[] {
  const g = GHOST_CHAIN;
  const out: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const y = g.yStart + (g.yEnd - g.yStart) * s;
    const [x, z] = sectionPoint(bodySection(y, CHAIN_GAP), g.thetaStart + (g.thetaEnd - g.thetaStart) * s);
    out.push([x, y, z]);
  }
  return out;
}

/** Flat links on the body face outwards from its centre line. */
const bodyNormal: LinkNormal = (p) => new Vector3(p.x, 0, p.z - sectionCentreZ(p.y));

/** The wound chain's links (ghost frame). Pure. */
export function ghostChainLinks(): Placement[] {
  return chainLinks(ghostChainPath(), GHOST_LINK, bodyNormal);
}

/** The links, worked out once (a stable identity, so the InstancedMesh is filled once). */
const GHOST_CHAIN_LINKS: readonly Placement[] = ghostChainLinks();

/** The padlock hanging from the chain's end (ghost frame): its body centre and yaw (facing outwards). */
export const GHOST_PADLOCK = (() => {
  const path = ghostChainPath();
  const [x, y, z] = path[path.length - 1];
  const cz = sectionCentreZ(y);
  const out = new Vector3(x, 0, z - cz).normalize();
  return {
    position: [x + out.x * 0.015, y - 0.075, z + out.z * 0.015] as Vec3,
    yaw: Math.atan2(out.x, out.z),
  };
})();
const PADLOCK = { width: 0.075, height: 0.06, depth: 0.03, shackle: 0.022, wire: 0.006 } as const;

/** The Killer pulse on the feature: 0.75 … 1 at KILLER_PULSE_HZ when pulsing, else exactly 1. */
export function featurePulse(pulsing: boolean, timeSec: number): number {
  return pulsing ? 0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec) : 1;
}

/** Emissive intensity of the linen: a faint ghost-light in the cloth, stronger with severity. */
export function wrapEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  return 0.015 + 0.04 * glow * featurePulse(pulsing, timeSec);
}

/** Emissive intensity of the chain's bone-white edge glint (it shows only at grazing angles, see edgeGlow). */
export function chainEdgeEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  return 0.05 + 0.25 * glow * featurePulse(pulsing, timeSec);
}

// ── Triangle budget ──────────────────────────────────────────────────

/** Triangles in the three.js geometries used here. */
const TRI = {
  box: 12,
  torus: (radial: number, tubular: number) => 2 * radial * tubular,
  lathe: (points: number, segments: number) => 2 * segments * (points - 1),
  cylinder: (radial: number, open = false) => (open ? 2 * radial : 4 * radial),
  sphere: (w: number, h: number) => 2 * w * (h - 1),
  capsule: (cap: number, radial: number) => 2 * radial * (2 * cap + 1),
  dodecahedron: 36,
  circle: (segments: number) => segments,
  plane: 2,
} as const;
const LINK_TRIANGLES = TRI.torus(LINK_SEGMENTS.radial, LINK_SEGMENTS.tubular);
const CAPSULE_SEGMENTS = { cap: 3, radial: 10 } as const;
const HEAD_SEGMENTS = { w: 10, h: 7 } as const;
const FLAME_SEGMENTS = { w: 8, h: 6 } as const;
const SEAL_SEGMENTS = 20;
const TYMPANUM_SEGMENTS = 16;
const SHAFT_SEGMENTS = 16;
const GRATE_BARS = 5;

/** Triangles in the crypt's props (room side). Pure. */
export function mummyPropTriangles(layout: RoomLayout): number {
  const p = mummyPlacements(layout);
  const boxes = p.sarcStones.length + p.sarcLids.length + p.sarcVoids.length + p.carvedStones.length + p.voussoirs.length + p.slab.length;
  const brazier =
    3 * TRI.cylinder(6) + TRI.lathe(BOWL_PROFILE.length, LATHE_SEGMENTS) + TRI.torus(4, 12) + TRI.cylinder(12) + 3 * TRI.sphere(FLAME_SEGMENTS.w, FLAME_SEGMENTS.h);
  const grate = 4 * TRI.box + GRATE_BARS * TRI.box + TRI.plane;
  return (
    boxes * TRI.box +
    p.effigies.length * TRI.capsule(CAPSULE_SEGMENTS.cap, CAPSULE_SEGMENTS.radial) +
    p.effigyHeads.length * TRI.sphere(HEAD_SEGMENTS.w, HEAD_SEGMENTS.h) +
    TRI.circle(TYMPANUM_SEGMENTS) +
    TRI.cylinder(SEAL_SEGMENTS) +
    TRI.torus(4, SEAL_SEGMENTS) +
    p.urns.length * TRI.lathe(URN_PROFILE.length, LATHE_SEGMENTS) +
    p.urnLids.length * TRI.lathe(URN_LID_PROFILE.length, LATHE_SEGMENTS) +
    p.rubble.length * TRI.dodecahedron +
    p.rings.length * TRI.torus(4, 10) +
    p.links.length * LINK_TRIANGLES +
    MUMMY_BRAZIERS.length * brazier +
    grate +
    TRI.cylinder(SHAFT_SEGMENTS, true)
  );
}

/** Triangles in the ghost's wraps, loose end, chain and padlock on `quality`. Pure. */
export function mummyFeatureTriangles(quality: Quality = "High"): number {
  const wraps = GHOST_WRAP_BANDS.length * WRAP_SEGMENTS[quality] * (WRAP_ROWS - 1) * 2;
  const tail = 2 * 4;
  const padlock = 2 * TRI.box + TRI.torus(4, 6);
  return wraps + tail + GHOST_CHAIN_LINKS.length * LINK_TRIANGLES + padlock;
}

/** Everything this costume adds to a frame (props and ghost feature, High quality): must stay ≤ ROOM_PROP_TRIANGLE_BUDGET. */
export function mummyTriangleEstimate(layout: RoomLayout): number {
  return mummyPropTriangles(layout) + mummyFeatureTriangles("High");
}

// ── Colours ──────────────────────────────────────────────────────────

const IRON: HexColour = "#26231F";
const GHOST_IRON: HexColour = "#2E2B28";
/** Aged linen on the wraith, and the grime its stains fade to. */
const LINEN = new Color("#8c8270");
const GRIME = new Color("#3b3024");
const TAIL_LINEN: HexColour = "#8F846F";
const FIRE: HexColour = "#FF9A4A";
/** Flames and embers are HDR-bright, so they bloom a little (bloom starts at luminance 1.4). */
const FLAME_BRIGHTNESS = 3.2;
const COAL_EMISSIVE = 0.9;
/** Pale, cold sky colour mixed into the shaft. */
const COLD: HexColour = "#AEBDCC";

// ── Components ───────────────────────────────────────────────────────

const noRaycast = () => undefined;
const MAX_DELTA_SEC = 0.1;

/** One InstancedMesh: the child geometry (and material, unless `material` is given), drawn once per placement. */
function Instanced({
  placements,
  material,
  castShadow = false,
  renderOrder,
  children,
}: {
  placements: readonly Placement[];
  material?: Material;
  castShadow?: boolean;
  renderOrder?: number;
  children: ReactNode;
}) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const m = new Matrix4();
    placements.forEach((p, i) => mesh.setMatrixAt(i, placementMatrix(p, m)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements]);
  return (
    <instancedMesh
      key={placements.length}
      ref={ref}
      args={[undefined, undefined, placements.length]}
      {...(material ? { material } : {})}
      castShadow={castShadow}
      receiveShadow
      renderOrder={renderOrder}
      raycast={noRaycast}
    >
      {children}
    </instancedMesh>
  );
}

/** The urn, lid and bowl outlines as lathe points (module level, so the geometry args never change). */
const URN_POINTS = URN_PROFILE.map(([r, y]) => new Vector2(r, y));
const URN_LID_POINTS = URN_LID_PROFILE.map(([r, y]) => new Vector2(r, y));
const BOWL_POINTS = BOWL_PROFILE.map(([r, y]) => new Vector2(r, y));

/** One low iron fire bowl with its embers and flames; flickers (dims only) unless `steady`. */
function FireBowl({ index, steady }: { index: number; steady: boolean }) {
  const b = MUMMY_BRAZIERS[index];
  const parts = useMemo(() => brazierParts(b), [b]);
  const flameRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const coalRef = useRef<MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    const k = torchFlicker(clock.elapsedTime, b.phase, steady);
    const f = FLAME_BRIGHTNESS * k;
    for (const m of flameRefs.current) m?.color.set(FIRE).multiplyScalar(f);
    if (coalRef.current) coalRef.current.emissiveIntensity = COAL_EMISSIVE * k;
  });
  const iron = <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.6} />;
  return (
    <group name={`mummy-fire-bowl-${index}`}>
      {parts.legs.map((l, i) => (
        <mesh key={i} position={[...l.position]} rotation={[...l.rotation]} raycast={noRaycast}>
          <cylinderGeometry args={[0.012, 0.016, l.length, 6]} />
          {iron}
        </mesh>
      ))}
      <mesh position={[...parts.ring]} rotation={[Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <torusGeometry args={[0.16, 0.008, 4, 12]} />
        {iron}
      </mesh>
      <mesh position={[...parts.bowl]} raycast={noRaycast}>
        <latheGeometry args={[BOWL_POINTS, LATHE_SEGMENTS]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.6} side={DoubleSide} />
      </mesh>
      <mesh position={[...parts.coals]} raycast={noRaycast}>
        <cylinderGeometry args={[BRAZIER.rimRadius - 0.03, BRAZIER.rimRadius - 0.05, 0.03, 12]} />
        <meshStandardMaterial ref={coalRef} color="#1a1410" emissive={FIRE} emissiveIntensity={COAL_EMISSIVE} roughness={1} />
      </mesh>
      {parts.flames.map((f, i) => (
        <mesh key={i} position={[...f.position]} scale={[...f.scale]} raycast={noRaycast}>
          <sphereGeometry args={[1, FLAME_SEGMENTS.w, FLAME_SEGMENTS.h]} />
          <meshBasicMaterial
            ref={(m) => {
              flameRefs.current[i] = m;
            }}
            color={FIRE}
            transparent
            opacity={i === 0 ? 0.95 : 0.8}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/** The barred grate in the vault, and the cold sky glow behind its bars. */
function Grate({ colour, layout }: { colour: HexColour; layout: RoomLayout }) {
  const g = MUMMY_GRATE;
  const y = layout.height - 0.015;
  const sky = useMemo(() => new Color(blend(colour, COLD, 0.5)).multiplyScalar(1.6), [colour]);
  const iron = <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.6} />;
  const frame: [Vec3, Vec3][] = [
    [[g.x, y, g.z - g.depth / 2], [g.width + 0.1, 0.03, 0.05]],
    [[g.x, y, g.z + g.depth / 2], [g.width + 0.1, 0.03, 0.05]],
    [[g.x - g.width / 2, y, g.z], [0.05, 0.03, g.depth]],
    [[g.x + g.width / 2, y, g.z], [0.05, 0.03, g.depth]],
  ];
  return (
    <group name="mummy-grate">
      <mesh position={[g.x, layout.height - 0.004, g.z]} rotation={[Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <planeGeometry args={[g.width, g.depth]} />
        <meshBasicMaterial color={sky} />
      </mesh>
      {frame.map(([p, s], i) => (
        <mesh key={`f${i}`} position={[...p]} scale={[...s]} raycast={noRaycast}>
          <boxGeometry />
          {iron}
        </mesh>
      ))}
      {Array.from({ length: GRATE_BARS }, (_, i) => (
        <mesh key={`b${i}`} position={[g.x - g.width / 2 + (g.width * (i + 1)) / (GRATE_BARS + 1), y - 0.005, g.z]} scale={[0.022, 0.022, g.depth]} raycast={noRaycast}>
          <boxGeometry />
          {iron}
        </mesh>
      ))}
    </group>
  );
}

const DUST_VERTEX = /* glsl */ `
  attribute float phase;
  uniform vec3 uLightPos;
  uniform vec3 uLightDir;
  uniform float uCosOuter;
  uniform float uBeamOn;
  uniform vec3 uShaftPos;
  uniform vec3 uShaftDir;
  uniform float uShaftCos;
  uniform float uPixelRatio;
  varying float vBright;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Faint everywhere; bright in the flashlight cone (fading with distance), and a little in the pale shaft.
    vec3 toMote = world.xyz - uLightPos;
    float dist = max(length(toMote), 1e-4);
    float cosA = dot(toMote / dist, uLightDir);
    float inBeam = uBeamOn * smoothstep(uCosOuter, mix(uCosOuter, 1.0, 0.55), cosA) / (1.0 + dist * dist * 0.35);
    vec3 toShaft = world.xyz - uShaftPos;
    float ds = max(length(toShaft), 1e-4);
    float inShaft = smoothstep(uShaftCos, mix(uShaftCos, 1.0, 0.4), dot(toShaft / ds, uShaftDir));
    vBright = ${DUST_BASE_BRIGHTNESS.toFixed(3)} + ${DUST_BEAM_GAIN.toFixed(3)} * inBeam + ${DUST_SHAFT_GAIN.toFixed(3)} * inShaft;
    vec4 mv = viewMatrix * world;
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * (2.2 + fract(phase * 7.13) * 2.0) * (2.0 / max(-mv.z, 0.25)), 1.0, 8.0);
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  varying float vBright;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColour * vBright * soft * 0.4, 1.0);
  }
`;

/** Scratch vectors for the dust's per-frame light maths (module level: never hook values). */
const scratchPos = new Vector3();
const scratchTarget = new Vector3();

/**
 * Crypt dust drifting down through the room, lit by the flashlight's cone
 * (found by name in the scene, kept in a ref) and by the pale shaft. Frozen
 * in place under reduced motion; fewer motes on Low.
 */
function CryptDust({ colour, layout, quality, reducedMotion }: RoomCostumeContext) {
  const count = DUST_COUNT[quality];
  const motes = useMemo(() => dustMotes(count, layout), [count, layout]);
  const geometry = useMemo(() => {
    const positions = new Float32Array(motes.length * 3);
    const phases = new Float32Array(motes.length);
    motes.forEach((m, i) => {
      positions.set(dustPosition(m, 0, layout), i * 3);
      phases[i] = m.phase;
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("phase", new BufferAttribute(phases, 1));
    return g;
  }, [motes, layout]);
  const material = useMemo(() => {
    const shaft = shaftLightCone();
    return new ShaderMaterial({
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uLightPos: { value: new Vector3() },
        uLightDir: { value: new Vector3(0, 0, -1) },
        uCosOuter: { value: Math.cos(0.4) },
        uBeamOn: { value: 0 },
        uShaftPos: { value: new Vector3(...shaft.position) },
        uShaftDir: { value: new Vector3(...shaft.direction) },
        uShaftCos: { value: shaft.cosAngle },
        uPixelRatio: { value: 1 },
        uColour: { value: new Color(blend(colour, "#C9C2B4", 0.4)) },
      },
    });
  }, [colour]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const scene = useThree((s) => s.scene);
  const flashlight = useRef<SpotLight | null>(null);
  const nextLook = useRef(0);
  useEffect(() => {
    const found = scene.getObjectByName("flashlight");
    flashlight.current = found !== undefined && (found as SpotLight).isSpotLight === true ? (found as SpotLight) : null;
  }, [scene]);

  const pointsRef = useRef<Points>(null);
  const time = useRef(0);
  useFrame((state, delta) => {
    const points = pointsRef.current;
    if (points === null) return;
    // The flashlight may mount after the room: look for it again about once a second.
    if ((flashlight.current === null || flashlight.current.parent === null) && state.clock.elapsedTime >= nextLook.current) {
      const found = scene.getObjectByName("flashlight");
      flashlight.current = found !== undefined && (found as SpotLight).isSpotLight === true ? (found as SpotLight) : null;
      nextLook.current = state.clock.elapsedTime + 1;
    }
    const mat = points.material;
    if (mat instanceof ShaderMaterial) {
      const u = mat.uniforms;
      u.uPixelRatio.value = state.gl.getPixelRatio() * (state.size.height / 800);
      const light = flashlight.current;
      if (light !== null && light.parent !== null && light.visible) {
        light.getWorldPosition(scratchPos);
        light.target.getWorldPosition(scratchTarget);
        (u.uLightPos.value as Vector3).copy(scratchPos);
        (u.uLightDir.value as Vector3).copy(scratchTarget).sub(scratchPos).normalize();
        u.uCosOuter.value = Math.cos(light.angle);
        u.uBeamOn.value = light.intensity > 0 ? 1 : 0;
      } else {
        u.uBeamOn.value = 0;
      }
    }
    if (reducedMotion) return;
    time.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const attr = points.geometry.getAttribute("position") as BufferAttribute;
    const array = attr.array as Float32Array;
    for (let i = 0; i < motes.length; i++) array.set(dustPosition(motes[i], time.current, layout), i * 3);
    attr.needsUpdate = true;
  });

  // frustumCulled off: the motes move every frame, so the first bounding sphere would go stale.
  return <points ref={pointsRef} name="mummy-dust" geometry={geometry} material={material} frustumCulled={false} raycast={noRaycast} />;
}

function MummyProps(ctx: RoomCostumeContext) {
  const { colour, layout, quality, reducedScares, reducedMotion } = ctx;
  const high = quality === "High";
  const p = useMemo(() => mummyPlacements(layout), [layout]);
  const backZ = -layout.depth / 2;
  const steady = reducedScares || reducedMotion;

  const stoneLarge = usePbrMaterial("old_stone_wall", [1, 1], { color: "#6F675C" });
  const stoneSmall = usePbrMaterial("old_stone_wall", [0.35, 0.35], { color: "#7A7165" });
  const stoneDark = usePbrMaterial("old_stone_wall", [1.2, 1.2], { color: "#4B453E" });
  const plaster = usePbrMaterial("damaged_plaster", [0.5, 0.5], { color: "#7F7464" });
  const brick = usePbrMaterial("dark_brick_wall", [2, 1], { color: "#4A3F38" });

  return (
    <group name="mummy-props">
      {/* Sarcophagi: base and chest, lid, the dark gap of the ajar one, and the worn effigies. */}
      <Instanced placements={p.sarcStones} material={stoneDark} castShadow={high}>
        <boxGeometry />
      </Instanced>
      <Instanced placements={p.sarcLids} material={stoneLarge} castShadow={high}>
        <boxGeometry />
      </Instanced>
      <Instanced placements={p.sarcVoids}>
        <boxGeometry />
        <meshBasicMaterial color="#000000" />
      </Instanced>
      <Instanced placements={p.effigies} material={stoneSmall}>
        <capsuleGeometry args={[EFFIGY.radius, EFFIGY.length, CAPSULE_SEGMENTS.cap, CAPSULE_SEGMENTS.radial]} />
      </Instanced>
      <Instanced placements={p.effigyHeads} material={stoneSmall}>
        <sphereGeometry args={[EFFIGY_HEAD.radius, HEAD_SEGMENTS.w, HEAD_SEGMENTS.h]} />
      </Instanced>

      {/* The archway, the plinths, the sealed slab, the brick tympanum and the carved seal. */}
      <Instanced placements={p.carvedStones} material={stoneSmall} castShadow={high}>
        <boxGeometry />
      </Instanced>
      <Instanced placements={p.voussoirs} material={stoneSmall}>
        <boxGeometry />
      </Instanced>
      <Instanced placements={p.slab} material={stoneDark}>
        <boxGeometry />
      </Instanced>
      <mesh position={[0, MUMMY_ARCH.springY, backZ + 0.03]} material={brick} receiveShadow raycast={noRaycast}>
        <circleGeometry args={[SLAB.halfWidth, TYMPANUM_SEGMENTS, 0, Math.PI]} />
      </mesh>
      <mesh position={[0, MUMMY_SEAL.y, backZ + 0.14]} rotation={[Math.PI / 2, 0, 0]} material={stoneSmall} receiveShadow raycast={noRaycast}>
        <cylinderGeometry args={[MUMMY_SEAL.radius, MUMMY_SEAL.radius, 0.04, SEAL_SEGMENTS]} />
      </mesh>
      <mesh position={[0, MUMMY_SEAL.y, backZ + 0.16]} material={stoneLarge} receiveShadow raycast={noRaycast}>
        <torusGeometry args={[MUMMY_SEAL.radius, 0.025, 4, SEAL_SEGMENTS]} />
      </mesh>

      {/* Lidded urns in weathered plaster. */}
      <Instanced placements={p.urns} material={plaster}>
        <latheGeometry args={[URN_POINTS, LATHE_SEGMENTS]} />
      </Instanced>
      <Instanced placements={p.urnLids} material={plaster}>
        <latheGeometry args={[URN_LID_POINTS, LATHE_SEGMENTS]} />
      </Instanced>

      <Instanced placements={p.rubble} material={stoneSmall}>
        <dodecahedronGeometry args={[RUBBLE_RADIUS, 0]} />
      </Instanced>

      {/* Iron: every room chain's links, and the rings that hold them. */}
      <Instanced placements={p.links}>
        <torusGeometry args={[ROOM_LINK.radius, ROOM_LINK.tube, LINK_SEGMENTS.radial, LINK_SEGMENTS.tubular]} />
        <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.rings}>
        <torusGeometry args={[RING.radius, RING.tube, 4, 10]} />
        <meshStandardMaterial color={IRON} metalness={0.75} roughness={0.55} />
      </Instanced>

      {MUMMY_BRAZIERS.map((b, i) => (
        <FireBowl key={b.x} index={i} steady={steady} />
      ))}
      <Grate colour={colour} layout={layout} />
      <CryptDust {...ctx} />
    </group>
  );
}

/** One fire bowl's light: flickers (dims only) unless `steady`, in step with its flame. */
function FireLight({ spot, colour, steady }: { spot: CryptLight; colour: HexColour; steady: boolean }) {
  const ref = useRef<PointLight>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.intensity = spot.intensity * torchFlicker(clock.elapsedTime, spot.phase, steady || !spot.flickers);
  });
  return <pointLight ref={ref} color={colour} intensity={spot.intensity} distance={spot.distance} decay={2} position={[...spot.position]} />;
}

function MummyLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = mummyLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  const shaftColour = blend(colour, COLD, 0.55);
  const fireColour = blend(FIRE, colour, 0.8);
  const shaft = spots[0];
  const target = useMemo(() => {
    const o = new Object3D();
    o.position.set(...MUMMY_SHAFT.to);
    return o;
  }, []);
  const cone = useMemo(() => shaftCone(), []);
  return (
    <group name="mummy-lighting">
      <primitive object={target} />
      <spotLight
        name="mummy-shaft"
        color={shaftColour}
        intensity={shaft.intensity}
        distance={shaft.distance}
        angle={shaft.angle}
        penumbra={shaft.penumbra}
        decay={2}
        position={[...shaft.position]}
        target={target}
      />
      {spots.slice(1).map((spot) => (
        <FireLight key={`${quality}-${spot.position.join(",")}`} spot={spot} colour={fireColour} steady={steady} />
      ))}
      {/* The faint visible shaft of pale light from the grate down through the wraith. */}
      <mesh position={[...cone.position]} rotation={[...cone.rotation]} raycast={noRaycast} renderOrder={1}>
        <cylinderGeometry args={[MUMMY_SHAFT.topRadius, MUMMY_SHAFT.bottomRadius, cone.length, SHAFT_SEGMENTS, 1, true]} />
        <meshBasicMaterial
          color={shaftColour}
          transparent
          opacity={0.035}
          blending={AdditiveBlending}
          depthWrite={false}
          side={DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/** Marks the feature's materials, so useFrame can find them for the glow and the Killer pulse. */
const WRAP_DATA = { mummyWrap: true } as const;
const CHAIN_DATA = { mummyChain: true } as const;

/**
 * Turns the emissive into an edge glint: emissive light only where the
 * surface turns away from the view (Fresnel), so the dark iron catches a
 * bone-white rim instead of glowing all over.
 */
function edgeGlow(shader: WebGLProgramParametersWithUniforms): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <emissivemap_fragment>",
    "#include <emissivemap_fragment>\n  totalEmissiveRadiance *= pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);",
  );
}

/** The wrap ribbons as a geometry, with stained-linen vertex colours (linear). */
function wrapGeometry(segments: number): BufferGeometry {
  const r = wrapRibbons(GHOST_WRAP_BANDS, segments);
  const colours = new Float32Array(r.stain.length * 3);
  const c = new Color();
  for (let i = 0; i < r.stain.length; i++) {
    c.copy(GRIME).lerp(LINEN, r.stain[i]);
    colours.set([c.r, c.g, c.b], i * 3);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(r.positions, 3));
  g.setAttribute("color", new BufferAttribute(colours, 3));
  g.setIndex(new BufferAttribute(r.indices, 1));
  g.computeVertexNormals();
  return g;
}

/**
 * Stained linen wraps (a gag across the mouth, a brow band, the eyes left
 * clear), a loose end, and an iron chain wound round the body with a padlock.
 * All materials are transparent, so the Ghost can fade them.
 */
function MummyGhostFeature({ colour, glow, pulsing, quality, reducedMotion }: RoomCostumeContext) {
  const segments = WRAP_SEGMENTS[quality];
  const ribbon = useMemo(() => wrapGeometry(segments), [segments]);
  useEffect(() => () => ribbon.dispose(), [ribbon]);
  const accent = useMemo(() => mutedColour(colour, 0.5), [colour]);
  const tail = useMemo(() => ghostTailAnchor(), []);
  const lock = GHOST_PADLOCK;

  const rootRef = useRef<Group>(null);
  const tailRef = useRef<Group>(null);
  const tailTime = useRef(0);
  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    const wrap = wrapEmissive(glow, pulsing, t);
    const chain = chainEdgeEmissive(glow, pulsing, t);
    rootRef.current?.traverse((obj) => {
      const m = (obj as { material?: unknown }).material;
      if (!(m instanceof MeshStandardMaterial)) return;
      if (m.userData.mummyWrap === true) m.emissiveIntensity = wrap;
      else if (m.userData.mummyChain === true) m.emissiveIntensity = chain;
    });
    if (!reducedMotion) tailTime.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (tailRef.current) tailRef.current.rotation.z = TAIL_SWAY_ANGLE * Math.sin(2 * Math.PI * TAIL_SWAY_HZ * tailTime.current);
  });

  const linen = (
    <meshStandardMaterial
      vertexColors
      emissive={accent}
      emissiveIntensity={wrapEmissive(glow, false, 0)}
      roughness={1}
      transparent
      opacity={0.96}
      depthWrite={false}
      side={DoubleSide}
      userData={WRAP_DATA}
    />
  );
  const iron = (
    <meshStandardMaterial
      color={GHOST_IRON}
      emissive={accent}
      emissiveIntensity={chainEdgeEmissive(glow, false, 0)}
      metalness={0.7}
      roughness={0.5}
      transparent
      opacity={1}
      userData={CHAIN_DATA}
      onBeforeCompile={edgeGlow}
    />
  );

  return (
    <group ref={rootRef} name="mummy-wraps">
      {/* Drawn after the body (renderOrder 2), so the wraps sit on the robe and the gag covers the mouth. */}
      <mesh geometry={ribbon} renderOrder={2} raycast={noRaycast}>
        {linen}
      </mesh>
      {/* A loose end trailing from the lowest wrap, swaying gently (still under reduced motion). */}
      <group position={[...tail.position]} rotation={[0, tail.yaw, 0]}>
        <group ref={tailRef}>
          <mesh position={[0, -GHOST_TAIL.length / 2, 0.01]} rotation={[GHOST_TAIL.lean, 0, 0]} renderOrder={2} raycast={noRaycast}>
            <planeGeometry args={[GHOST_TAIL.width, GHOST_TAIL.length, 1, 4]} />
            <meshStandardMaterial color={TAIL_LINEN} roughness={1} transparent opacity={0.92} depthWrite={false} side={DoubleSide} />
          </mesh>
        </group>
      </group>
      {/* The wound chain and its padlock, drawn last so they sit on the wraps. */}
      <Instanced placements={GHOST_CHAIN_LINKS} renderOrder={3}>
        <torusGeometry args={[GHOST_LINK.radius, GHOST_LINK.tube, LINK_SEGMENTS.radial, LINK_SEGMENTS.tubular]} />
        {iron}
      </Instanced>
      <group position={[...lock.position]} rotation={[0, lock.yaw, 0]}>
        <mesh renderOrder={3} raycast={noRaycast}>
          <boxGeometry args={[PADLOCK.width, PADLOCK.height, PADLOCK.depth]} />
          {iron}
        </mesh>
        <mesh position={[0, PADLOCK.height / 2, 0]} renderOrder={3} raycast={noRaycast}>
          <torusGeometry args={[PADLOCK.shackle, PADLOCK.wire, 4, 6, Math.PI]} />
          {iron}
        </mesh>
        <mesh position={[0, -0.006, PADLOCK.depth / 2 + 0.001]} scale={[0.008, 0.018, 0.002]} renderOrder={3} raycast={noRaycast}>
          <boxGeometry />
          <meshBasicMaterial color="#000000" transparent opacity={1} />
        </mesh>
      </group>
    </group>
  );
}

export const mummyCostume: RoomCostume = {
  monsterType: "Mummy",
  surfaces: {
    // Dark flagstones: the stone set at a smaller tile, darker and a touch smoother underfoot.
    floor: { texture: "old_stone_wall", tint: "#5B554D", tileMetres: 1.6, roughness: 0.9 },
    // Full-height stone walls: no wainscot in a crypt.
    wall: { texture: "old_stone_wall", tint: "#7D7468" },
    wainscot: null,
    ceiling: { texture: "damaged_plaster", tint: "#504B45" },
    // Heavy stone ribs across the vault.
    beams: { texture: "old_stone_wall", tint: "#5A5249", tileMetres: 1.2 },
    trim: { texture: "dark_brick_wall", tint: "#5A4C44" },
  },
  obstacles: MUMMY_OBSTACLES,
  Props: MummyProps,
  Lighting: MummyLighting,
  GhostFeature: MummyGhostFeature,
  ambientDrone: "mummy",
};
