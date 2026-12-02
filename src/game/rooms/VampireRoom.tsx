// Vampire costume: a neglected, candlelit dining hall in the gritty PC-horror
// style (Requirements 12.3, 12.4, 13.2, 13.6; horror-design.md "Visual
// direction"). The Vampire drains your money, so the room is a feast laid for
// nobody: a clothed table, high-backed chairs, brass goblets, candles and a
// lantern chandelier, all real CC0 Poly Haven files (effects/manorAssets.ts).
//
// What the player sees from the room spawn (0.1, 1.7, 1.3), looking at the
// wraith 4.5 m ahead:
//
// - Left mid-ground: the `dining_table` (with its cloth) turned lengthwise
//   along z, on a dark red `dirty_carpet` rug. Four `ArmChair_01` chairs face
//   it (one at each end, two along its inner side), drawn as one
//   ModelInstances. `brass_goblets` and two Candlesticks stand on the cloth.
//   The encounter's choice plaques hang above the far end of the table.
// - Above the table: the `lantern_chandelier_01` on a short iron rod from a
//   ceiling rose, its lamp a dim warm glow, between two ceiling beams.
// - Behind the wraith: a low dark-oak sideboard against the back wall with two
//   more Candlesticks, so a faint crimson candle glow outlines the wraith.
// - The right side stays open: the boss parchment hangs there.
//
// The shell dresses the room in old_wood_floor planks, a darker, redder
// decrepit_wallpaper over dark oak wainscot, and a damaged_plaster ceiling
// with dark beams (`surfaces` below).
//
// Lighting: three dim, warm, crimson-tinted point lights on High (the
// chandelier, the table candles, the sideboard candles), two on Low. They
// flicker by dimming only, never brighter than steady, and hold steady under
// reduced scares or reduced motion. No light of this room casts shadows: the
// player's flashlight is the only shadow caster, and on High the table, the
// chairs and the sideboard cast into it.
//
// The ghost's feature: two slender, curved ivory fangs just in front of the
// face void under the hood, a faint crimson glint in the mouth (stronger with
// severity, pulsing only for a Killer with reduced motion off) and a slow
// aura of dark crimson mist rising round the robe (fewer puffs on Low, frozen
// under reduced motion). Spooky, PG-13: no blood.
//
// Every number the layout uses is a pure, exported helper so the unit test
// can check it against the shared room rules (tests/unit/game/roomRules.ts):
// vampirePlacements, vampirePropBoxes, vampireObstacles, vampireLightSpots,
// candleFlicker, fangGlint, vampireFangPlacements, vampireTriangleEstimate.
//
// Disposal: models and PBR materials come from manorAssets.ts and
// ModelInstances, which dispose their own. The fang geometry and the mist's
// geometry and shader are made with `new` and disposed in effect cleanups.
// Everything else is declarative JSX, which R3F disposes.

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  ShaderMaterial,
  type MeshBasicMaterial,
  type Object3D,
  type PointLight,
  type Points,
} from "three";
import type { HexColour } from "@/lib/theme";
import { MODEL_TRIANGLES, type ManorModelId } from "@/game/effects/assetIds";
import { ignoreRaycasts, tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
import ModelInstances, { type ModelTransform } from "@/game/effects/ModelInstances";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import { mutedColour } from "@/game/ghost/wraithMaterial";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import Candlestick, { CANDLESTICK_PROFILE, CANDLESTICK_TRIANGLES, FLAME_Y } from "@/game/rooms/Candlestick";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, RoomSurfaces, Vec3, WalkObstacle } from "@/game/rooms/costume";

// ── Room frame ───────────────────────────────────────────────────────

/** The parts of the room layout the placements depend on. */
export type VampireFrame = Pick<RoomLayout, "width" | "depth" | "height">;

/**
 * The shared room size (ROOM_LAYOUT in rooms/costumes.ts). The costume's
 * static `obstacles` are built from it: costumes.ts imports this file, so
 * importing ROOM_LAYOUT here would be a cycle. The unit test checks the two agree.
 */
export const VAMPIRE_FRAME: Readonly<VampireFrame> = { width: 8, depth: 10, height: 4 };

// ── Measured model sizes (metres, the files' own frames) ─────────────

/** dining_table with its cloth: long along x, top of the cloth's flat part at 0.81 m (folds reach 0.87 m). */
const TABLE_MODEL = { minX: -1.133, maxX: 1.123, minZ: -0.678, maxZ: 0.712, height: 0.873, clothY: 0.812 } as const;
/** ArmChair_01: the seat faces +z, the high back is at -z. */
const CHAIR_MODEL = { halfWidth: 0.424, front: 0.348, back: 0.417, height: 1.065 } as const;
/** lantern_chandelier_01: hangs from its origin; its lamp sits about 0.53 m below it. */
const CHANDELIER_MODEL = { halfWidth: 0.294, drop: 0.865, lampDrop: 0.53 } as const;
/** brass_goblets: the set of three. */
const GOBLETS_MODEL = { minX: -0.22, maxX: 0.233, minZ: -0.103, maxZ: 0.195, height: 0.278 } as const;

