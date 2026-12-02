"use client";

// Hallway: the dark corridor between the rooms of Fine Print Manor
// (Requirements 8.1, 8.3–8.6, 10.5, 15.2, 15.5, 15.6, 20.5).
//
// - One Door per entry of level.rooms, in level.rooms order, alternating left
//   and right wall from near to far (hallwayPlaces.ts). Each door glows in its
//   room's Monster_Colour with its boss's Severity_Glow while the room waits,
//   and is shut and dark once the room is finished or skipped.
// - level.hallwayFindings scrawled on the walls between the doors through
//   ClausePlane (style "wall"), in order; the last wall place carries the
//   "+k more in Read the walls" note when they do not all fit. Easter eggs get
//   the 😉 Wink_Marker (ClausePlane draws it for monsterType "easter-egg").
// - Each Following_Ghost (a boss the player let be in this run) hovers at the
//   player's shoulders, low in the corners of the view, small and translucent
//   in its colour (see followingGhostSpots for why not literally behind the lens).
//
// Frame: the "hallway" space (see hallwayPlaces.ts). The camera stands at
// (0, 1.6, 3) looking towards -z. Lighting is low on purpose: a faint ambient
// light, one dim cold lamp halfway down, and the coloured spill from each
// waiting door. The flashlight (effects/Flashlight) makes the wall text stand out.
//
// Geometry and materials are declarative JSX, so R3F disposes them when the
// hallway unmounts (the Scene keys it). ClausePlane and the door plaques
// dispose their own CanvasTextures.

import { useEffect, useMemo, type Dispatch } from "react";
import type { LevelDescription, RoomPlan } from "@/lib/types";
import Ghost from "@/game/ghost/Ghost";
import type { Quality } from "@/game/rooms/costume";
import { buildCostumeContext, costumeFor } from "@/game/rooms/costumes";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";
import ClausePlane from "@/game/text/ClausePlane";
import Door from "@/game/hallway/Door";
import {
  FOLLOWING_GHOST_SCALE,
  HALLWAY_LAYOUT,
  assignWallPlaces,
  followingGhostRooms,
  followingGhostSpots,
  hallwayDoorSlots,
  hallwayWallPlaces,
  isDoorOpen,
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
}

const WALL_COLOUR = "#3d3646";
const FLOOR_COLOUR = "#241e26";
const CEILING_COLOUR = "#1a161e";
const RUNNER_COLOUR = "#4a1a20";
const SKIRTING_COLOUR = "#221a20";

/**
 * Faint base light: the corridor's shape and the shut doors still read in the
 * fog, while the walls stay dark enough that the flashlight beam is clearly
 * brighter and the wall clauses are read by its light (task 9.5 lowered it
 * from 0.6).
 */
const AMBIENT_COLOUR = "#9a94b8";
const AMBIENT_INTENSITY = 0.2;
/** One dim cold lamp halfway down the corridor (task 9.5 lowered it from 3.5). */
const LAMP_COLOUR = "#8f9cc4";
const LAMP_INTENSITY = 2.5;
const LAMP_POSITION: [number, number, number] = [0, HALLWAY_LAYOUT.height - 0.3, -2.4];

const HALF_PI = Math.PI / 2;

export default function Hallway({
  level,
  state,
  reducedScares,
  reducedMotion,
  quality,
  dispatch,
  sound = SILENT_SOUND,
}: HallwayProps) {
  // The hallway drone, from mount to unmount (the cleanup is the loop's stop function).
  useEffect(() => sound.startLoop("hallway"), [sound]);

  const { halfWidth, height, nearZ, farZ } = HALLWAY_LAYOUT;
  const width = halfWidth * 2;
  const length = nearZ - farZ;
  const midZ = (nearZ + farZ) / 2;
  const shadows = quality === "High";

  const slots = hallwayDoorSlots(level.rooms.length);
  const wallClauses = assignWallPlaces(level.hallwayFindings, hallwayWallPlaces());
  const following = followingGhostRooms(state.choices, level.rooms.length);
  const ghostSpots = followingGhostSpots(following.length);

  return (
    <group name="hallway">
      <ambientLight color={AMBIENT_COLOUR} intensity={AMBIENT_INTENSITY} />
      <pointLight color={LAMP_COLOUR} intensity={LAMP_INTENSITY} distance={9} decay={2} position={LAMP_POSITION} />

      {/* Floor, with a long worn runner down the middle */}
      <mesh name="hallway-floor" rotation={[-HALF_PI, 0, 0]} position={[0, 0, midZ]} receiveShadow={shadows}>
        <planeGeometry args={[width, length]} />
        <meshStandardMaterial color={FLOOR_COLOUR} roughness={0.95} metalness={0} />
      </mesh>
      <mesh name="hallway-runner" rotation={[-HALF_PI, 0, 0]} position={[0, 0.004, midZ - 0.3]}>
        <planeGeometry args={[1.3, length - 1.2]} />
        <meshStandardMaterial color={RUNNER_COLOUR} roughness={1} metalness={0} />
      </mesh>

      {/* Ceiling (faces down) */}
      <mesh name="hallway-ceiling" position={[0, height, midZ]} rotation={[HALF_PI, 0, 0]}>
        <planeGeometry args={[width, length]} />
        <meshStandardMaterial color={CEILING_COLOUR} roughness={1} metalness={0} />
      </mesh>

      {/* Side walls (face into the corridor) with a dark skirting board */}
      {([-1, 1] as const).map((side) => (
        <group key={side}>
          <mesh
            name={side < 0 ? "hallway-wall-left" : "hallway-wall-right"}
            position={[side * halfWidth, height / 2, midZ]}
            rotation={[0, -side * HALF_PI, 0]}
            receiveShadow={shadows}
          >
            <planeGeometry args={[length, height]} />
            <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
          </mesh>
          <mesh position={[side * (halfWidth - 0.015), 0.07, midZ]}>
            <boxGeometry args={[0.03, 0.14, length]} />
            <meshStandardMaterial color={SKIRTING_COLOUR} roughness={0.9} metalness={0} />
          </mesh>
        </group>
      ))}

      {/* Far end wall (faces +z) and the wall behind the player (faces -z) */}
      <mesh name="hallway-wall-end" position={[0, height / 2, farZ]} receiveShadow={shadows}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
      </mesh>
      <mesh name="hallway-wall-near" position={[0, height / 2, nearZ]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
      </mesh>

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

interface FollowingGhostProps {
  room: RoomPlan;
  position: [number, number, number];
  yaw: number;
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
}

/**
 * A let-be Boss_Ghost, small and translucent, floating steadily. The Ghost's
 * "choosing" phase is its plain visible pose (no rise, no fade); its idle bob
 * and sway stop under reduced motion, and a Killer's pulse stops with them.
 */
function FollowingGhost({ room, position, yaw, reducedScares, reducedMotion, quality }: FollowingGhostProps) {
  const severity = room.bossFinding.severity;
  const ctx = useMemo(
    () => buildCostumeContext({ monsterType: room.monsterType, severity, reducedScares, reducedMotion, quality }),
    [room.monsterType, severity, reducedScares, reducedMotion, quality],
  );
  const { GhostFeature } = costumeFor(room.monsterType);
  return (
    <group
      name={`following-ghost-${room.monsterType}`}
      position={position}
      rotation={[0, yaw, 0]}
      scale={FOLLOWING_GHOST_SCALE}
    >
      <Ghost ctx={ctx} Feature={GhostFeature} phase="choosing" phaseDurationSec={0} />
    </group>
  );
}
