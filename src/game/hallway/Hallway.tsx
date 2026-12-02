"use client";

// Hallway: the dark corridor between the rooms of Fine Print Manor
// (Requirements 8.1, 8.3–8.6, 10.5, 15.2, 15.5, 15.6, 20.5), dressed as a
// decaying manor corridor with real CC0 materials (effects/manorAssets.ts):
//
// - Floor: old_wood_floor planks with a long dirty_carpet runner.
// - Walls: decrepit_wallpaper above dark_wooden_planks wainscoting, with a
//   chair rail, baseboards and a cornice in the same dark wood.
// - Ceiling: damaged_plaster crossed by dark wooden beams.
// - Three industrial_wall_sconce models with dim, warm, gently flickering
//   point lights (steady under reduced scares or reduced motion, never a flash).
// - The vintage_grandfather_clock_01 looming against the far end wall, its
//   hands stopped at seven minutes past three.
//
// Unchanged behaviour:
// - One Door per entry of level.rooms, in level.rooms order, alternating left
//   and right wall from near to far (hallwayPlaces.ts). A waiting door stands
//   ajar and leaks faint light; a finished or skipped one is shut and dark.
// - level.hallwayFindings pinned to the walls between the doors as parchment
//   notices (ClausePlane, style "wall"), in order; the last wall place carries
//   the "+k more in Read the walls" note when they do not all fit. Easter eggs
//   get the 😉 Wink_Marker (ClausePlane draws it for monsterType "easter-egg").
// - Each Following_Ghost (a boss the player let be in this run) hovers at the
//   player's shoulders, low in the corners of the view.
//
// Frame: the "hallway" space (see hallwayPlaces.ts). The camera spawns at
// (0, 1.6, 3) looking towards -z. Lighting is low on purpose: a faint cold
// ambient, the sconces and the faint spill from waiting doors. The player's
// flashlight (effects/Flashlight) is what makes the notices readable.
//
// The textures and models suspend while loading; the Scene's <Suspense>
// holds the Scene_Ready_Signal until they are drawn. Geometry is declarative
// JSX (R3F disposes it); shared materials come from usePbrMaterial and model
// clones from useManorModel, which dispose their own.

