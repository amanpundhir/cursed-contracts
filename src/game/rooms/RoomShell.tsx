"use client";

// RoomShell: the one shared room layout every Room is drawn in
// (Requirements 10.5, 12.1–12.3, 14.3, 15.1, 15.5).
//
// The shell owns the entrance, floor, walls, ceiling, the ghost-rise spot, the
// boss parchment and every wall-clause plane. A costume only fills its slots:
// the shell mounts the costume's Props and Lighting here, as siblings in room
// space. GhostFeature is NOT mounted here: the Ghost (src/game/ghost/) mounts
// it inside its own group, so the feature rises, floats and fades with it.
//
// The ghost / encounter goes in `children`, which the shell places in a group
// at layout.ghostSpot. The shell never moves the ghost beyond that.
//
// Geometry and materials are declarative JSX only, so R3F disposes them when
// the room unmounts. ClausePlane disposes its own canvas texture.
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance in
// the wall at z = +depth/2 (the player looks towards -z), back wall at
// z = -depth/2, side walls at x = ±width/2. The shell reads its sizes from
// ctx.layout (always ROOM_LAYOUT, via buildCostumeContext), so the shell and
// the costume place things in the same room.

import { useEffect, type ReactNode } from "react";
import type { RoomPlan } from "@/lib/types";
import ClausePlane from "@/game/text/ClausePlane";
import type { RoomCostume, RoomCostumeContext } from "@/game/rooms/costume";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";
import { assignWallPlaces, roomWallPlaces } from "@/game/rooms/wallPlaces";

export { ROOM_WALL_PLACE_COUNT, assignWallPlaces, roomWallPlaces } from "@/game/rooms/wallPlaces";

export interface RoomShellProps {
  /** The room being drawn: its monster type, boss finding and wall findings. */
  room: RoomPlan;
  /** The one costume for room.monsterType (costumeFor(room.monsterType)). */
  costume: RoomCostume;
  /** buildCostumeContext(...) for this room; comfort settings are read live from it. */
  ctx: RoomCostumeContext;
  /** True once the Boss_Ghost has risen: shows bossFinding.quote on the parchment (Requirement 14.3). */
  showParchment: boolean;
  /** The ghost / encounter, placed at layout.ghostSpot. */
  children?: ReactNode;
  /** Plays costume.ambientDrone while the room is mounted (task 11.3). Default: silent. */
  sound?: GameSound;
  /** Called with the wall-place index when the player activates a wall clause. */
  onReadWall?: (index: number) => void;
}

/** Entrance doorway opening, in metres. */
const DOOR_WIDTH = 1.4;
const DOOR_HEIGHT = 2.4;
const FRAME_THICKNESS = 0.12;
const FRAME_DEPTH = 0.22;

/** Boss parchment size, in metres. */
const PARCHMENT_WIDTH = 1.5;
const PARCHMENT_HEIGHT = 0.95;

/** Faint base light so the room is never pitch black; the flashlight (task 9) does the real work. */
const BASE_AMBIENT_COLOUR = "#9a94b8";
const BASE_AMBIENT_INTENSITY = 0.18;

/** Dark, matte surfaces: costume Lighting gives them their colour. */
const WALL_COLOUR = "#2a2530";
const FLOOR_COLOUR = "#1c1719";
const CEILING_COLOUR = "#141217";
const FRAME_COLOUR = "#2b1d15";
const DAIS_COLOUR = "#221e24";
/** Emissive tint of the ghost-rise dais, per unit of severity glow. */
const DAIS_EMISSIVE_PER_GLOW = 0.05;

const HALF_PI = Math.PI / 2;

