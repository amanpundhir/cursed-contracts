// Zombie costume: a low cellar with barrels, crates, a shelf of murky jars and
// low ceiling beams, lit by a hanging bulb in the sickly green Zombie
// Monster_Colour. A side door in the back wall keeps creaking open, pausing
// and easing shut again. The ghost's feature is a pair of long dragging arms
// (Requirements 12.3, 12.5, 13.2).
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance at
// z = +depth/2, the player looks towards -z. The shell owns the ghost spot
// (0, 0, -3), the parchment (1.6, 1.5, -2.0), the encounter's choice plaques
// (about x ±0.9, y 0.6–1.0, z -1.7) and the wall-clause planes on both side
// walls (z 3.2 … -4.2, y 1.05–2.55). Props here keep clear of all of them:
//
// - Barrels and crates stand against the side walls with their tops at
//   y ≤ 0.85, under the wall-text band.
// - The creaking door, the jar shelf and the hanging bulb are on the back
//   wall, LEFT of the ghost: from the encounter viewpoint the parchment covers
//   the back wall's right half, so anything there would be hidden. The door's
//   swing (at most 0.8 rad) stays more than 1 m from the ghost's clear circle.
// - The ceiling beams sit at y 3.32–3.52, above the ghost and the camera's
//   glide corridor (|x| ≤ 0.6, y 1.5–2.0, z 0.2–4.7).
// - Floor props outside the side-wall strips stay out of the plaques' zone
//   (|x| < 2.4, z -2.4 … -1.2) and the camera's view of the ghost.
//
// Performance: repeated parts are InstancedMeshes (about 35 draw calls and
// about 2.5k triangles for the props, about 250 for the ghost's arms). No
// shadows; at most three point lights on "High" and one on "Low".
//
// Disposal: geometry and materials are declared in JSX, so React Three Fiber
// disposes them when the room unmounts. Nothing is created by hand except the
// lathe profile points (plain data, nothing to dispose).

import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  DoubleSide,
  Euler,
  Matrix4,
  Quaternion,
  Vector2,
  Vector3,
  type Group,
  type InstancedMesh,
  type Material,
  type Mesh,
  type PointLight,
} from "three";
import { blend, type HexColour } from "@/lib/theme";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, Vec3 } from "@/game/rooms/costume";

// ── Pure placement data (unit tested) ────────────────────────────────

/** Where one instance of a repeated part goes, in the room frame. */
export interface Placement {
  readonly position: Vec3;
  /** Euler rotation in radians (XYZ). Default: none. */
  readonly rotation?: Vec3;
}

/** A barrel: base at the placement's y, bulging in the middle. */
export const BARREL = { height: 0.84, endRadius: 0.25, bulgeRadius: 0.3 } as const;
/** Crates: a big one on the floor and a small one stacked on some of them (top at 0.85). */
export const CRATE = { size: 0.55, smallSize: 0.3 } as const;

/** The jar shelf against the back wall, left of the ghost. */
export const ZOMBIE_SHELF = {
  x: -1.45,
  z: -4.32,
  width: 0.8,
  depth: 0.3,
  height: 2.0,
  boards: [0.3, 0.8, 1.3, 1.8],
} as const;
const JAR_RADIUS = 0.065;
const JAR_HEIGHT = 0.18;
const BOARD_THICKNESS = 0.03;

/**
 * The creaking side door in the back wall. The hinge is the leaf's left edge
 * (x = hingeX); the leaf runs towards +x and swings into the room (+z).
 */
export const CELLAR_DOOR = { hingeX: -3.15, z: -4.93, width: 1.0, height: 2.1, thickness: 0.06 } as const;
const DOOR_FRAME = { thickness: 0.12, depth: 0.16 } as const;

/** Ceiling beams across the room (x), above the ghost and the glide corridor. */
export const ZOMBIE_BEAMS = { y: 3.42, height: 0.2, depth: 0.24, zs: [3.0, 0.9, -1.2, -4.2] } as const;

/** The hanging bulb, on a cord from the back beam. */
export const ZOMBIE_BULB = { position: [-2.05, 2.8, -4.2] as Vec3, radius: 0.07 } as const;