import { useEffect, useMemo, useRef, type Dispatch } from "react";
import { useFrame } from "@react-three/fiber";
import { Mesh, MeshStandardMaterial, type Object3D, type PointLight } from "three";
import type { LevelDescription, RoomPlan } from "@/lib/types";
import { tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
import WraithSilhouette from "@/game/ghost/WraithSilhouette";
import type { Quality } from "@/game/rooms/costume";
import { buildCostumeContext } from "@/game/rooms/costumes";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";
import ClausePlane from "@/game/text/ClausePlane";
import Door from "@/game/hallway/Door";
import {
  FOLLOWING_GHOST_SCALE,
  HALLWAY_CLOCK_POSITION,
  HALLWAY_LAYOUT,
  assignWallPlaces,
  followingGhostRooms,
  followingGhostSpots,
  hallwayDoorSlots,
  hallwaySconces,
  hallwayWallPlaces,
  isDoorOpen,
  type HallwaySconce,
} from "@/game/hallway/hallwayPlaces";

export interface HallwayProps {
  level: LevelDescription;
  state: PlaythroughState;
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
  /** Plays the hallway drone while the hallway is mounted. Default: silent. */
  sound?: GameSound;
  /** Called with the wall-place index when the player activates a wall clause. */
  onReadWall?: (index: number) => void;
}

/** Wainscot height: the chair rail sits here, below every notice (bottom 0.95 m). */
const WAINSCOT_H = 0.88;
/** How far the wainscot panelling stands proud of the wallpaper. */
const WAINSCOT_PROUD = 0.022;
const CHAIR_RAIL = { height: 0.06, depth: 0.05 } as const;
const BASEBOARD = { height: 0.17, depth: 0.035 } as const;
const CORNICE = { height: 0.12, depth: 0.08 } as const;
/** Ceiling beams across the corridor. */
const BEAM_ZS = [4.2, 1.6, -1.0, -3.6, -6.2] as const;
const BEAM = { width: 0.2, depth: 0.22 } as const;
const RUNNER = { width: 1.3, inset: 0.6 } as const;

/** Faint cold base light: the corridor's shape reads in the dark, nothing more. */
const AMBIENT_COLOUR = "#7d86a8";
const AMBIENT_INTENSITY = 0.09;
/** A cold glow far down by the clock, so its silhouette looms. */
const CLOCK_GLOW_COLOUR = "#8a9cc8";
const CLOCK_GLOW_INTENSITY = 0.55;

/** Warm tungsten from the sconces. */
const SCONCE_COLOUR = "#ffa85a";
const SCONCE_INTENSITY = 2.4;
const SCONCE_DISTANCE = 4.5;
/** Bulb glow: bright enough to bloom a little, so it reads as a light source. */
const BULB_EMISSIVE = 4;
/** The light hangs this far out from the wall, in front of the bulb. */
const SCONCE_LIGHT_OUT = 0.3;

const HALF_PI = Math.PI / 2;
const MAX_DELTA_SEC = 0.1;

/**
 * Gentle tungsten flicker, 0.72 … 1.0: slow waves plus a rare soft dip on the
 * second sconce, the "dying bulb". Dims only, never brighter than steady, so
 * it is never a flash.
 */
export function sconceFlicker(t: number, index: number): number {
  const phase = index * 2.17;
  const wave = 0.93 + 0.04 * Math.sin(t * 2.3 + phase) + 0.03 * Math.sin(t * 5.1 + phase * 1.7);
  const dip = index === 1 ? Math.max(0, Math.sin(t * 0.9 + 1.3)) ** 24 * 0.2 : 0;
  return Math.min(1, Math.max(0.72, wave - dip));
}

export default function Hallway({
  level,
  state,
  reducedScares,
  reducedMotion,
  quality,
  dispatch,
  sound = SILENT_SOUND,
  onReadWall,
}: HallwayProps) {
  // The hallway drone, from mount to unmount (the cleanup is the loop's stop function).
  useEffect(() => sound.startLoop("hallway"), [sound]);

  const { halfWidth, height, nearZ, farZ } = HALLWAY_LAYOUT;
  const width = halfWidth * 2;
  const length = nearZ - farZ;
  const midZ = (nearZ + farZ) / 2;
  const upperH = height - WAINSCOT_H;
  const shadows = quality === "High";

  const floor = usePbrMaterial("old_wood_floor", tileRepeat("old_wood_floor", width, length, 0.6), {
    color: "#8f7f6e",
    roughness: 0.9,
  });
  const runner = usePbrMaterial("dirty_carpet", tileRepeat("dirty_carpet", RUNNER.width, length - RUNNER.inset * 2, 1.4), {
    color: "#7a4a44",
    roughness: 1,
  });
  const sideWallpaper = usePbrMaterial("decrepit_wallpaper", tileRepeat("decrepit_wallpaper", length, upperH, 0.8), {
    color: "#a89a8a",
    roughness: 1,
  });
  const endWallpaper = usePbrMaterial("decrepit_wallpaper", tileRepeat("decrepit_wallpaper", width, upperH, 0.8), {
    color: "#a89a8a",
    roughness: 1,
  });
  const sideWainscot = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", length, WAINSCOT_H, 0.6), {
    color: "#6d5848",
    roughness: 0.9,
  });
  const endWainscot = usePbrMaterial("dark_wooden_planks", tileRepeat("dark_wooden_planks", width, WAINSCOT_H, 0.6), {
    color: "#6d5848",
    roughness: 0.9,
  });
  const trim = usePbrMaterial("dark_wooden_planks", [length / 2, 0.08], { color: "#4a3a2f", roughness: 0.85 });
  const ceiling = usePbrMaterial("damaged_plaster", tileRepeat("damaged_plaster", width, length), {
    color: "#5d564d",
    roughness: 1,
  });
  const beamWood = usePbrMaterial("dark_wooden_planks", [width / 2, 0.15], { color: "#3e3129", roughness: 0.9 });

  const slots = hallwayDoorSlots(level.rooms.length);
  const wallClauses = assignWallPlaces(level.hallwayFindings, hallwayWallPlaces());
  const following = followingGhostRooms(state.choices, level.rooms.length);
  const ghostSpots = followingGhostSpots(following.length);
  const sconces = hallwaySconces();

  return (
    <group name="hallway">
      <ambientLight color={AMBIENT_COLOUR} intensity={AMBIENT_INTENSITY} />
      <pointLight
        color={CLOCK_GLOW_COLOUR}
        intensity={CLOCK_GLOW_INTENSITY}
        distance={3.5}
        decay={2}
        position={[0.2, height - 0.4, farZ + 1.2]}
      />

      {/* Floor planks and the worn runner */}
      <mesh name="hallway-floor" rotation={[-HALF_PI, 0, 0]} position={[0, 0, midZ]} material={floor} receiveShadow>
        <planeGeometry args={[width, length]} />
      </mesh>
      <mesh name="hallway-runner" position={[0, 0.006, midZ]} material={runner} receiveShadow>
        <boxGeometry args={[RUNNER.width, 0.012, length - RUNNER.inset * 2]} />
      </mesh>

      {/* Plaster ceiling and its beams */}
      <mesh name="hallway-ceiling" position={[0, height, midZ]} rotation={[HALF_PI, 0, 0]} material={ceiling}>
        <planeGeometry args={[width, length]} />
      </mesh>
      {BEAM_ZS.map((z) => (
        <mesh key={z} position={[0, height - BEAM.depth / 2, z]} material={beamWood} castShadow={shadows} receiveShadow>
          <boxGeometry args={[width, BEAM.depth, BEAM.width]} />
        </mesh>
      ))}

      {/* Side walls: wallpaper above, wainscot below, chair rail, baseboard and cornice */}
      {([-1, 1] as const).map((side) => (
        <group key={side} name={side < 0 ? "hallway-wall-left" : "hallway-wall-right"}>
          <mesh
            position={[side * halfWidth, WAINSCOT_H + upperH / 2, midZ]}
            rotation={[0, -side * HALF_PI, 0]}
            material={sideWallpaper}
            receiveShadow
          >
            <planeGeometry args={[length, upperH]} />
          </mesh>
          <mesh
            position={[side * (halfWidth - WAINSCOT_PROUD), WAINSCOT_H / 2, midZ]}
            rotation={[0, -side * HALF_PI, 0]}
            material={sideWainscot}
            receiveShadow
          >
            <planeGeometry args={[length, WAINSCOT_H]} />
          </mesh>
          <WallTrim side={side} z={midZ} length={length} material={trim} />
        </group>
      ))}

      {/* Far end wall (faces +z) and the wall behind the player (faces -z) */}
      {(
        [
          ["hallway-wall-end", farZ, 0],
          ["hallway-wall-near", nearZ, Math.PI],
        ] as const
      ).map(([name, z, yaw]) => {
        const out = yaw === 0 ? 1 : -1;
        return (
          <group key={name} name={name}>
            <mesh position={[0, WAINSCOT_H + upperH / 2, z]} rotation={[0, yaw, 0]} material={endWallpaper} receiveShadow>
              <planeGeometry args={[width, upperH]} />
            </mesh>
            <mesh
              position={[0, WAINSCOT_H / 2, z + out * WAINSCOT_PROUD]}
              rotation={[0, yaw, 0]}
              material={endWainscot}
              receiveShadow
            >
              <planeGeometry args={[width, WAINSCOT_H]} />
            </mesh>
            <mesh position={[0, WAINSCOT_H, z + out * (CHAIR_RAIL.depth / 2)]} material={trim}>
              <boxGeometry args={[width, CHAIR_RAIL.height, CHAIR_RAIL.depth]} />
            </mesh>
            <mesh position={[0, BASEBOARD.height / 2, z + out * (BASEBOARD.depth / 2)]} material={trim}>
              <boxGeometry args={[width, BASEBOARD.height, BASEBOARD.depth]} />
            </mesh>
          </group>
        );
      })}

      <GrandfatherClock shadows={shadows} />

      {sconces.map((s, i) => (
        <Sconce key={`${s.side}-${s.position[2]}`} sconce={s} index={i} steady={reducedScares || reducedMotion} />
      ))}

      {/* One door per room, in level.rooms order (8.1, 8.3, 8.4) */}
      {slots.map((slot, roomIndex) => {
        const room: RoomPlan | undefined = level.rooms[roomIndex];
        if (!room) return null;
        return (
          <Door
            key={`${roomIndex}-${room.monsterType}`}
            roomIndex={roomIndex}
            monsterType={room.monsterType}
            severity={room.bossFinding.severity}
            open={isDoorOpen(state.roomStatus[roomIndex])}
            hingeSide={slot.hingeSide}
            position={[...slot.position]}
            rotation={[...slot.rotation]}
            reducedMotion={reducedMotion}
            dispatch={dispatch}
          />
        );
      })}

      {/* Hallway wall clauses, in order; the last place carries the overflow note (8.5, 15.5, 15.6) */}
      {wallClauses.map(({ place, finding, note }, i) => (
        <ClausePlane
          key={`${i}-${finding.startIndex}-${finding.endIndex}`}
          name={`hallway-clause-${i}`}
          text={finding.quote}
          monsterType={finding.monsterType}
          severity={finding.severity}
          isEasterEgg={finding.monsterType === "easter-egg"}
          style="wall"
          width={place.width}
          height={place.height}
          note={note}
          position={[...place.position]}
          rotation={[...place.rotation]}
          onActivate={onReadWall ? () => onReadWall(i) : undefined}
        />
      ))}

      {/* Following_Ghosts at the player's shoulders (8.6) */}
      {following.map((roomIndex, i) => {
        const room = level.rooms[roomIndex];
        const spot = ghostSpots[i];
        if (!room || !spot) return null;
        return (
          <FollowingGhost
            key={roomIndex}
            room={room}
            position={[...spot.position]}
            yaw={spot.yaw}
            reducedScares={reducedScares}
            reducedMotion={reducedMotion}
            quality={quality}
          />
        );
      })}
    </group>
  );
}

