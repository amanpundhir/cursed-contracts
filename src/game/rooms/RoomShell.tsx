"use client";

// RoomShell: the one shared room layout every Room is drawn in
// (Requirements 10.5, 12.1–12.3, 14.3, 15.1, 15.5), dressed in real CC0 PBR
// materials (effects/manorAssets.ts) to match the Pass A corridor.
//
// The shell owns the entrance, floor, walls, ceiling, the boss parchment and
// every wall-clause plane. A costume fills its slots: the shell mounts the
// costume's Props and Lighting here, as siblings in room space, and dresses
// the room in the costume's `surfaces` (floor, walls, optional wainscot,
// ceiling, optional beams, trim): old_wood_floor and decrepit_wallpaper over
// dark oak for a dining hall, damaged_plaster and brick for a cellar, stone
// for a crypt, and so on. GhostFeature is NOT mounted here: the Ghost
// (src/game/ghost/) mounts it inside its own group.
//
// The ghost / encounter goes in `children`, which the shell places in a group
// at layout.ghostSpot. The shell never moves the ghost beyond that.
//
// Wall clauses are weathered parchment notices (ClausePlane, style "wall"),
// lit by the scene and kept out of the bloom; the boss parchment ignores
// light and tone mapping (ClausePlane, style "parchment") so its ink keeps
// 4.5:1 (tests/unit/game/toneMapping.test.ts).
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance in
// the wall at z = +depth/2 (the player looks towards -z), back wall at
// z = -depth/2, side walls at x = ±width/2.
//
// The texture sets suspend while they load (the Scene's <Suspense> holds the
// Scene_Ready_Signal). Geometry is declarative JSX (R3F disposes it); each
// surface material comes from usePbrMaterial, which disposes its own.

import { useEffect, type ReactNode } from "react";
import type { RoomPlan } from "@/lib/types";
import { TEXTURE_TILE_METRES } from "@/game/effects/assetIds";
import { usePbrMaterial } from "@/game/effects/manorAssets";
import ClausePlane from "@/game/text/ClausePlane";
import type { RoomCostume, RoomCostumeContext, RoomSurface } from "@/game/rooms/costume";
import { PARCHMENT_SIZE, WAINSCOT_HEIGHT } from "@/game/rooms/roomGeometry";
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
const FRAME_THICKNESS = 0.16;
const FRAME_DEPTH = 0.2;

const WAINSCOT_PROUD = 0.022;
const RAIL = { height: 0.06, depth: 0.05 } as const;
const SKIRTING = { height: 0.16, depth: 0.03 } as const;
/** Ceiling beams across the room, every this many metres. */
const BEAM_PITCH = 2.4;
const BEAM = { width: 0.22, depth: 0.24 } as const;

/** Faint base light so the room is never pitch black; the flashlight and the costume's lights do the real work. */
const BASE_AMBIENT_COLOUR = "#7d86a8";
const BASE_AMBIENT_INTENSITY = 0.05;

const HALF_PI = Math.PI / 2;

/** How often a surface's texture repeats over a w × h metre face. */
function surfaceRepeat(surface: RoomSurface, w: number, h: number): [number, number] {
  const tile = surface.tileMetres ?? TEXTURE_TILE_METRES[surface.texture];
  return [Math.max(0.05, w / tile), Math.max(0.05, h / tile)];
}