/** A dark puddle seeping out from under the door. */
export const ZOMBIE_PUDDLE = { x: -2.45, z: -4.15, radiusX: 0.75, radiusZ: 0.42 } as const;

/** Every repeated prop part, by name. Each name is drawn as one InstancedMesh (or a few plain meshes). */
export interface ZombiePlacements {
  barrels: Placement[];
  barrelHoops: Placement[];
  crates: Placement[];
  smallCrates: Placement[];
  shelfPosts: Placement[];
  shelfBoards: Placement[];
  jars: Placement[];
  jarLids: Placement[];
  beams: Placement[];
  doorFrame: Placement[];
  cobwebs: Placement[];
  bulb: Placement[];
  puddle: Placement[];
}

/**
 * Size of each part around its placement, for the clearance tests:
 * horizontal radius (half the longest side) and how far it reaches below and
 * above the placement's y.
 */
export const ZOMBIE_PART_BOUNDS: Readonly<
  Record<keyof ZombiePlacements, { radius: number; below: number; above: number }>
> = {
  barrels: { radius: BARREL.bulgeRadius, below: 0, above: BARREL.height },
  barrelHoops: { radius: BARREL.bulgeRadius, below: 0.02, above: 0.02 },
  crates: { radius: CRATE.size * 0.71, below: CRATE.size / 2, above: CRATE.size / 2 },
  smallCrates: { radius: CRATE.smallSize * 0.71, below: CRATE.smallSize / 2, above: CRATE.smallSize / 2 },
  shelfPosts: { radius: 0.03, below: ZOMBIE_SHELF.height / 2, above: ZOMBIE_SHELF.height / 2 },
  shelfBoards: { radius: ZOMBIE_SHELF.width / 2, below: BOARD_THICKNESS / 2, above: BOARD_THICKNESS / 2 },
  jars: { radius: JAR_RADIUS, below: JAR_HEIGHT / 2, above: JAR_HEIGHT / 2 + 0.03 },
  jarLids: { radius: JAR_RADIUS, below: 0.015, above: 0.015 },
  // Beams run wall to wall: their horizontal reach is half the room width.
  beams: { radius: 4, below: ZOMBIE_BEAMS.height / 2, above: ZOMBIE_BEAMS.height / 2 },
  doorFrame: { radius: DOOR_FRAME.depth / 2, below: (CELLAR_DOOR.height + 0.12) / 2, above: (CELLAR_DOOR.height + 0.12) / 2 },
  cobwebs: { radius: 0.45, below: 0.5, above: 0.25 },
  bulb: { radius: 0.12, below: 0.08, above: 0.6 },
  puddle: { radius: ZOMBIE_PUDDLE.radiusX, below: 0, above: 0.01 },
};

const at = (x: number, y: number, z: number, rotation?: Vec3): Placement =>
  rotation === undefined ? { position: [x, y, z] } : { position: [x, y, z], rotation };

/** Cobweb triangle size (circumradius): its upper corners touch both walls of a back corner. */
const COBWEB_RADIUS = 0.5;