/** Chair rail, baseboard and cornice along one side wall. */
function WallTrim({ side, z, length, material }: { side: -1 | 1; z: number; length: number; material: MeshStandardMaterial }) {
  const { halfWidth, height } = HALLWAY_LAYOUT;
  const at = (depth: number) => side * (halfWidth - depth / 2);
  return (
    <>
      <mesh position={[at(CHAIR_RAIL.depth), WAINSCOT_H, z]} material={material} receiveShadow>
        <boxGeometry args={[CHAIR_RAIL.depth, CHAIR_RAIL.height, length]} />
      </mesh>
      <mesh position={[at(BASEBOARD.depth), BASEBOARD.height / 2, z]} material={material} receiveShadow>
        <boxGeometry args={[BASEBOARD.depth, BASEBOARD.height, length]} />
      </mesh>
      <mesh position={[at(CORNICE.depth), height - CORNICE.height / 2, z]} material={material} receiveShadow>
        <boxGeometry args={[CORNICE.depth, CORNICE.height, length]} />
      </mesh>
    </>
  );
}

/**
 * The model's own hands show about 10:37 (from their geometry: the hour hand
 * points 313° clockwise from 12, the minute hand 223°). The clock faces +z,
 * so a negative z rotation turns a hand clockwise.
 */
