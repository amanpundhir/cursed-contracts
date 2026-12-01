// Vampire costume: a dining hall with a long table, chairs, candelabras and a
// chandelier, lit by red candlelight in the Vampire Monster_Colour; the ghost's
// feature is a pair of fangs (Requirements 12.3, 12.4, 13.2, 13.6).
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance at
// z = +depth/2, the player looks towards -z. The shell owns the ghost spot
// (0, 0, -3), the parchment (1.6, 1.5, -2.0), the encounter's choice plaques
// (about x ±0.9, y 0.6–1.0, z -1.8) and the wall-clause planes on both side
// walls (z 3.2 … -4.2, y 1.05–2.55). Props here keep clear of all of them:
//
// - The table runs along z from z +2.5 to z -0.3, so it ends 1.5 m before the
//   plaques and 1.5 m before the ghost's clear circle. Everything on it stays
//   below y 1.15, under the eye line from the entrance (y 1.6) to the ghost.
// - Chairs sit at |x| ≤ 1.1; the chandelier hangs at y 3.0 over the table.
// - Near the side walls only low sideboards (top at y 0.8, under the
//   wall-text band) and, past the far end of the wall planes, two floor
//   candelabras in the back corners (|x| 3.1, z -4.3, clear of the back wall).
//
// Performance: every repeated part is one InstancedMesh (about 25 draw calls,
// about 2.8k triangles in total). No shadows: point-light shadows cost six
// extra renders per light, and the room reads fine without them.
//
// Disposal: geometry and materials are declared in JSX, so React Three Fiber
// disposes them when the room unmounts. Nothing is created by hand.

import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Euler, Matrix4, Quaternion, Vector3, type InstancedMesh, type MeshStandardMaterial, type PointLight } from "three";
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

/** The long dining table: centre z, length along z, width along x, top surface height. */
export const VAMPIRE_TABLE = { z: 1.1, length: 2.8, width: 1.1, topY: 0.76, thickness: 0.06 } as const;

/** Chair seat centres along the table (z), one chair on each side per entry. */
const CHAIR_ZS = [0.95, 0.32, -0.32, -0.95].map((dz) => VAMPIRE_TABLE.z + dz);
/** Distance of a chair seat centre from the table's centre line. */
const CHAIR_X = 0.88;
const SEAT_Y = 0.46;
const SEAT_SIZE = 0.44;
const BACK_HEIGHT = 0.62;
const LEG_HEIGHT = SEAT_Y - 0.02;

/** Table candelabra positions along z (between the chairs). */
const CANDELABRA_ZS = [1.73, 0.47] as const;
/** Height of the table candelabras' flames (used for their lights). */
const TABLE_FLAME_Y = 1.13;

export const VAMPIRE_CHANDELIER = { y: 3.0, z: VAMPIRE_TABLE.z, radius: 0.55, candles: 6 } as const;

const CANDLE_HEIGHT = 0.1;
const FLOOR_CANDLE_HEIGHT = 0.18;
const FLAME_HEIGHT = 0.05;

/** Sideboard size and position (top surface at y 0.8, under the wall-text band). */
const SIDEBOARD = { height: 0.8, depth: 0.42, length: 1.8, z: -0.5 } as const;

/** Every repeated prop part, by name. Each name is drawn as one InstancedMesh. */
export interface VampirePlacements {
  tableLegs: Placement[];
  chairSeats: Placement[];
  chairBacks: Placement[];
  chairLegs: Placement[];
  plates: Placement[];
  gobletBases: Placement[];
  gobletStems: Placement[];
  gobletCups: Placement[];
  candelabraBases: Placement[];
  candelabraStems: Placement[];
  candelabraArms: Placement[];
  /** Table and chandelier candles (same size). */
  candles: Placement[];
  /** Every flame: table, chandelier and floor stands (same size). */
  flames: Placement[];
  chandelierSpokes: Placement[];
  standBases: Placement[];
  standPoles: Placement[];
  standTrays: Placement[];
  standCandles: Placement[];
  sideboardBodies: Placement[];
  sideboardTops: Placement[];
}

const at = (x: number, y: number, z: number, rotation?: Vec3): Placement =>
  rotation === undefined ? { position: [x, y, z] } : { position: [x, y, z], rotation };