/** All prop placements for the cellar. Pure; depends only on the layout. */
export function zombiePlacements(layout: RoomLayout): ZombiePlacements {
  const halfW = layout.width / 2;
  const halfD = layout.depth / 2;
  const wallX = halfW - 0.45;

  // Barrels along both side walls, under the wall-text band.
  const barrelSpots: [number, number][] = [
    [-wallX, 2.45],
    [-wallX, 1.8],
    [-wallX, 0.1],
    [-wallX, -0.75],
    [-wallX, -3.65],
    [-wallX, -4.45],
    [wallX, -3.6],
    [wallX, -4.4],
  ];
  const barrels = barrelSpots.map(([x, z]) => at(x, 0, z));
  const barrelHoops = barrelSpots.flatMap(([x, z]) => [at(x, 0.18, z), at(x, BARREL.height - 0.18, z)]);

  // Crates against the right wall, a small one stacked on two of them.
  const crateX = halfW - 0.55;
  const crates = [
    at(crateX, CRATE.size / 2, 2.5, [0, 0.18, 0]),
    at(crateX + 0.03, CRATE.size / 2, 1.85, [0, -0.1, 0]),
    at(crateX, CRATE.size / 2, -0.3, [0, 0.32, 0]),
  ];
  const smallCrates = [
    at(crateX, CRATE.size + CRATE.smallSize / 2, 2.5, [0, -0.25, 0]),
    at(crateX + 0.05, CRATE.size + CRATE.smallSize / 2, -0.3, [0, 0.5, 0]),
  ];

  // The jar shelf: four posts, four boards, a few jars on each board.
  const s = ZOMBIE_SHELF;
  const shelfPosts = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => at(s.x + sx * (s.width / 2 - 0.02), s.height / 2, s.z + sz * (s.depth / 2 - 0.02))),
  );
  const shelfBoards = s.boards.map((y) => at(s.x, y, s.z));
  // Jar x offsets per board (fixed, no randomness): some boards are not full.
  const jarRows: readonly (readonly number[])[] = [[-0.25, 0.02, 0.24], [-0.2, 0.12], [-0.27, -0.05, 0.2], [-0.1, 0.22]];
  const jars: Placement[] = [];
  const jarLids: Placement[] = [];
  s.boards.forEach((y, i) => {
    for (const dx of jarRows[i]) {
      const jy = y + BOARD_THICKNESS / 2 + JAR_HEIGHT / 2;
      jars.push(at(s.x + dx, jy, s.z + 0.02));
      jarLids.push(at(s.x + dx, jy + JAR_HEIGHT / 2 + 0.012, s.z + 0.02));
    }
  });

  const beams = ZOMBIE_BEAMS.zs.map((z) => at(0, ZOMBIE_BEAMS.y, z));

  // Door frame: two jambs and a header around the opening.
  const d = CELLAR_DOOR;
  const ft = DOOR_FRAME.thickness;
  const doorFrame = [
    at(d.hingeX - ft / 2, (d.height + ft) / 2, d.z),
    at(d.hingeX + d.width + ft / 2, (d.height + ft) / 2, d.z),
  ];

  // Cobwebs across both back corners, just under the ceiling. Each triangle
  // stands across the corner's diagonal, `offset` in from the corner, so its
  // two upper corners touch the side wall and the back wall.
  const offset = (COBWEB_RADIUS * Math.sqrt(3)) / 2 / Math.SQRT2;
  const webY = layout.height - 0.02 - COBWEB_RADIUS / 2;
  const cobwebs = [-1, 1].map((sx) =>
    at(sx * (halfW - offset), webY, -halfD + offset, [0, sx * -Math.PI / 4, 0]),
  );

  return {
    barrels,
    barrelHoops,
    crates,
    smallCrates,
    shelfPosts,
    shelfBoards,
    jars,
    jarLids,
    beams,
    doorFrame,
    cobwebs,
    bulb: [{ position: ZOMBIE_BULB.position }],
    puddle: [at(ZOMBIE_PUDDLE.x, 0.006, ZOMBIE_PUDDLE.z)],
  };
}

// ── The creaking door (pure, unit tested) ───────────────────────────

/** The door's resting angle: never quite shut. */
export const DOOR_REST_ANGLE = 0.05;
/** How far it creaks open, in radians. */
export const DOOR_OPEN_ANGLE = 0.8;
/** How far it creaks open under reduced scares (a smaller, calmer swing). */
export const DOOR_GENTLE_OPEN_ANGLE = 0.55;
/** The fixed angle under reduced motion: left ajar, never moving. */
export const DOOR_AJAR_ANGLE = 0.35;
/** One creak cycle: rest, creak open, hold, ease shut, rest. */
export const DOOR_CYCLE_SEC = 9;
const DOOR_OPEN_START = 1.5;
const DOOR_OPEN_END = 4.5;
const DOOR_CLOSE_START = 6;
const DOOR_CLOSE_END = 8.5;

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
 * rests nearly shut, creaks open over 3 s in small stutters (the speed dips
 * but never reverses), holds, eases shut over 2.5 s, and repeats. It never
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

// ── Lights (pure, unit tested) ──────────────────────────────────────