const HOUR_HAND_BASE_DEG = 313;
const MINUTE_HAND_BASE_DEG = 223;

/** Stops the clock at 3:07: the hour hand just past three, the minute hand at seven minutes. */
function stopClock(root: Object3D): void {
  const turn = (hand: Object3D | undefined, baseDeg: number, wantDeg: number) => {
    if (hand) hand.rotation.z = -((wantDeg - baseDeg) * Math.PI) / 180;
  };
  turn(root.getObjectByName("vintage_grandfather_clock_01_HourHand"), HOUR_HAND_BASE_DEG, ((3 + 7 / 60) / 12) * 360);
  turn(root.getObjectByName("vintage_grandfather_clock_01_MinuteHand"), MINUTE_HAND_BASE_DEG, (7 / 60) * 360);
}

function GrandfatherClock({ shadows }: { shadows: boolean }) {
  const clock = useManorModel("vintage_grandfather_clock_01", { castShadow: shadows, prepare: stopClock });
  return <primitive object={clock} name="hallway-clock" position={[...HALLWAY_CLOCK_POSITION]} />;
}

/** A sconce's own copy of the bulb material, made emissive so it can flicker. */
function lightBulb(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    if (!o.material.name.endsWith("_bulb")) return;
    const bulb = o.material.clone();
    bulb.emissive.set(SCONCE_COLOUR);
    bulb.emissiveIntensity = BULB_EMISSIVE;
    bulb.name = "sconce-bulb-lit";
    o.material = bulb;
  });
}