/** All prop placements for the dining hall. Pure; depends only on the layout. */
export function vampirePlacements(layout: RoomLayout): VampirePlacements {
  const t = VAMPIRE_TABLE;
  const halfLen = t.length / 2;
  const legY = (t.topY - t.thickness) / 2;
  const sides = [-1, 1] as const;

  const tableLegs = sides.flatMap((sx) =>
    sides.map((sz) => at(sx * (t.width / 2 - 0.08), legY, t.z + sz * (halfLen - 0.1))),
  );

  const chairSeats: Placement[] = [];
  const chairBacks: Placement[] = [];
  const chairLegs: Placement[] = [];
  const plates: Placement[] = [];
  const gobletBases: Placement[] = [];
  const gobletStems: Placement[] = [];
  const gobletCups: Placement[] = [];
  for (const sx of sides) {
    for (const z of CHAIR_ZS) {
      const x = sx * CHAIR_X;
      chairSeats.push(at(x, SEAT_Y, z));
      // The back is on the side away from the table, tilted slightly outwards.
      chairBacks.push(at(sx * (CHAIR_X + SEAT_SIZE / 2 - 0.025), SEAT_Y + BACK_HEIGHT / 2, z, [0, 0, -sx * 0.06]));
      for (const lx of sides) {
        for (const lz of sides) {
          chairLegs.push(at(x + lx * (SEAT_SIZE / 2 - 0.03), LEG_HEIGHT / 2, z + lz * (SEAT_SIZE / 2 - 0.03)));
        }
      }
      // Place setting in front of the chair: a plate and an (empty) goblet.
      plates.push(at(sx * 0.32, t.topY + 0.006, z));
      const gx = sx * 0.4;
      const gz = z - 0.19;
      gobletBases.push(at(gx, t.topY + 0.004, gz));
      gobletStems.push(at(gx, t.topY + 0.008 + 0.035, gz));
      gobletCups.push(at(gx, t.topY + 0.078 + 0.035, gz));
    }
  }

  const candelabraBases: Placement[] = [];
  const candelabraStems: Placement[] = [];
  const candelabraArms: Placement[] = [];
  const candles: Placement[] = [];
  const flames: Placement[] = [];
  const armY = t.topY + 0.23;
  for (const z of CANDELABRA_ZS) {
    candelabraBases.push(at(0, t.topY + 0.015, z));
    candelabraStems.push(at(0, t.topY + 0.03 + 0.1, z));
    candelabraArms.push(at(0, armY, z));
    for (const cx of [-0.14, 0, 0.14]) {
      candles.push(at(cx, armY + 0.01 + CANDLE_HEIGHT / 2, z));
      flames.push(at(cx, armY + 0.01 + CANDLE_HEIGHT + FLAME_HEIGHT / 2, z));
    }
  }

  const ch = VAMPIRE_CHANDELIER;
  // Four straight spokes from the centre hub out to the ring, in a plain "+".
  // Each spoke is a box along x of length `radius`, centred halfway out.
  const chandelierSpokes = [0, 1, 2, 3].map((k) => {
    const a = (k * Math.PI) / 2;
    const half = ch.radius / 2;
    return at(Math.cos(a) * half, ch.y, ch.z + Math.sin(a) * half, [0, -a, 0]);
  });
  for (let k = 0; k < ch.candles; k += 1) {
    const a = (k * 2 * Math.PI) / ch.candles;
    const x = Math.cos(a) * ch.radius;
    const z = ch.z + Math.sin(a) * ch.radius;
    candles.push(at(x, ch.y + 0.012 + CANDLE_HEIGHT / 2, z));
    flames.push(at(x, ch.y + 0.012 + CANDLE_HEIGHT + FLAME_HEIGHT / 2, z));
  }

  // Floor candelabras in the back corners: past the far end of the side-wall
  // clause planes and in front of the back wall's keep-clear strip.
  const standX = layout.width / 2 - 0.9;
  const standZ = -(layout.depth / 2 - layout.wallTextDepth - 0.2);
  const standBases: Placement[] = [];
  const standPoles: Placement[] = [];
  const standTrays: Placement[] = [];
  const standCandles: Placement[] = [];
  for (const sx of sides) {
    const x = sx * standX;
    standBases.push(at(x, 0.025, standZ));
    standPoles.push(at(x, 0.05 + 0.725, standZ));
    standTrays.push(at(x, 1.51, standZ));
    standCandles.push(at(x, 1.52 + FLOOR_CANDLE_HEIGHT / 2, standZ));
    flames.push(at(x, 1.52 + FLOOR_CANDLE_HEIGHT + FLAME_HEIGHT / 2, standZ));
  }

  // Low sideboards against the side walls, under the middle wall-clause planes.
  const sideboardX = layout.width / 2 - 0.28;
  const sideboardBodies = sides.map((sx) => at(sx * sideboardX, SIDEBOARD.height / 2 - 0.02, SIDEBOARD.z));
  const sideboardTops = sides.map((sx) => at(sx * sideboardX, SIDEBOARD.height - 0.02, SIDEBOARD.z));

  return {
    tableLegs,
    chairSeats,
    chairBacks,
    chairLegs,
    plates,
    gobletBases,
    gobletStems,
    gobletCups,
    candelabraBases,
    candelabraStems,
    candelabraArms,
    candles,
    flames,
    chandelierSpokes,
    standBases,
    standPoles,
    standTrays,
    standCandles,
    sideboardBodies,
    sideboardTops,
  };
}