/** One point light: where it sits, how bright it is and its flicker phase. */
export interface CellarLightSpot {
  readonly kind: "bulb" | "fill" | "doorway";
  readonly position: Vec3;
  readonly intensity: number;
  readonly distance: number;
  readonly phase: number;
}

/**
 * The room's point lights. "High": the hanging bulb, a dim fill near the
 * entrance and a faint glow at the creaking door (3 lights). "Low": the bulb
 * only, a little brighter. Intensities are physical (candela, decay 2).
 */
export function zombieLightSpots(quality: Quality): readonly CellarLightSpot[] {
  const [bx, by, bz] = ZOMBIE_BULB.position;
  const bulb: Vec3 = [bx, by - 0.05, bz + 0.05];
  if (quality === "Low") {
    return [{ kind: "bulb", position: bulb, intensity: 14, distance: 13, phase: 0 }];
  }
  return [
    { kind: "bulb", position: bulb, intensity: 11, distance: 12, phase: 0 },
    { kind: "fill", position: [0.4, 3.1, 1.2], intensity: 3.5, distance: 8, phase: 1.9 },
    {
      kind: "doorway",
      position: [CELLAR_DOOR.hingeX + CELLAR_DOOR.width / 2, 0.7, CELLAR_DOOR.z + 0.25],
      intensity: 2.2,
      distance: 3.5,
      phase: 0,
    },
  ];
}

/** Dim green fill so the cellar reads even outside the bulb's reach. */
export const ZOMBIE_FILL_INTENSITY = 0.55;

/** Largest change in the bulb's brightness, as a fraction (±12 %). */
export const BULB_FLICKER_DEPTH = 0.12;

/**
 * Brightness multiplier for a light at `timeSec`: a smooth, slow buzz (sum of
 * three sines, no on/off steps, so no flashes), within 1 ± BULB_FLICKER_DEPTH.
 * Returns exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function bulbFlicker(timeSec: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const wave =
    0.55 * Math.sin(timeSec * 2.3 + phase) +
    0.3 * Math.sin(timeSec * 7.9 + phase * 1.7) +
    0.15 * Math.sin(timeSec * 17.3 + phase * 2.9);
  return 1 + BULB_FLICKER_DEPTH * wave;
}

/** The doorway glow brightens as the door opens: 40 % when shut, 100 % fully open. */
export function doorwayGlow(angle: number): number {
  return 0.4 + 0.6 * clamp01(angle / DOOR_OPEN_ANGLE);
}

// ── The ghost's dragging arms (pure, unit tested) ────────────────────

/** Upper arm and forearm length, in metres. */
export const ARM_UPPER_LENGTH = 0.72;
export const ARM_FORE_LENGTH = 0.88;
/** Where the arms hang from, in the ghost frame: just inside the shoulders. */
export const ARM_SHOULDER: Vec3 = [GHOST_SHAPE.shoulderHalfWidth - 0.02, GHOST_SHAPE.shoulderY - 0.03, -0.02];

/** Joint angles (radians) of one arm: shoulder, elbow and wrist. */
export interface ArmPose {
  /** Shoulder: + x swings the arm back (-z); z tilts it outwards. */
  readonly shoulderX: number;
  readonly shoulderZ: number;
  readonly elbowX: number;
  readonly elbowZ: number;
  /** Wrist: the hand bends back and outwards until it lies along the floor. */
  readonly wristX: number;
  readonly wristZ: number;
}

const ARM_SWAY_HZ = 0.3;

/**
 * The pose of the arm on `side` (-1 left, +1 right) at `timeSec`. The arms
 * are too long: they slump down and outwards from the shoulders, past the
 * hem, and the hands bend back and out so they lie along the floor beside the
 * ghost. They swing slowly, with each lower joint lagging the one above, like
 * limbs being dragged along. The two arms swing half a cycle apart. Under
 * reduced motion the pose is fixed.
 */