/** A PBR material for one surface, tiled for a w × h metre face. Suspends while its textures load. */
function useSurface(surface: RoomSurface, w: number, h: number) {
  return usePbrMaterial(surface.texture, surfaceRepeat(surface, w, h), {
    color: surface.tint,
    roughness: surface.roughness ?? 1,
  });
}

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

  const { layout } = ctx;
  const { width, depth, height } = layout;
  const halfD = depth / 2;

  const { Props, Lighting, surfaces } = costume;
  const wallClauses = assignWallPlaces(room.wallFindings, roomWallPlaces(layout));
  const boss = room.bossFinding;

  const floor = useSurface(surfaces.floor, width, depth);
  const ceiling = useSurface(surfaces.ceiling, width, depth);

  return (
    <group name={`room-${room.monsterType}`}>
      <ambientLight color={BASE_AMBIENT_COLOUR} intensity={BASE_AMBIENT_INTENSITY} />

      <mesh name="room-floor" rotation={[-HALF_PI, 0, 0]} material={floor} receiveShadow>
        <planeGeometry args={[width, depth]} />
      </mesh>
      <mesh name="room-ceiling" position={[0, height, 0]} rotation={[HALF_PI, 0, 0]} material={ceiling}>
        <planeGeometry args={[width, depth]} />
      </mesh>
      {surfaces.beams && <Beams surface={surfaces.beams} width={width} depth={depth} height={height} />}

      {/* The four walls, each facing into the room */}
      <Wall name="room-wall-back" costume={costume} length={width} height={height} position={[0, 0, -halfD]} yaw={0} />
      <Wall name="room-wall-left" costume={costume} length={depth} height={height} position={[-width / 2, 0, 0]} yaw={HALF_PI} />
      <Wall name="room-wall-right" costume={costume} length={depth} height={height} position={[width / 2, 0, 0]} yaw={-HALF_PI} />
      <EntranceWall costume={costume} width={width} height={height} z={halfD} />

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
          width={PARCHMENT_SIZE.width}
          height={PARCHMENT_SIZE.height}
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

interface WallProps {
  name: string;
  costume: RoomCostume;
  /** Length along the wall, in metres. */
  length: number;
  height: number;
  /** Foot of the wall's centre line. */
  position: [number, number, number];
  /** Yaw that turns the wall's +z face into the room. */
  yaw: number;
}

/**
 * One wall in the wall-local frame (x along the wall, +z into the room): the
 * wall texture, and a wainscot with a rail when the costume has one, then a
 * skirting board.
 */
function Wall({ name, costume, length, height, position, yaw }: WallProps) {
  const { wall: wallSurface, wainscot, trim } = costume.surfaces;
  const upperH = wainscot ? height - WAINSCOT_HEIGHT : height;
  const upperY = wainscot ? WAINSCOT_HEIGHT + upperH / 2 : height / 2;
  const wall = useSurface(wallSurface, length, upperH);
  const trimMat = useSurface(trim, length, 0.2);
  return (
    <group name={name} position={position} rotation={[0, yaw, 0]}>
      <mesh position={[0, upperY, 0]} material={wall} receiveShadow>
        <planeGeometry args={[length, upperH]} />
      </mesh>
      {wainscot && <Wainscot surface={wainscot} length={length} />}
      {wainscot && (
        <mesh position={[0, WAINSCOT_HEIGHT, RAIL.depth / 2]} material={trimMat} receiveShadow>
          <boxGeometry args={[length, RAIL.height, RAIL.depth]} />
        </mesh>
      )}
      <mesh position={[0, SKIRTING.height / 2, SKIRTING.depth / 2]} material={trimMat} receiveShadow>
        <boxGeometry args={[length, SKIRTING.height, SKIRTING.depth]} />
      </mesh>
    </group>
  );
}

function Wainscot({ surface, length }: { surface: RoomSurface; length: number }) {
  const mat = useSurface(surface, length, WAINSCOT_HEIGHT);
  return (
    <mesh position={[0, WAINSCOT_HEIGHT / 2, WAINSCOT_PROUD]} material={mat} receiveShadow>
      <planeGeometry args={[length, WAINSCOT_HEIGHT]} />
    </mesh>
  );
}

/** The entrance wall at +z (facing -z) with the doorway the player came in by: a heavy frame and darkness beyond. */
function EntranceWall({ costume, width, height, z }: { costume: RoomCostume; width: number; height: number; z: number }) {
  const sidePanelWidth = (width - DOOR_WIDTH) / 2;
  const sidePanelX = DOOR_WIDTH / 2 + sidePanelWidth / 2;
  const lintelHeight = height - DOOR_HEIGHT;
  const jambX = DOOR_WIDTH / 2 + FRAME_THICKNESS / 2;
  const { wall: wallSurface, trim } = costume.surfaces;
  const side = useSurface(wallSurface, sidePanelWidth, height);
  const lintel = useSurface(wallSurface, DOOR_WIDTH, lintelHeight);
  const frame = useSurface(trim, 0.3, DOOR_HEIGHT);
  return (
    <group name="room-entrance" position={[0, 0, z]} rotation={[0, Math.PI, 0]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * sidePanelX, height / 2, 0]} material={side} receiveShadow>
          <planeGeometry args={[sidePanelWidth, height]} />
        </mesh>
      ))}
      <mesh position={[0, DOOR_HEIGHT + lintelHeight / 2, 0]} material={lintel} receiveShadow>
        <planeGeometry args={[DOOR_WIDTH, lintelHeight]} />
      </mesh>
      {/* The corridor beyond is unlit from in here: a black void in the doorway */}
      <mesh position={[0, DOOR_HEIGHT / 2, -0.25]}>
        <planeGeometry args={[DOOR_WIDTH, DOOR_HEIGHT]} />
        <meshBasicMaterial color="#000000" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * jambX, DOOR_HEIGHT / 2, FRAME_DEPTH / 2]} material={frame} castShadow receiveShadow>
          <boxGeometry args={[FRAME_THICKNESS, DOOR_HEIGHT, FRAME_DEPTH]} />
        </mesh>
      ))}
      <mesh position={[0, DOOR_HEIGHT + FRAME_THICKNESS / 2, FRAME_DEPTH / 2]} material={frame} castShadow receiveShadow>
        <boxGeometry args={[DOOR_WIDTH + FRAME_THICKNESS * 2, FRAME_THICKNESS, FRAME_DEPTH]} />
      </mesh>
    </group>
  );
}

/** Dark beams across the ceiling. */
function Beams({ surface, width, depth, height }: { surface: RoomSurface; width: number; depth: number; height: number }) {
  const mat = useSurface(surface, width, BEAM.depth);
  const count = Math.floor(depth / BEAM_PITCH);
  const zs = Array.from({ length: count }, (_, i) => -depth / 2 + BEAM_PITCH * (i + 0.5) + (depth - count * BEAM_PITCH) / 2);
  return (
    <group name="room-beams">
      {zs.map((z) => (
        <mesh key={z} position={[0, height - BEAM.depth / 2, z]} material={mat} receiveShadow>
          <boxGeometry args={[width, BEAM.depth, BEAM.width]} />
        </mesh>
      ))}
    </group>
  );
}