/** One candle light: where it sits, how bright it is and its flicker phase. */
export interface CandleLightSpot {
  readonly position: Vec3;
  readonly intensity: number;
  readonly distance: number;
  readonly phase: number;
}

/**
 * The room's point lights. "High": one at each table candelabra plus the
 * chandelier (3 lights). "Low": the chandelier only, a little brighter.
 * Intensities are physical (candela, decay 2); tune here after screenshots.
 */
export function vampireLightSpots(quality: Quality): readonly CandleLightSpot[] {
  const ch = VAMPIRE_CHANDELIER;
  if (quality === "Low") {
    return [{ position: [0, ch.y - 0.15, ch.z], intensity: 14, distance: 12, phase: 0 }];
  }
  return [
    { position: [0, ch.y - 0.15, ch.z], intensity: 10, distance: 11, phase: 0 },
    ...CANDELABRA_ZS.map(
      (z, i): CandleLightSpot => ({ position: [0, TABLE_FLAME_Y + 0.12, z], intensity: 5, distance: 5.5, phase: 2.1 * (i + 1) }),
    ),
  ];
}

/** Dim red fill so the room reads even outside the candles' reach. */
export const VAMPIRE_FILL_INTENSITY = 0.8;

/** Largest change in a candle light's brightness, as a fraction (±16 %). */
export const CANDLE_FLICKER_DEPTH = 0.16;

/**
 * Brightness multiplier for a candle light at `timeSec`. A smooth sum of three
 * slow sines (no on/off steps, so no flashes), within 1 ± CANDLE_FLICKER_DEPTH.
 * Returns exactly 1 when `steady` (reduced scares or reduced motion).
 */
export function candleFlicker(timeSec: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const wave =
    0.5 * Math.sin(timeSec * 7.3 + phase) +
    0.3 * Math.sin(timeSec * 13.7 + phase * 2.1) +
    0.2 * Math.sin(timeSec * 23.1 + phase * 3.7);
  return 1 + CANDLE_FLICKER_DEPTH * wave;
}

/**
 * Fang cone size, in metres: base radius (at the top, the cone is flipped) and
 * length. Sized to read clearly from the encounter camera, about 3 m from the
 * mouth; the bases (0.08 m wide) fit inside the mouth hole (about 0.16 m wide).
 */
const FANG_RADIUS = 0.04;
const FANG_LENGTH = 0.17;
/** Half the distance between the two fang centres. */
const FANG_HALF_SPACING = 0.052;
/** How far the fang tops sit above the mouth centre (inside the dark mouth hole). */
const FANG_TOP_ABOVE_MOUTH = 0.025;

/**
 * Height of the fang centres in the ghost's local frame (origin at the hem,
 * see GHOST_SHAPE). The fangs hang from just above the mouth centre, so their
 * tops sit in the dark mouth hole and their tips show below it.
 */
export const GHOST_FANG_Y = GHOST_SHAPE.mouth[1] + FANG_TOP_ABOVE_MOUTH - FANG_LENGTH / 2;
/**
 * How far in front of the ghost's centre line (towards the player, +z) the
 * fang centres sit: the mouth is on the face surface, so the fangs' backs just
 * touch it.
 */
export const GHOST_FANG_Z = GHOST_SHAPE.mouth[2] + FANG_RADIUS;

/**
 * Emissive intensity of the fangs. Steady at `0.3 + 0.5 * glow`; when
 * `pulsing` (a Killer with reduced motion off) it swells at KILLER_PULSE_HZ
 * between 75 % and 100 % of the glow part, in step with the ghost body.
 */
export function fangEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.3 + 0.5 * g;
}