export function armPose(side: -1 | 1, timeSec: number, reducedMotion: boolean): ArmPose {
  const base = {
    shoulderX: 0.1,
    shoulderZ: side * 0.3,
    elbowX: 0.25,
    elbowZ: side * 0.12,
    wristX: 1.0,
    wristZ: side * 0.35,
  };
  if (reducedMotion) return base;
  const w = 2 * Math.PI * ARM_SWAY_HZ * timeSec + (side === 1 ? Math.PI : 0);
  return {
    shoulderX: base.shoulderX + 0.07 * Math.sin(w),
    shoulderZ: base.shoulderZ + side * 0.03 * Math.sin(w * 0.5 + 0.7),
    elbowX: base.elbowX + 0.08 * Math.sin(w - 0.9),
    elbowZ: base.elbowZ,
    wristX: base.wristX + 0.1 * Math.sin(w - 1.8),
    wristZ: base.wristZ,
  };
}

/**
 * Emissive intensity of the arms: steady at `0.2 + 0.35 * glow`; when
 * `pulsing` (a Killer with reduced motion off) it swells at KILLER_PULSE_HZ
 * between 75 % and 100 % of the glow part, in step with the ghost body.
 */
export function limbEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.2 + 0.35 * g;
}

// ── Materials (colours only; each mesh declares its own material) ────

const WOOD: HexColour = "#3A2A1C";
const DARK_WOOD: HexColour = "#24190F";
const IRON: HexColour = "#2B2A27";
const GLASS: HexColour = "#3E4A2A";
const COBWEB: HexColour = "#C9CCBF";
const PUDDLE: HexColour = "#0C140B";
/** Grey-green mixed into the room colour for the ghost's arms. */
const LIMB_GREY: HexColour = "#6E7868";
/** Warm white mixed into the room colour for the bulb. */
const BULB_WARM: HexColour = "#FFF4C8";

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

/** One InstancedMesh: the child geometry and material, drawn once per placement. */
function Instanced({ placements, children }: { placements: readonly Placement[]; children: ReactNode }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const euler = new Euler();
    const scale = new Vector3(1, 1, 1);
    placements.forEach((p, i) => {
      const [rx, ry, rz] = p.rotation ?? NO_ROTATION;
      position.set(p.position[0], p.position[1], p.position[2]);
      rotation.setFromEuler(euler.set(rx, ry, rz));
      mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, placements.length]}>
      {children}
    </instancedMesh>
  );
}

/** Barrel silhouette (radius, height) for a closed lathe: bottom cap, bulging staves, top cap. */
const BARREL_PROFILE: Vector2[] = (
  [
    [0, 0],
    [BARREL.endRadius, 0],
    [0.285, 0.2],
    [BARREL.bulgeRadius, BARREL.height / 2],
    [0.285, BARREL.height - 0.2],
    [BARREL.endRadius, BARREL.height],
    [0, BARREL.height],
  ] as const
).map(([r, y]) => new Vector2(r, y));

/** Three vertical planks across the door leaf (x centre offsets from the hinge). */
const PLANK_GAP = 0.015;
const PLANK_WIDTH = (CELLAR_DOOR.width - 2 * PLANK_GAP) / 3;
const PLANK_XS = [0, 1, 2].map((i) => PLANK_WIDTH / 2 + i * (PLANK_WIDTH + PLANK_GAP));