export default function RoomShell({
  room,
  costume,
  ctx,
  showParchment,
  children,
  sound = SILENT_SOUND,
  onReadWall,
}: RoomShellProps) {
  // The costume's drone, from mount to unmount (the cleanup is the loop's stop function).
  const drone = costume.ambientDrone;
  useEffect(() => sound.startLoop(drone), [sound, drone]);

  const { layout, quality } = ctx;
  const { width, depth, height } = layout;
  const halfW = width / 2;
  const halfD = depth / 2;
  const shadows = quality === "High";

  const { Props, Lighting } = costume;
  const wallClauses = assignWallPlaces(room.wallFindings, roomWallPlaces(layout));
  const boss = room.bossFinding;

  // Entrance wall: two side panels and a lintel around the doorway.
  const sidePanelWidth = (width - DOOR_WIDTH) / 2;
  const sidePanelX = DOOR_WIDTH / 2 + sidePanelWidth / 2;
  const lintelHeight = height - DOOR_HEIGHT;
  const jambX = DOOR_WIDTH / 2 + FRAME_THICKNESS / 2;

  return (
    <group name={`room-${room.monsterType}`}>
      <ambientLight color={BASE_AMBIENT_COLOUR} intensity={BASE_AMBIENT_INTENSITY} />

      {/* Floor */}
      <mesh name="room-floor" rotation={[-HALF_PI, 0, 0]} receiveShadow={shadows}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color={FLOOR_COLOUR} roughness={0.95} metalness={0} />
      </mesh>

      {/* Ceiling (faces down) */}
      <mesh name="room-ceiling" position={[0, height, 0]} rotation={[HALF_PI, 0, 0]}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color={CEILING_COLOUR} roughness={1} metalness={0} />
      </mesh>

      {/* Back wall (faces +z) */}
      <mesh name="room-wall-back" position={[0, height / 2, -halfD]} receiveShadow={shadows}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
      </mesh>

      {/* Side walls (face into the room) */}
      <mesh
        name="room-wall-left"
        position={[-halfW, height / 2, 0]}
        rotation={[0, HALF_PI, 0]}
        receiveShadow={shadows}
      >
        <planeGeometry args={[depth, height]} />
        <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
      </mesh>
      <mesh
        name="room-wall-right"
        position={[halfW, height / 2, 0]}
        rotation={[0, -HALF_PI, 0]}
        receiveShadow={shadows}
      >
        <planeGeometry args={[depth, height]} />
        <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
      </mesh>

      {/* Entrance wall at +z (faces -z) with the doorway, seen from inside the room */}
      <group name="room-entrance" position={[0, 0, halfD]} rotation={[0, Math.PI, 0]}>
        <mesh position={[-sidePanelX, height / 2, 0]}>
          <planeGeometry args={[sidePanelWidth, height]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        <mesh position={[sidePanelX, height / 2, 0]}>
          <planeGeometry args={[sidePanelWidth, height]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        <mesh position={[0, DOOR_HEIGHT + lintelHeight / 2, 0]}>
          <planeGeometry args={[DOOR_WIDTH, lintelHeight]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        {/* Door frame: two jambs and a header */}
        <mesh position={[-jambX, DOOR_HEIGHT / 2, 0]}>
          <boxGeometry args={[FRAME_THICKNESS, DOOR_HEIGHT, FRAME_DEPTH]} />
          <meshStandardMaterial color={FRAME_COLOUR} roughness={0.8} metalness={0} />
        </mesh>
        <mesh position={[jambX, DOOR_HEIGHT / 2, 0]}>
          <boxGeometry args={[FRAME_THICKNESS, DOOR_HEIGHT, FRAME_DEPTH]} />
          <meshStandardMaterial color={FRAME_COLOUR} roughness={0.8} metalness={0} />
        </mesh>
        <mesh position={[0, DOOR_HEIGHT + FRAME_THICKNESS / 2, 0]}>
          <boxGeometry args={[DOOR_WIDTH + FRAME_THICKNESS * 2, FRAME_THICKNESS, FRAME_DEPTH]} />
          <meshStandardMaterial color={FRAME_COLOUR} roughness={0.8} metalness={0} />
        </mesh>
      </group>

      {/* Ghost-rise spot: a low stone dais, faintly tinted in the monster colour */}
      <mesh
        name="room-ghost-dais"
        position={[layout.ghostSpot[0], 0.03, layout.ghostSpot[2]]}
        receiveShadow={shadows}
      >
        <cylinderGeometry args={[layout.ghostClearRadius * 0.75, layout.ghostClearRadius * 0.8, 0.06, 24]} />
        <meshStandardMaterial
          color={DAIS_COLOUR}
          emissive={ctx.colour}
          emissiveIntensity={DAIS_EMISSIVE_PER_GLOW * ctx.glow}
          roughness={0.9}
          metalness={0}
        />
      </mesh>

      {/* Costume slots (Requirement 12.2, 12.3). GhostFeature is mounted by the Ghost. */}
      <Lighting {...ctx} />
      <Props {...ctx} />

      {/* Wall clauses, in wallFindings order; the last place carries the overflow note (15.1, 15.5) */}
      {wallClauses.map(({ place, finding, note }, i) => (
        <ClausePlane
          key={`${i}-${finding.startIndex}-${finding.endIndex}`}
          name={`wall-clause-${i}`}
          text={finding.quote}
          monsterType={finding.monsterType}
          severity={finding.severity}
          style="wall"
          width={place.width}
          height={place.height}
          note={note}
          position={[...place.position]}
          rotation={[...place.rotation]}
          onActivate={onReadWall ? () => onReadWall(i) : undefined}
        />
      ))}

      {/* Boss parchment: built on mount, shown once the ghost has risen (14.3) */}
      <group visible={showParchment}>
        <ClausePlane
          name="boss-parchment"
          text={boss.quote}
          monsterType={boss.monsterType}
          severity={boss.severity}
          style="parchment"
          width={PARCHMENT_WIDTH}
          height={PARCHMENT_HEIGHT}
          position={[...layout.parchmentSpot]}
        />
      </group>

      {/* Ghost / encounter slot */}
      <group name="room-ghost-spot" position={[...layout.ghostSpot]}>
        {children}
      </group>
    </group>
  );
}