// ── Materials (colours only; each mesh declares its own material) ────

const WOOD: HexColour = "#3D2418";
const DARK_WOOD: HexColour = "#2A1810";
const VELVET: HexColour = "#3A0D14";
const PEWTER: HexColour = "#6F6A66";
const IRON: HexColour = "#2E2A26";
const WAX: HexColour = "#E6D8BE";
const IVORY: HexColour = "#F4EEDC";
/** Warm light mixed into the room colour for the flames. */
const FLAME_WARM: HexColour = "#FFE2B0";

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

function VampireProps({ colour, layout }: RoomCostumeContext) {
  const p = useMemo(() => vampirePlacements(layout), [layout]);
  const flameColour = blend(colour, FLAME_WARM, 0.45);
  const t = VAMPIRE_TABLE;
  const ch = VAMPIRE_CHANDELIER;
  const chainLength = layout.height - ch.y;

  return (
    <group name="vampire-props">
      {/* The long table and its velvet runner. */}
      <mesh position={[0, t.topY - t.thickness / 2, t.z]}>
        <boxGeometry args={[t.width, t.thickness, t.length]} />
        <meshStandardMaterial color={WOOD} roughness={0.8} />
      </mesh>
      <mesh position={[0, t.topY + 0.002, t.z]}>
        <boxGeometry args={[0.4, 0.004, t.length + 0.1]} />
        <meshStandardMaterial color={VELVET} roughness={1} />
      </mesh>
      <Instanced placements={p.tableLegs}>
        <boxGeometry args={[0.08, t.topY - t.thickness, 0.08]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>

      {/* Eight high-backed chairs. */}
      <Instanced placements={p.chairSeats}>
        <boxGeometry args={[SEAT_SIZE, 0.05, SEAT_SIZE]} />
        <meshStandardMaterial color={WOOD} roughness={0.85} />
      </Instanced>
      <Instanced placements={p.chairBacks}>
        <boxGeometry args={[0.05, BACK_HEIGHT, SEAT_SIZE]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>
      <Instanced placements={p.chairLegs}>
        <boxGeometry args={[0.04, LEG_HEIGHT, 0.04]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>

      {/* Place settings: pewter plates and empty goblets. */}
      <Instanced placements={p.plates}>
        <cylinderGeometry args={[0.12, 0.1, 0.012, 12]} />
        <meshStandardMaterial color={PEWTER} metalness={0.6} roughness={0.45} />
      </Instanced>
      <Instanced placements={p.gobletBases}>
        <cylinderGeometry args={[0.035, 0.035, 0.008, 8]} />
        <meshStandardMaterial color={PEWTER} metalness={0.6} roughness={0.45} />
      </Instanced>
      <Instanced placements={p.gobletStems}>
        <cylinderGeometry args={[0.007, 0.007, 0.07, 6]} />
        <meshStandardMaterial color={PEWTER} metalness={0.6} roughness={0.45} />
      </Instanced>
      <Instanced placements={p.gobletCups}>
        <cylinderGeometry args={[0.04, 0.018, 0.07, 8]} />
        <meshStandardMaterial color={PEWTER} metalness={0.6} roughness={0.45} />
      </Instanced>

      {/* Table candelabras: base, stem, a cross arm with three candles. */}
      <Instanced placements={p.candelabraBases}>
        <cylinderGeometry args={[0.07, 0.09, 0.03, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.candelabraStems}>
        <cylinderGeometry args={[0.015, 0.015, 0.2, 6]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.candelabraArms}>
        <boxGeometry args={[0.32, 0.02, 0.02]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>

      {/* Chandelier: chain, a small hub, four "+" spokes and a plain ring (its candles are in the shared candle set). */}
      <mesh position={[0, ch.y + chainLength / 2, ch.z]}>
        <cylinderGeometry args={[0.012, 0.012, chainLength, 4]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </mesh>
      <mesh position={[0, ch.y, ch.z]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[ch.radius, 0.025, 4, 16]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </mesh>
      <mesh position={[0, ch.y, ch.z]}>
        <cylinderGeometry args={[0.05, 0.04, 0.08, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </mesh>
      <Instanced placements={p.chandelierSpokes}>
        <boxGeometry args={[ch.radius, 0.022, 0.022]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>

      {/* Floor candelabras in the back corners. */}
      <Instanced placements={p.standBases}>
        <cylinderGeometry args={[0.18, 0.2, 0.05, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.standPoles}>
        <cylinderGeometry args={[0.025, 0.025, 1.45, 6]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.standTrays}>
        <cylinderGeometry args={[0.08, 0.06, 0.02, 8]} />
        <meshStandardMaterial color={IRON} metalness={0.7} roughness={0.55} />
      </Instanced>
      <Instanced placements={p.standCandles}>
        <cylinderGeometry args={[0.03, 0.03, FLOOR_CANDLE_HEIGHT, 8]} />
        <meshStandardMaterial color={WAX} roughness={0.9} />
      </Instanced>

      {/* Candles and flames. Flames are unlit and not tone mapped, so bloom picks them up. */}
      <Instanced placements={p.candles}>
        <cylinderGeometry args={[0.018, 0.018, CANDLE_HEIGHT, 8]} />
        <meshStandardMaterial color={WAX} roughness={0.9} />
      </Instanced>
      <Instanced placements={p.flames}>
        <coneGeometry args={[0.016, FLAME_HEIGHT, 6]} />
        <meshBasicMaterial color={flameColour} toneMapped={false} />
      </Instanced>

      {/* Low sideboards along the side walls, under the wall-text band. */}
      <Instanced placements={p.sideboardBodies}>
        <boxGeometry args={[SIDEBOARD.depth, SIDEBOARD.height - 0.04, SIDEBOARD.length]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>
      <Instanced placements={p.sideboardTops}>
        <boxGeometry args={[SIDEBOARD.depth + 0.04, 0.04, SIDEBOARD.length + 0.06]} />
        <meshStandardMaterial color={WOOD} roughness={0.8} />
      </Instanced>
    </group>
  );
}

/** One flickering candle light. Steady while `steady` is true; reads it every frame. */
function CandleLight({ spot, colour, steady }: { spot: CandleLightSpot; colour: HexColour; steady: boolean }) {
  const ref = useRef<PointLight>(null);
  const steadyRef = useLatest(steady);
  useFrame(({ clock }) => {
    const light = ref.current;
    if (light === null) return;
    light.intensity = spot.intensity * candleFlicker(clock.elapsedTime, spot.phase, steadyRef.current);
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

function VampireLighting({ colour, quality, reducedScares, reducedMotion }: RoomCostumeContext) {
  const spots = vampireLightSpots(quality);
  const steady = reducedScares || reducedMotion;
  return (
    <group name="vampire-lighting">
      <ambientLight color={colour} intensity={VAMPIRE_FILL_INTENSITY} />
      {spots.map((spot) => (
        <CandleLight key={`${quality}-${spot.position.join(",")}`} spot={spot} colour={colour} steady={steady} />
      ))}
    </group>
  );
}

/** Two bold ivory fangs (no blood) hanging from the ghost's mouth. Transparent, so the Ghost can fade them. */
function VampireGhostFeature({ colour, glow, pulsing }: RoomCostumeContext) {
  const left = useRef<MeshStandardMaterial>(null);
  const right = useRef<MeshStandardMaterial>(null);
  const live = useLatest({ glow, pulsing });
  useFrame(({ clock }) => {
    const intensity = fangEmissive(live.current.glow, live.current.pulsing, clock.elapsedTime);
    if (left.current !== null) left.current.emissiveIntensity = intensity;
    if (right.current !== null) right.current.emissiveIntensity = intensity;
  });
  const tint = blend(colour, IVORY, 0.15);
  const fangs = [
    { x: -FANG_HALF_SPACING, tilt: -0.12, ref: left },
    { x: FANG_HALF_SPACING, tilt: 0.12, ref: right },
  ] as const;
  return (
    <group name="vampire-fangs" position={[0, GHOST_FANG_Y, GHOST_FANG_Z]}>
      {fangs.map(({ x, tilt, ref }) => (
        // A cone points up (+y); turning it half a turn about x points the tip down.
        <mesh key={x} position={[x, 0, 0]} rotation={[Math.PI, 0, tilt]}>
          <coneGeometry args={[FANG_RADIUS, FANG_LENGTH, 8]} />
          <meshStandardMaterial
            ref={ref}
            color={IVORY}
            emissive={tint}
            emissiveIntensity={fangEmissive(glow, false, 0)}
            roughness={0.4}
            transparent
            opacity={0.9}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

export const vampireCostume: RoomCostume = {
  monsterType: "Vampire",
  Props: VampireProps,
  Lighting: VampireLighting,
  GhostFeature: VampireGhostFeature,
  ambientDrone: "vampire",
};