/** The door leaf on its hinge, creaking open and shut (still under reduced motion). */
function CreakingDoor({ reducedMotion, reducedScares }: { reducedMotion: boolean; reducedScares: boolean }) {
  const hinge = useRef<Group>(null);
  const live = useLatest({ reducedMotion, reducedScares });
  useFrame(({ clock }) => {
    const g = hinge.current;
    if (g === null) return;
    // A negative turn about y swings the leaf's free edge (+x) into the room (+z).
    g.rotation.y = -cellarDoorAngle(clock.elapsedTime, live.current.reducedMotion, live.current.reducedScares);
  });
  const d = CELLAR_DOOR;
  const startAngle = cellarDoorAngle(0, reducedMotion, reducedScares);
  return (
    <group name="zombie-door" ref={hinge} position={[d.hingeX, 0, d.z]} rotation={[0, -startAngle, 0]}>
      <Instanced placements={PLANK_XS.map((x) => at(x, d.height / 2 + 0.01, 0))}>
        <boxGeometry args={[PLANK_WIDTH, d.height, d.thickness]} />
        <meshStandardMaterial color={WOOD} roughness={0.9} />
      </Instanced>
      {/* Two iron straps and a ring handle on the room side. */}
      <Instanced placements={[at(d.width / 2, 0.45, d.thickness / 2 + 0.008), at(d.width / 2, 1.65, d.thickness / 2 + 0.008)]}>
        <boxGeometry args={[d.width - 0.04, 0.07, 0.016]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </Instanced>
      <mesh position={[d.width - 0.13, 1.0, d.thickness / 2 + 0.02]}>
        <torusGeometry args={[0.05, 0.01, 4, 10]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </mesh>
    </group>
  );
}

function ZombieProps({ colour, layout, reducedMotion, reducedScares }: RoomCostumeContext) {
  const p = useMemo(() => zombiePlacements(layout), [layout]);
  const d = CELLAR_DOOR;
  const ft = DOOR_FRAME.thickness;
  const beyond = blend(colour, "#000000", 0.26);
  const bulbColour = blend(colour, BULB_WARM, 0.45);
  const [bx, by, bz] = ZOMBIE_BULB.position;
  const cordTop = ZOMBIE_BEAMS.y - ZOMBIE_BEAMS.height / 2;
  const cordLength = cordTop - (by + 0.1);

  return (
    <group name="zombie-props">
      {/* Barrels with iron hoops. */}
      <Instanced placements={p.barrels}>
        <latheGeometry args={[BARREL_PROFILE, 10]} />
        <meshStandardMaterial color={WOOD} roughness={0.85} />
      </Instanced>
      <Instanced placements={p.barrelHoops}>
        <cylinderGeometry args={[0.292, 0.292, 0.04, 10, 1, true]} />
        <meshStandardMaterial color={IRON} metalness={0.6} roughness={0.6} />
      </Instanced>

      {/* Crates, two with a small crate on top. */}
      <Instanced placements={p.crates}>
        <boxGeometry args={[CRATE.size, CRATE.size, CRATE.size]} />
        <meshStandardMaterial color={WOOD} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.smallCrates}>
        <boxGeometry args={[CRATE.smallSize, CRATE.smallSize, CRATE.smallSize]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.9} />
      </Instanced>

      {/* The jar shelf. Jars glow faintly, murky green. */}
      <Instanced placements={p.shelfPosts}>
        <boxGeometry args={[0.04, ZOMBIE_SHELF.height, 0.04]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.shelfBoards}>
        <boxGeometry args={[ZOMBIE_SHELF.width, BOARD_THICKNESS, ZOMBIE_SHELF.depth]} />
        <meshStandardMaterial color={WOOD} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.jars}>
        <cylinderGeometry args={[JAR_RADIUS, JAR_RADIUS, JAR_HEIGHT, 8]} />
        <meshStandardMaterial color={GLASS} emissive={colour} emissiveIntensity={0.22} roughness={0.25} metalness={0.1} />
      </Instanced>
      <Instanced placements={p.jarLids}>
        <cylinderGeometry args={[JAR_RADIUS * 0.8, JAR_RADIUS * 0.8, 0.025, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.5} roughness={0.6} />
      </Instanced>

      {/* Low ceiling beams. */}
      <Instanced placements={p.beams}>
        <boxGeometry args={[layout.width, ZOMBIE_BEAMS.height, ZOMBIE_BEAMS.depth]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.95} />
      </Instanced>

      {/* The creaking door: frame, a dim green "beyond" behind the opening, the leaf. */}
      <Instanced placements={p.doorFrame}>
        <boxGeometry args={[ft, d.height + ft, DOOR_FRAME.depth]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.9} />
      </Instanced>
      <mesh position={[d.hingeX + d.width / 2, d.height + ft / 2, d.z]}>
        <boxGeometry args={[d.width + 2 * ft, ft, DOOR_FRAME.depth]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.9} />
      </mesh>
      <mesh position={[d.hingeX + d.width / 2, d.height / 2, -layout.depth / 2 + 0.012]}>
        <planeGeometry args={[d.width, d.height]} />
        <meshBasicMaterial color={beyond} />
      </mesh>
      <CreakingDoor reducedMotion={reducedMotion} reducedScares={reducedScares} />

      {/* A dark puddle seeping out under the door. */}
      <mesh
        position={p.puddle[0].position as [number, number, number]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[ZOMBIE_PUDDLE.radiusX, ZOMBIE_PUDDLE.radiusZ, 1]}
      >
        <circleGeometry args={[1, 16]} />
        <meshStandardMaterial color={PUDDLE} emissive={colour} emissiveIntensity={0.05} roughness={0.08} metalness={0.4} />
      </mesh>

      {/* The hanging bulb: cord from the back beam, a tin shade, the glowing bulb (bloom picks it up). */}
      <mesh position={[bx, cordTop - cordLength / 2, bz]}>
        <cylinderGeometry args={[0.006, 0.006, cordLength, 4]} />
        <meshStandardMaterial color={IRON} roughness={0.8} />
      </mesh>
      <mesh position={[bx, by + 0.08, bz]}>
        <coneGeometry args={[0.13, 0.1, 8, 1, true]} />
        <meshStandardMaterial color={IRON} metalness={0.5} roughness={0.6} side={DoubleSide} />
      </mesh>
      <mesh position={[bx, by, bz]}>
        <icosahedronGeometry args={[ZOMBIE_BULB.radius, 1]} />
        <meshBasicMaterial color={bulbColour} toneMapped={false} />
      </mesh>

      {/* Cobwebs across the back corners. */}
      {p.cobwebs.map((web) => (
        <mesh
          key={web.position[0]}
          position={web.position as [number, number, number]}
          rotation={(web.rotation ?? NO_ROTATION) as [number, number, number]}
        >
          {/* A three-sided "circle" is a triangle; thetaStart -π/2 points one corner down. */}
          <circleGeometry args={[COBWEB_RADIUS, 3, -Math.PI / 2]} />
          <meshStandardMaterial color={COBWEB} transparent opacity={0.16} side={DoubleSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/** One cellar light. The bulb and fill buzz unless steady; the doorway glow follows the door. */
function CellarLight({
  spot,
  colour,
  steady,
  reducedMotion,
  reducedScares,
}: {
  spot: CellarLightSpot;
  colour: HexColour;
  steady: boolean;
  reducedMotion: boolean;
  reducedScares: boolean;
}) {
  const ref = useRef<PointLight>(null);
  const live = useLatest({ steady, reducedMotion, reducedScares });
  useFrame(({ clock }) => {
    const light = ref.current;
    if (light === null) return;
    const t = clock.elapsedTime;
    const { steady: s, reducedMotion: rm, reducedScares: rs } = live.current;
    light.intensity =
      spot.kind === "doorway"
        ? spot.intensity * doorwayGlow(cellarDoorAngle(t, rm, rs))
        : spot.intensity * bulbFlicker(t, spot.phase, s);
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

function ZombieLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = zombieLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  const bulbColour = blend(colour, BULB_WARM, 0.75);
  return (
    <group name="zombie-lighting">
      <ambientLight color={colour} intensity={ZOMBIE_FILL_INTENSITY} />
      {spots.map((spot) => (
        <CellarLight
          key={`${quality}-${spot.kind}`}
          spot={spot}
          colour={spot.kind === "bulb" ? bulbColour : colour}
          steady={steady}
          reducedMotion={reducedMotion}
          reducedScares={reducedScares}
        />
      ))}
    </group>
  );
}

/** One translucent limb material. Transparent, so the Ghost can fade it with the body. */
function LimbMaterial({ colour, glow }: { colour: HexColour; glow: number }) {
  return (
    <meshStandardMaterial
      color={blend(colour, LIMB_GREY, 0.2)}
      emissive={colour}
      emissiveIntensity={limbEmissive(glow, false, 0)}
      roughness={0.7}
      transparent
      opacity={0.78}
      depthWrite={false}
    />
  );
}

/**
 * One arm: shoulder pivot → upper arm → elbow → forearm → wrist → a hand with
 * three fingers. Swings slowly with armPose (still under reduced motion).
 */
function DraggingArm({
  side,
  colour,
  glow,
  reducedMotion,
}: {
  side: -1 | 1;
  colour: HexColour;
  glow: number;
  reducedMotion: boolean;
}) {
  const shoulder = useRef<Group>(null);
  const elbow = useRef<Group>(null);
  const wrist = useRef<Group>(null);
  const live = useLatest(reducedMotion);
  useFrame(({ clock }) => {
    const p = armPose(side, clock.elapsedTime, live.current);
    shoulder.current?.rotation.set(p.shoulderX, 0, p.shoulderZ);
    elbow.current?.rotation.set(p.elbowX, 0, p.elbowZ);
    wrist.current?.rotation.set(p.wristX, 0, p.wristZ);
  });
  const pose = armPose(side, 0, true);
  const [sx, sy, sz] = ARM_SHOULDER;
  return (
    <group ref={shoulder} position={[side * sx, sy, sz]} rotation={[pose.shoulderX, 0, pose.shoulderZ]}>
      <mesh>
        <sphereGeometry args={[0.09, 8, 6]} />
        <LimbMaterial colour={colour} glow={glow} />
      </mesh>
      <mesh position={[0, -ARM_UPPER_LENGTH / 2, 0]}>
        <cylinderGeometry args={[0.085, 0.07, ARM_UPPER_LENGTH, 7]} />
        <LimbMaterial colour={colour} glow={glow} />
      </mesh>
      <group ref={elbow} position={[0, -ARM_UPPER_LENGTH, 0]} rotation={[pose.elbowX, 0, pose.elbowZ]}>
        <mesh>
          <sphereGeometry args={[0.072, 8, 6]} />
          <LimbMaterial colour={colour} glow={glow} />
        </mesh>
        <mesh position={[0, -ARM_FORE_LENGTH / 2, 0]}>
          <cylinderGeometry args={[0.07, 0.05, ARM_FORE_LENGTH, 7]} />
          <LimbMaterial colour={colour} glow={glow} />
        </mesh>
        <group ref={wrist} position={[0, -ARM_FORE_LENGTH, 0]} rotation={[pose.wristX, 0, pose.wristZ]}>
          <mesh position={[0, -0.07, 0]} scale={[1.15, 1.4, 0.6]}>
            <sphereGeometry args={[0.065, 8, 6]} />
            <LimbMaterial colour={colour} glow={glow} />
          </mesh>
          {[-0.04, 0, 0.04].map((fx, i) => (
            // A cone's tip points up (+y); half a turn about x points it down the hand.
            <mesh key={fx} position={[fx, -0.19 - (i === 1 ? 0.02 : 0), 0]} rotation={[Math.PI, 0, fx * 3]}>
              <coneGeometry args={[0.022, 0.16 + (i === 1 ? 0.04 : 0), 5]} />
              <LimbMaterial colour={colour} glow={glow} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

/** Two long, translucent arms hanging from the shoulders, the hands dragging behind near the floor. */
function ZombieGhostFeature({ colour, glow, pulsing, reducedMotion }: RoomCostumeContext) {
  const root = useRef<Group>(null);
  const live = useLatest({ glow, pulsing });
  useFrame(({ clock }) => {
    const intensity = limbEmissive(live.current.glow, live.current.pulsing, clock.elapsedTime);
    root.current?.traverse((obj) => {
      const mat = (obj as Mesh).material as Material | undefined;
      if (mat !== undefined && "emissiveIntensity" in mat) {
        (mat as Material & { emissiveIntensity: number }).emissiveIntensity = intensity;
      }
    });
  });
  return (
    <group name="zombie-arms" ref={root}>
      <DraggingArm side={-1} colour={colour} glow={glow} reducedMotion={reducedMotion} />
      <DraggingArm side={1} colour={colour} glow={glow} reducedMotion={reducedMotion} />
    </group>
  );
}

export const zombieCostume: RoomCostume = {
  monsterType: "Zombie",
  Props: ZombieProps,
  Lighting: ZombieLighting,
  GhostFeature: ZombieGhostFeature,
  ambientDrone: "zombie",
};