// ── Pure placement data (unit tested) ────────────────────────────────

/** A floor footprint (x/z box) in the room frame. */
interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * The x/z footprint of a model box placed at (x, z), turned by `yaw` about +y
 * and scaled by `scale` (three.js: x' = x·cos + z·sin, z' = -x·sin + z·cos).
 */
export function yawedFootprint(local: Footprint, x: number, z: number, yaw: number, scale = 1): Footprint {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const xs: number[] = [];
  const zs: number[] = [];
  for (const lx of [local.minX, local.maxX]) {
    for (const lz of [local.minZ, local.maxZ]) {
      xs.push(x + scale * (lx * c + lz * s));
      zs.push(z + scale * (-lx * s + lz * c));
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

/** The table: its model origin on the floor, turned so its length runs along z. */
export const VAMPIRE_TABLE = { x: -1.69, z: -0.45, yaw: Math.PI / 2 } as const;
/** Chairs are drawn at this scale (the armchairs are generous for a dining table). */
export const CHAIR_SCALE = 0.88;
/** Space between a chair's front edge and the table's edge. */
const CHAIR_GAP = 0.03;
/** z of the two chairs along the table's inner (+x) side: clear of the walk up to the wraith. */
const SIDE_CHAIR_ZS = [-0.55, 0.3] as const;
/** The chandelier's origin hangs this far below the ceiling, on an iron rod. */
const CHANDELIER_ROD = 0.28;
/** Goblets on the cloth, scaled to a believable 19 cm. */
const GOBLETS = { dx: 0.1, dz: -0.2, yaw: 0.45, scale: 0.7 } as const;
/** Candlesticks are drawn at this scale. */
export const CANDLESTICK_SCALE = 1.15;
/** Table candlesticks, as z offsets from the table centre (clear of the cloth's folds near the near end). */
const TABLE_CANDLE_DZ = [-0.75, 0.25] as const;
/** The low sideboard against the back wall, behind the wraith (room frame). */
const SIDEBOARD = { minX: -1.9, maxX: -0.2, depth: 0.43, height: 0.9 } as const;
/** The rug under the table (room frame); it stays out of the wraith's circle. */
const RUG = { minX: -2.9, maxX: -0.55, minZ: -1.8, maxZ: 1.5, thickness: 0.01 } as const;

export interface CandlePlacement {
  position: Vec3;
  /** Flicker phase, so neighbouring flames do not flicker together. */
  phase: number;
}

export interface VampirePlacements {
  table: { position: Vec3; yaw: number };
  /** Chair transforms for ModelInstances (stable: memoise on the layout). */
  chairs: ModelTransform[];
  /** The chandelier model's origin; the rod runs from here up to the ceiling. */
  chandelier: { position: Vec3; ceilingY: number };
  goblets: { position: Vec3; yaw: number; scale: number };
  /** Two on the table, two on the sideboard. */
  candlesticks: CandlePlacement[];
  sideboard: { centre: Vec3; size: Vec3 };
  rug: { centre: Vec3; size: Vec3 };
}

/** Where every prop of the dining hall goes, in the room frame. Pure. */
export function vampirePlacements(frame: VampireFrame): VampirePlacements {
  const t = VAMPIRE_TABLE;
  const table = yawedFootprint(TABLE_MODEL, t.x, t.z, t.yaw);
  const s = CHAIR_SCALE;
  const midX = (table.minX + table.maxX) / 2;

  const chairs: ModelTransform[] = [
    // Far end (towards the wraith), facing +z.
    { position: [midX, 0, table.minZ - CHAIR_GAP - CHAIR_MODEL.front * s], rotation: 0, scale: s },
    // Near end, facing -z.
    { position: [midX, 0, table.maxZ + CHAIR_GAP + CHAIR_MODEL.front * s], rotation: Math.PI, scale: s },
    // Inner side, facing -x.
    ...SIDE_CHAIR_ZS.map(
      (z): ModelTransform => ({ position: [table.maxX + CHAIR_GAP + CHAIR_MODEL.front * s, 0, z], rotation: -Math.PI / 2, scale: s }),
    ),
  ];

  const clothY = TABLE_MODEL.clothY;
  const back = -frame.depth / 2;
  const sideboardCentreX = (SIDEBOARD.minX + SIDEBOARD.maxX) / 2;
  const sideboardLength = SIDEBOARD.maxX - SIDEBOARD.minX;
  const sideboardZ = back + SIDEBOARD.depth / 2 + 0.01;

  const candlesticks: CandlePlacement[] = [
    ...TABLE_CANDLE_DZ.map((dz, i): CandlePlacement => ({ position: [midX, clothY, t.z + dz], phase: 0.9 + 1.7 * i })),
    ...[0.12, 0.88].map(
      (share, i): CandlePlacement => ({
        position: [SIDEBOARD.minX + sideboardLength * share, SIDEBOARD.height, sideboardZ],
        phase: 4.1 + 2.3 * i,
      }),
    ),
  ];

  return {
    table: { position: [t.x, 0, t.z], yaw: t.yaw },
    chairs,
    chandelier: { position: [midX, frame.height - CHANDELIER_ROD, t.z], ceilingY: frame.height },
    goblets: { position: [midX + GOBLETS.dx, clothY, t.z + GOBLETS.dz], yaw: GOBLETS.yaw, scale: GOBLETS.scale },
    candlesticks,
    sideboard: {
      centre: [sideboardCentreX, SIDEBOARD.height / 2, sideboardZ],
      size: [sideboardLength, SIDEBOARD.height, SIDEBOARD.depth],
    },
    rug: {
      centre: [(RUG.minX + RUG.maxX) / 2, RUG.thickness / 2, (RUG.minZ + RUG.maxZ) / 2],
      size: [RUG.maxX - RUG.minX, RUG.thickness, RUG.maxZ - RUG.minZ],
    },
  };
}

/** The same fields as PropBox in tests/unit/game/roomRules.ts: one prop as a 3D box in the room frame. */
export interface VampirePropBox {
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  allowInWallBand?: boolean;
}

function chairFootprint(c: ModelTransform): Footprint {
  const yaw = typeof c.rotation === "number" ? c.rotation : 0;
  const local = { minX: -CHAIR_MODEL.halfWidth, maxX: CHAIR_MODEL.halfWidth, minZ: -CHAIR_MODEL.back, maxZ: CHAIR_MODEL.front };
  return yawedFootprint(local, c.position[0], c.position[2], yaw, CHAIR_SCALE);
}

/** Every prop as a box, for the shared room rules. Pure. */
export function vampirePropBoxes(frame: VampireFrame): VampirePropBox[] {
  const p = vampirePlacements(frame);
  const box = (name: string, f: Footprint, minY: number, maxY: number): VampirePropBox => ({ name, ...f, minY, maxY });
  const [tx, , tz] = p.table.position;
  const [cx, cy, cz] = p.chandelier.position;
  const [gx, gy, gz] = p.goblets.position;
  const candleR = CANDLESTICK_PROFILE[1][0] * CANDLESTICK_SCALE;
  const candleTop = (FLAME_Y + 0.016) * CANDLESTICK_SCALE;
  const [sx, , sz] = p.sideboard.centre;
  const [sw, sh, sd] = p.sideboard.size;
  const [rx, , rz] = p.rug.centre;
  const [rw, rh, rd] = p.rug.size;
  return [
    box("dining table", yawedFootprint(TABLE_MODEL, tx, tz, p.table.yaw), 0, TABLE_MODEL.height),
    ...p.chairs.map((c, i) => box(`chair ${i + 1}`, chairFootprint(c), 0, CHAIR_MODEL.height * CHAIR_SCALE)),
    box(
      "chandelier and rod",
      { minX: cx - CHANDELIER_MODEL.halfWidth, maxX: cx + CHANDELIER_MODEL.halfWidth, minZ: cz - CHANDELIER_MODEL.halfWidth, maxZ: cz + CHANDELIER_MODEL.halfWidth },
      cy - CHANDELIER_MODEL.drop,
      p.chandelier.ceilingY,
    ),
    box("goblets", yawedFootprint(GOBLETS_MODEL, gx, gz, p.goblets.yaw, p.goblets.scale), gy, gy + GOBLETS_MODEL.height * p.goblets.scale),
    ...p.candlesticks.map((c, i) =>
      box(
        `candlestick ${i + 1}`,
        { minX: c.position[0] - candleR, maxX: c.position[0] + candleR, minZ: c.position[2] - candleR, maxZ: c.position[2] + candleR },
        c.position[1],
        c.position[1] + candleTop,
      ),
    ),
    // The knobs stand 2 cm proud of the doors.
    box("sideboard", { minX: sx - sw / 2, maxX: sx + sw / 2, minZ: sz - sd / 2, maxZ: sz + sd / 2 + 0.03 }, 0, sh + 0.02),
    box("rug", { minX: rx - rw / 2, maxX: rx + rw / 2, minZ: rz - rd / 2, maxZ: rz + rd / 2 }, 0, rh),
  ];
}

function union(boxes: readonly Footprint[]): Footprint {
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    minZ: Math.min(...boxes.map((b) => b.minZ)),
    maxZ: Math.max(...boxes.map((b) => b.maxZ)),
  };
}

/**
 * The props the player walks around (camera/walk.ts), as touching blocks:
 * the table with its end chairs, the two side chairs (pushed up against the
 * table block, so there is no too-narrow gap between them) and the sideboard
 * (against the back wall). Pure.
 */
export function vampireObstacles(frame: VampireFrame): WalkObstacle[] {
  const p = vampirePlacements(frame);
  const [tx, , tz] = p.table.position;
  const table = yawedFootprint(TABLE_MODEL, tx, tz, p.table.yaw);
  const [far, near, ...side] = p.chairs.map(chairFootprint);
  const sideChairs = union(side);
  const [sx, , sz] = p.sideboard.centre;
  const [sw, , sd] = p.sideboard.size;
  return [
    union([table, far, near]),
    { ...sideChairs, minX: table.maxX },
    { minX: sx - sw / 2, maxX: sx + sw / 2, minZ: -frame.depth / 2, maxZ: sz + sd / 2 },
  ];
}

// ── Lights (pure, unit tested) ───────────────────────────────────────

export interface VampireLightSpot {
  name: "chandelier" | "table candles" | "sideboard candles";
  position: Vec3;
  /** Physical intensity (candela, decay 2) at steady. */
  intensity: number;
  distance: number;
  /** Flicker phase (the matching flames and the lantern's lamp use the same one). */
  phase: number;
  /** How far the warm candle colour is pulled towards the muted Vampire crimson, 0 … 1. */
  crimson: number;
}

/** Flicker phase shared by the chandelier's light and its lamp's glow. */
const CHANDELIER_PHASE = 0.3;

/**
 * The room's point lights: three on High, two on Low (no sideboard light;
 * the chandelier a little brighter to make up for it). None casts shadows.
 */
export function vampireLightSpots(quality: Quality, frame: VampireFrame = VAMPIRE_FRAME): VampireLightSpot[] {
  const p = vampirePlacements(frame);
  const [cx, cy, cz] = p.chandelier.position;
  const [t0, t1] = p.candlesticks;
  const tableLight: VampireLightSpot = {
    name: "table candles",
    position: [t0.position[0] + 0.05, 1.42, (t0.position[2] + t1.position[2]) / 2],
    intensity: 1.3,
    distance: 4.2,
    phase: 1.7,
    crimson: 0.3,
  };
  const chandelier: VampireLightSpot = {
    name: "chandelier",
    position: [cx, cy - CHANDELIER_MODEL.lampDrop, cz],
    intensity: quality === "High" ? 3.2 : 3.8,
    distance: 7.5,
    phase: CHANDELIER_PHASE,
    crimson: 0.25,
  };
  if (quality === "Low") return [chandelier, tableLight];
  const [sx, , sz] = p.sideboard.centre;
  return [
    chandelier,
    tableLight,
    {
      name: "sideboard candles",
      position: [sx, SIDEBOARD.height + 0.6, sz + 0.25],
      intensity: 1.1,
      distance: 4,
      phase: 4.1,
      crimson: 0.6,
    },
  ];
}

/** A faint crimson fill so the hall's shape reads beyond the candles' reach (plus the shell's 0.05 ambient). */
export const VAMPIRE_FILL_INTENSITY = 0.035;

/** Warm candle colour before the crimson tint. */
const CANDLE_WARM: HexColour = "#ffb070";

/** A light's colour: warm candlelight pulled towards the muted monster colour by `crimson`. */
export function vampireLightColour(monsterColour: string, crimson: number): Color {
  return new Color(CANDLE_WARM).lerp(mutedColour(monsterColour, 0.85), crimson);
}

/** Dimmest a candle light gets while flickering (a share of its steady intensity). */
export const CANDLE_FLICKER_MIN = 0.82;

/**
 * Brightness multiplier for a candle light at `timeSec`: smooth slow waves
 * that only dim, within CANDLE_FLICKER_MIN … 1 (never brighter than steady,
 * so never a flash). Exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function candleFlicker(timeSec: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const wave =
    0.5 * Math.sin(timeSec * 6.1 + phase) + 0.3 * Math.sin(timeSec * 11.3 + phase * 2.1) + 0.2 * Math.sin(timeSec * 19.7 + phase * 3.7);
  // wave is in -1 … 1: map it to CANDLE_FLICKER_MIN … 1.
  return 1 - ((1 - CANDLE_FLICKER_MIN) * (1 - wave)) / 2;
}

/** Longest step a frame may add to a flicker or mist clock, so a frozen tab never jumps. */
const MAX_DELTA_SEC = 0.1;

/** Advances a decorative clock by one frame; it stands still while `frozen`. */
export function advanceClock(time: number, deltaSec: number, frozen: boolean): number {
  return frozen ? time : time + Math.min(MAX_DELTA_SEC, Math.max(0, deltaSec));
}

// ── The ghost's feature (pure numbers, unit tested) ──────────────────

/** One fang: a slender cone, tip down, bent back towards the throat. */
export const FANG = {
  length: 0.06,
  baseRadius: 0.0055,
  /** How far the tip curves back (towards -z), in metres. */
  curve: 0.012,
  /** Half the distance between the fangs. */
  halfSpacing: 0.019,
  /** Height of the fang roots, just above the mouth, under the eye glints. */
  rootY: GHOST_SHAPE.mouth[1] + 0.01,
  /**
   * z of the fang roots: just in front of the face void's surface at this
   * height (the void reaches about z 0.11 there), so they show against it.
   */
  rootZ: 0.117,
  /** Inward lean of each tip, in radians. */
  lean: 0.1,
  radialSegments: 8,
  heightSegments: 5,
} as const;

/** Triangles in one fang cone (side minus the apex row's missing triangles, plus the base cap). */
export const FANG_TRIANGLES = FANG.radialSegments * FANG.heightSegments * 2 - FANG.radialSegments + FANG.radialSegments;
/** The mouth glint: one small sphere (8 × 6 segments). */
const GLINT_SEGMENTS = [8, 6] as const;
export const GLINT_TRIANGLES = GLINT_SEGMENTS[0] * GLINT_SEGMENTS[1] * 2 - 2 * GLINT_SEGMENTS[0];
/** Every triangle the GhostFeature adds (the mist is points, not triangles). */
export const FEATURE_TRIANGLES = 2 * FANG_TRIANGLES + GLINT_TRIANGLES;

export interface FangPlacement {
  /** The root of the fang in the ghost's frame (the tip hangs `FANG.length` below it). */
  position: Vec3;
  /** Rotation about z: tips lean towards the centre. */
  lean: number;
}

/** The two fangs, left then right, in the ghost's frame (GHOST_SHAPE). */
export function vampireFangPlacements(): FangPlacement[] {
  return [-1, 1].map((side) => ({ position: [side * FANG.halfSpacing, FANG.rootY, FANG.rootZ], lean: -side * FANG.lean }));
}

/**
 * A fang's geometry: the root at the origin, the tip FANG.length below it,
 * the lower part bent back by FANG.curve (quadratic along the length). The
 * caller disposes it.
 */
export function fangGeometry(): ConeGeometry {
  const g = new ConeGeometry(FANG.baseRadius, FANG.length, FANG.radialSegments, FANG.heightSegments);
  // A cone points up (+y) with its base at -length/2: flip it so the tip hangs down, and put the root at y = 0.
  g.rotateX(Math.PI);
  g.translate(0, -FANG.length / 2, 0);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const along = -pos.getY(i) / FANG.length; // 0 at the root, 1 at the tip
    pos.setZ(i, pos.getZ(i) - FANG.curve * along * along);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/**
 * Killer pulse share at `timeSec`: 0.75 … 1 at KILLER_PULSE_HZ while
 * `pulsing`, otherwise exactly 1 (steady). Dims only.
 */
export function pulseShare(pulsing: boolean, timeSec: number): number {
  if (!pulsing) return 1;
  return 0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec);
}

/** Brightness of the crimson mouth glint: grows with the severity glow, pulses only for a Killer. */
export function fangGlint(glow: number, pulsing: boolean, timeSec: number): number {
  return 1.2 * glow * pulseShare(pulsing, timeSec);
}

/** The fangs' own faint crimson emissive (a sheen in the dark of the hood). */
export function fangEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  return 0.04 + 0.12 * glow * pulseShare(pulsing, timeSec);
}

/** Crimson mist puffs round the robe, by quality. */
export function crimsonMistCount(quality: Quality): number {
  return quality === "High" ? 44 : 18;
}

// ── Triangle budget (pure, unit tested) ──────────────────────────────

/** How many copies of each glTF model the room draws. */
export const VAMPIRE_MODEL_COPIES: readonly (readonly [ManorModelId, number])[] = [
  ["dining_table", 1],
  ["ArmChair_01", 4],
  ["lantern_chandelier_01", 1],
  ["brass_goblets", 1],
];

/**
 * Procedural prop triangles: sideboard carcass, top, plinth and two doors
 * (5 boxes × 12), two brass knobs (2 × 80), the rug (12), the open iron rod
 * (12) and the ceiling rose (48).
 */
const PROCEDURAL_PROP_TRIANGLES = 5 * 12 + 2 * 80 + 12 + 12 + 48;

/** Props plus the ghost feature, for ROOM_PROP_TRIANGLE_BUDGET (rooms/roomGeometry.ts). */
export function vampireTriangleEstimate(frame: VampireFrame = VAMPIRE_FRAME): number {
  const models = VAMPIRE_MODEL_COPIES.reduce((sum, [id, n]) => sum + MODEL_TRIANGLES[id] * n, 0);
  const candles = vampirePlacements(frame).candlesticks.length * CANDLESTICK_TRIANGLES;
  return models + candles + PROCEDURAL_PROP_TRIANGLES + FEATURE_TRIANGLES;
}

// ── Props ────────────────────────────────────────────────────────────

const IRON: HexColour = "#26221f";
const BRASS: HexColour = "#6b5532";
/** The lantern lamp's warm glow: dim, a little over the bloom threshold only at its hottest. */
const LAMP_COLOUR: HexColour = "#ffa860";
const LAMP_EMISSIVE = 2;
const LIT_LAMP = "vampire-lantern-lamp";

/** A chandelier clone's own copy of its lamp material, made emissive; nothing in it blocks the crosshair. */
function lightLantern(root: Object3D): void {
  ignoreRaycasts(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const lit = mats.map((m) => {
      if (!(m instanceof MeshStandardMaterial) || !m.name.endsWith("_lamp")) return m;
      const lamp = m.clone();
      lamp.emissive.set(LAMP_COLOUR);
      lamp.emissiveIntensity = LAMP_EMISSIVE;
      lamp.name = LIT_LAMP;
      return lamp;
    });
    o.material = Array.isArray(o.material) ? lit : lit[0];
  });
}