function Sconce({ sconce, index, steady }: { sconce: HallwaySconce; index: number; steady: boolean }) {
  const model = useManorModel("industrial_wall_sconce", { castShadow: false, prepare: lightBulb });
  const lightRef = useRef<PointLight>(null);
  const timeRef = useRef(0);
  const bulbRef = useRef<MeshStandardMaterial | null>(null);
  useEffect(() => {
    let found: MeshStandardMaterial | null = null;
    model.traverse((o) => {
      if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.name === "sconce-bulb-lit") {
        found = o.material;
      }
    });
    bulbRef.current = found;
  }, [model]);

  useFrame((_, delta) => {
    if (!steady) timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const k = steady ? 1 : sconceFlicker(timeRef.current, index);
    if (lightRef.current) lightRef.current.intensity = SCONCE_INTENSITY * k;
    if (bulbRef.current) bulbRef.current.emissiveIntensity = BULB_EMISSIVE * k;
  });

  const [x, y, z] = sconce.position;
  const out = sconce.side === "left" ? 1 : -1;
  return (
    <group name={`hallway-sconce-${index}`}>
      <primitive object={model} position={[x, y, z]} rotation={[0, sconce.yaw, 0]} />
      <pointLight
        ref={lightRef}
        color={SCONCE_COLOUR}
        intensity={SCONCE_INTENSITY}
        distance={SCONCE_DISTANCE}
        decay={2}
        position={[x + out * SCONCE_LIGHT_OUT, y + 0.1, z]}
      />
    </group>
  );
}

interface FollowingGhostProps {
  room: RoomPlan;
  position: [number, number, number];
  yaw: number;
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
}

/**
 * A let-be Boss_Ghost trailing the player: a small, lightweight veiled wraith
 * (WraithSilhouette, a few hundred triangles, no particles) in its muted
 * monster colour. Its drift and sway stop under reduced motion, and a
 * Killer's pulse stops with them.
 */
function FollowingGhost({ room, position, yaw, reducedScares, reducedMotion, quality }: FollowingGhostProps) {
  const severity = room.bossFinding.severity;
  const ctx = useMemo(
    () => buildCostumeContext({ monsterType: room.monsterType, severity, reducedScares, reducedMotion, quality }),
    [room.monsterType, severity, reducedScares, reducedMotion, quality],
  );
  return (
    <group
      name={`following-ghost-${room.monsterType}`}
      position={position}
      rotation={[0, yaw, 0]}
      scale={FOLLOWING_GHOST_SCALE}
    >
      <WraithSilhouette colour={ctx.colour} glow={ctx.glow} pulsing={ctx.pulsing} reducedMotion={reducedMotion} />
    </group>
  );
}