function DiningTable({ position, yaw, shadows }: { position: Vec3; yaw: number; shadows: boolean }) {
  const model = useManorModel("dining_table", { castShadow: shadows, prepare: ignoreRaycasts });
  return <primitive object={model} name="vampire-table" position={[...position]} rotation={[0, yaw, 0]} />;
}

function Goblets({ position, yaw, scale }: VampirePlacements["goblets"]) {
  const model = useManorModel("brass_goblets", { castShadow: false, prepare: ignoreRaycasts });
  return <primitive object={model} name="vampire-goblets" position={[...position]} rotation={[0, yaw, 0]} scale={scale} />;
}

/** The lantern chandelier on its rod; its lamp glow flickers (dims only) with the chandelier light. */
function Chandelier({ position, ceilingY, steady }: VampirePlacements["chandelier"] & { steady: boolean }) {
  const model = useManorModel("lantern_chandelier_01", { castShadow: false, prepare: lightLantern });
  const lampRef = useRef<MeshStandardMaterial | null>(null);
  const timeRef = useRef(0);
  useEffect(() => {
    let found: MeshStandardMaterial | null = null;
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof MeshStandardMaterial && m.name === LIT_LAMP) found = m;
      }
    });
    lampRef.current = found;
  }, [model]);
  useFrame((_, delta) => {
    timeRef.current = advanceClock(timeRef.current, delta, steady);
    const lamp = lampRef.current;
    if (lamp) lamp.emissiveIntensity = LAMP_EMISSIVE * candleFlicker(timeRef.current, CHANDELIER_PHASE, steady);
  });
  const [x, y, z] = position;
  const rod = ceilingY - y;
  return (
    <group name="vampire-chandelier">
      <primitive object={model} position={[x, y, z]} />
      <mesh position={[x, y + rod / 2, z]} raycast={() => undefined}>
        <cylinderGeometry args={[0.008, 0.008, rod, 6, 1, true]} />
        <meshStandardMaterial color={IRON} metalness={0.8} roughness={0.55} />
      </mesh>
      <mesh position={[x, ceilingY - 0.02, z]} raycast={() => undefined}>
        <cylinderGeometry args={[0.05, 0.07, 0.04, 12]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.6} />
      </mesh>
    </group>
  );
}

/** A low dark-oak sideboard: carcass, overhanging top, plinth, two doors and brass knobs. */
function Sideboard({ centre, size, shadows }: VampirePlacements["sideboard"] & { shadows: boolean }) {
  const [w, h, d] = size;
  const oak = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", w, h, 0.5), { color: "#5e4a3a", roughness: 0.85 });
  const top = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", w, d, 0.5), { color: "#4a382b", roughness: 0.6 });
  const [x, , z] = centre;
  const plinth = 0.08;
  const doorW = w / 2 - 0.08;
  const doorH = h - plinth - 0.16;
  const front = z + d / 2;
  return (
    <group name="vampire-sideboard" position={[x, 0, 0]}>
      <mesh position={[0, plinth + (h - plinth - 0.04) / 2, z]} material={oak} castShadow={shadows} receiveShadow raycast={() => undefined}>
        <boxGeometry args={[w - 0.04, h - plinth - 0.04, d - 0.02]} />
      </mesh>
      <mesh position={[0, h - 0.02, z + 0.01]} material={top} castShadow={shadows} receiveShadow raycast={() => undefined}>
        <boxGeometry args={[w, 0.04, d]} />
      </mesh>
      <mesh position={[0, plinth / 2, z - 0.01]} material={oak} receiveShadow raycast={() => undefined}>
        <boxGeometry args={[w - 0.1, plinth, d - 0.06]} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (w / 4), plinth + 0.06 + doorH / 2, front - 0.005]} material={oak} receiveShadow raycast={() => undefined}>
            <boxGeometry args={[doorW, doorH, 0.02]} />
          </mesh>
          <mesh position={[side * 0.07, plinth + 0.06 + doorH * 0.62, front + 0.012]} raycast={() => undefined}>
            <sphereGeometry args={[0.016, 8, 6]} />
            <meshStandardMaterial color={BRASS} metalness={0.85} roughness={0.4} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Rug({ centre, size }: VampirePlacements["rug"]) {
  const [w, h, d] = size;
  const carpet = usePbrMaterial("dirty_carpet", tileRepeat("dirty_carpet", w, d, 1.4), { color: "#5a2b28", roughness: 1 });
  return (
    <mesh name="vampire-rug" position={[...centre]} material={carpet} receiveShadow raycast={() => undefined}>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

function VampireProps({ layout, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const p = useMemo(() => vampirePlacements(layout), [layout]);
  const shadows = quality === "High";
  const steady = reducedScares || reducedMotion;
  return (
    <group name="vampire-props">
      <Rug {...p.rug} />
      <DiningTable position={p.table.position} yaw={p.table.yaw} shadows={shadows} />
      {/* No shadows from the chairs: four of them would add 22,500 triangles to the flashlight's shadow pass. */}
      <ModelInstances id="ArmChair_01" transforms={p.chairs} castShadow={false} name="vampire-chairs" />
      <Goblets {...p.goblets} />
      {p.candlesticks.map((c) => (
        <Candlestick key={c.position.join(",")} position={c.position} scale={CANDLESTICK_SCALE} phase={c.phase} steady={steady} />
      ))}
      <Chandelier {...p.chandelier} steady={steady} />
      <Sideboard {...p.sideboard} shadows={shadows} />
    </group>
  );
}

// ── Lighting ─────────────────────────────────────────────────────────

/** One dim candle light. It flickers by dimming, and reads `steady` every frame. */
function CandleLight({ spot, monsterColour, steady }: { spot: VampireLightSpot; monsterColour: string; steady: boolean }) {
  const ref = useRef<PointLight>(null);
  const timeRef = useRef(0);
  const colour = useMemo(() => vampireLightColour(monsterColour, spot.crimson), [monsterColour, spot.crimson]);
  useFrame((_, delta) => {
    timeRef.current = advanceClock(timeRef.current, delta, steady);
    const light = ref.current;
    if (light) light.intensity = spot.intensity * candleFlicker(timeRef.current, spot.phase, steady);
  });
  return (
    <pointLight
      ref={ref}
      name={`vampire-light-${spot.name}`}
      color={colour}
      intensity={spot.intensity}
      distance={spot.distance}
      decay={2}
      castShadow={false}
      position={[...spot.position]}
    />
  );
}

function VampireLighting({ colour, quality, layout, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = useMemo(() => vampireLightSpots(quality, layout), [quality, layout]);
  const fill = useMemo(() => mutedColour(colour, 0.85), [colour]);
  const steady = reducedScares || reducedMotion;
  return (
    <group name="vampire-lighting">
      <ambientLight color={fill} intensity={VAMPIRE_FILL_INTENSITY} />
      {spots.map((spot) => (
        <CandleLight key={`${quality}-${spot.name}`} spot={spot} monsterColour={colour} steady={steady} />
      ))}
    </group>
  );
}

// ── Ghost feature ────────────────────────────────────────────────────

const FANG_IVORY: HexColour = "#d8d0bd";

/** Two slender curved fangs and the crimson mouth glint, just in front of the face void. */
function Fangs({ colour, glow, pulsing, reducedMotion }: RoomCostumeContext) {
  const geometry = useMemo(() => fangGeometry(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const crimson = useMemo(() => mutedColour(colour, 0.85), [colour]);
  const leftRef = useRef<MeshStandardMaterial>(null);
  const rightRef = useRef<MeshStandardMaterial>(null);
  const glintRef = useRef<MeshBasicMaterial>(null);
  const timeRef = useRef(0);
  useFrame((_, delta) => {
    timeRef.current = advanceClock(timeRef.current, delta, reducedMotion);
    const t = timeRef.current;
    const sheen = fangEmissive(glow, pulsing, t);
    if (leftRef.current) leftRef.current.emissiveIntensity = sheen;
    if (rightRef.current) rightRef.current.emissiveIntensity = sheen;
    const k = fangGlint(glow, pulsing, t);
    glintRef.current?.color.setRGB(crimson.r * k, crimson.g * k, crimson.b * k);
  });
  const fangs = vampireFangPlacements();
  const refs = [leftRef, rightRef] as const;
  return (
    <group name="vampire-fangs">
      {fangs.map((f, i) => (
        <mesh key={i} geometry={geometry} position={[...f.position]} rotation={[0, 0, f.lean]} raycast={() => undefined}>
          <meshStandardMaterial
            ref={refs[i]}
            color={FANG_IVORY}
            roughness={0.32}
            metalness={0.25}
            emissive={crimson}
            emissiveIntensity={fangEmissive(glow, false, 0)}
            transparent
            opacity={0.95}
          />
        </mesh>
      ))}
      {/* The glint: a thin crimson sliver deep in the mouth, between the fang roots. */}
      <mesh position={[0, FANG.rootY - 0.006, FANG.rootZ - 0.002]} scale={[0.014, 0.0035, 0.003]} raycast={() => undefined}>
        <sphereGeometry args={[1, GLINT_SEGMENTS[0], GLINT_SEGMENTS[1]]} />
        <meshBasicMaterial ref={glintRef} color="#000000" transparent opacity={0.9} depthWrite={false} />
      </mesh>
    </group>
  );
}

const MIST_VERTEX = /* glsl */ `
  attribute vec4 seed; // x: angle, y: radius share, z: phase, w: size share
  uniform float uTime;
  uniform float uRadius;
  uniform float uHeight;
  uniform float uPixelRatio;
  varying float vLife;
  void main() {
    float life = fract(seed.z + uTime * (0.03 + 0.02 * seed.y));
    vLife = life;
    float y = 0.08 + life * uHeight;
    // Hugs the robe and narrows a little as it rises.
    float r = uRadius * (0.75 + 0.5 * seed.y) * (1.0 - 0.35 * life);
    float a = seed.x + uTime * 0.1 + life * 1.3;
    vec3 p = vec3(cos(a) * r, y, sin(a) * r * 0.85 - 0.12);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * (70.0 + 60.0 * seed.w) / max(-mv.z, 0.3), 1.0, 180.0);
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    float alpha = soft * soft * 0.16 * sin(vLife * 3.14159) * uOpacity;
    gl_FragColor = vec4(uColour, alpha);
  }
`;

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
 * Large, soft, dark crimson puffs rising slowly round the robe. Motion is in
 * the shader from one clock, which stops under reduced motion. The Ghost
 * fades the feature by setting this material's opacity, which is copied into
 * the shader every frame.
 */
function CrimsonMist({ colour, quality, reducedMotion }: RoomCostumeContext) {
  const count = crimsonMistCount(quality);
  const pointsRef = useRef<Points>(null);
  const timeRef = useRef(0);
  const geometry = useMemo(() => {
    const rand = seeded(0x7a3f + count);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) seeds.set([rand() * Math.PI * 2, rand(), rand(), rand()], i * 4);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("seed", new BufferAttribute(seeds, 4));
    return g;
  }, [count]);
  const material = useMemo(() => {
    const dark = mutedColour(colour, 0.9).multiplyScalar(0.45);
    return new ShaderMaterial({
      vertexShader: MIST_VERTEX,
      fragmentShader: MIST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: 0.62 },
        uHeight: { value: 2.1 },
        uPixelRatio: { value: 1 },
        uColour: { value: dark },
        uOpacity: { value: 1 },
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
  useFrame((state, delta) => {
    timeRef.current = advanceClock(timeRef.current, delta, reducedMotion);
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    mat.uniforms.uTime.value = timeRef.current;
    mat.uniforms.uOpacity.value = mat.opacity;
    mat.uniforms.uPixelRatio.value = state.gl.getPixelRatio() * (state.size.height / 800);
  });
  // frustumCulled off: the puffs are placed in the shader, so the empty position buffer says nothing about their bounds.
  return <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} raycast={() => undefined} renderOrder={3} />;
}

function VampireGhostFeature(ctx: RoomCostumeContext) {
  return (
    <group name="vampire-feature">
      <Fangs {...ctx} />
      <CrimsonMist {...ctx} />
    </group>
  );
}

// ── The costume ──────────────────────────────────────────────────────

/** Old planks, a darker, redder wallpaper over dark oak, a stained plaster ceiling with beams. */
export const VAMPIRE_SURFACES: RoomSurfaces = {
  floor: { texture: "old_wood_floor", tint: "#8a7868", tileMetres: 1.8, roughness: 0.9 },
  wall: { texture: "decrepit_wallpaper", tint: "#9a8478", tileMetres: 2 },
  wainscot: { texture: "dark_wooden_planks", tint: "#5f4a3c", tileMetres: 1.2, roughness: 0.9 },
  ceiling: { texture: "damaged_plaster", tint: "#57504a" },
  beams: { texture: "dark_wooden_planks", tint: "#3b2e26", roughness: 0.9 },
  trim: { texture: "dark_wooden_planks", tint: "#47372c", roughness: 0.85 },
};

export const vampireCostume: RoomCostume = {
  monsterType: "Vampire",
  surfaces: VAMPIRE_SURFACES,
  obstacles: vampireObstacles(VAMPIRE_FRAME),
  Props: VampireProps,
  Lighting: VampireLighting,
  GhostFeature: VampireGhostFeature,
  ambientDrone: "vampire",
};
