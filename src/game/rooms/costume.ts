// The frozen room costume contract (design "RoomShell and the RoomCostume
// contract", Requirements 12.2, 12.3).
//
// One RoomShell draws every room. A costume only fills four slots: decorative
// props, the lighting recipe, the ghost's symbolic feature and the ambient
// drone id. The shell owns the entrance, floor, walls, ceiling, the ghost-rise
// spot, the parchment and every wall-clause plane, so costumes can be built in
// parallel (tasks 10.1–10.4) without touching each other or the shell.
//
// Pure types only: no runtime code and no Three.js import, so HUD, state and
// sound code may import these types without pulling in the 3D chunk.
//
// Do not change this file from a costume task. If a costume seems to need more
// than the context below, stop and ask.
//
// PC-horror Pass B added two pure-data fields: `surfaces` (which CC0 PBR
// texture sets the shell dresses the room in) and `obstacles` (the props the
// player cannot walk through, camera/walk.ts).

import type { FC } from "react";
import type { RoomMonsterType, Severity } from "@/lib/types";
import type { HexColour } from "@/lib/theme";
import type { ManorTextureId } from "@/game/effects/assetIds";

/** Render quality chosen with the HUD toggle. Starts "High" every visit (Decision D4). */
export type Quality = "High" | "Low";

/**
 * Ambient sound recipe ids for the Sound_Engine: one per room monster type
 * (lower-case) plus the hallway drone. A room costume's id is always the
 * lower-case of its monster type, for example "Zombie" -> "zombie".
 */
export type DroneId = Lowercase<RoomMonsterType> | "hallway";

/** A point in the room's local frame, in metres: [x, y, z]. */
export type Vec3 = readonly [number, number, number];

/**
 * The shell's room geometry, in the room's local frame (metres).
 *
 * - The origin is the centre of the floor. +y is up.
 * - The entrance is in the wall at z = +depth/2; the player looks towards -z.
 * - The back wall is at z = -depth/2; side walls at x = ±width/2.
 *
 * Props must stay inside the room, keep `ghostClearRadius` (in x/z) free
 * around `ghostSpot`, keep the parchment free, and keep the wall-clause band
 * (`wallTextMinY`..`wallTextMaxY`, within `wallTextDepth` of the side and
 * back walls) clear so every clause stays readable.
 */
export interface RoomLayout {
  width: number;
  depth: number;
  height: number;
  /** Floor point where the Boss_Ghost rises. */
  ghostSpot: Vec3;
  /** Horizontal radius around ghostSpot that props must leave empty. */
  ghostClearRadius: number;
  /** Centre of the boss clause parchment plane. */
  parchmentSpot: Vec3;
  /** Lowest y of the wall-clause planes. */
  wallTextMinY: number;
  /** Highest y of the wall-clause planes. */
  wallTextMaxY: number;
  /** Depth in front of the side and back walls (inside the band) that props leave empty; the wall-clause planes sit inside it. */
  wallTextDepth: number;
}

/**
 * Everything a costume needs, handed to all three slot components by the
 * RoomShell. Comfort settings arrive as props, so a change in the HUD or the
 * session applies on the next render without restarting the run.
 */
export interface RoomCostumeContext {
  /** DARK_THEME.monsters[monsterType]: tint lights, props and the ghost feature with this. */
  colour: HexColour;
  /** Severity of the room's boss finding. */
  severity: Severity;
  /** severityGlow(severity): emissive strength for the ghost feature and glowing props. */
  glow: number;
  /**
   * True only when the glow should pulse at KILLER_PULSE_HZ: the boss is a
   * Killer AND reduced motion is off. When false, use a steady `glow`.
   */
  pulsing: boolean;
  /** Reduced_Scares: no sudden flashes, slams or jump movements. */
  reducedScares: boolean;
  /** prefers-reduced-motion: no idle or decorative motion (creaking door, moving eyes, shuffling words, drifting dust). */
  reducedMotion: boolean;
  /** "Low": fewer lights and particles, no shadows. */
  quality: Quality;
  /** The shell's room geometry, for placing props without covering shell-owned objects. */
  layout: RoomLayout;
}

/** One surface of the shell: a CC0 PBR texture set, a tint and its tile size. */
export interface RoomSurface {
  texture: ManorTextureId;
  /** Multiplies the diffuse map (a hex colour). */
  tint: string;
  /** Metres per texture tile; default is the set's real-world size. */
  tileMetres?: number;
  /** Multiplies the roughness map. Default 1. */
  roughness?: number;
}

/**
 * How the shell dresses the room. `wainscot` null: the wall texture runs from
 * the floor to the ceiling (stone or brick); otherwise a panel of that surface
 * runs up to WAINSCOT_HEIGHT with a rail on top. `beams` null: no ceiling beams.
 */
export interface RoomSurfaces {
  floor: RoomSurface;
  wall: RoomSurface;
  wainscot: RoomSurface | null;
  ceiling: RoomSurface;
  beams: RoomSurface | null;
  /** Door frame, rails and skirting. */
  trim: RoomSurface;
}

/**
 * A prop the player cannot walk through: an axis-aligned box on the floor
 * plane, in the room frame (metres). camera/walk.ts keeps the eye at least
 * BODY_RADIUS_M outside it. Leave walkways of 1.1 m or more between boxes
 * and walls, so the player can never be cornered.
 */
export interface WalkObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoomCostume {
  monsterType: RoomMonsterType;
  /** The PBR texture sets the shell uses for this room's floor, walls and ceiling. */
  surfaces: RoomSurfaces;
  /** Props the player cannot walk through (camera/walk.ts). */
  obstacles: readonly WalkObstacle[];
  /** Decorative prop meshes placed inside the shell (table, portraits, bandages…). */
  Props: FC<RoomCostumeContext>;
  /** Room lighting recipe (candlelight, cellar glow, moonlight…), colour-tinted. */
  Lighting: FC<RoomCostumeContext>;
  /**
   * The ghost's symbolic feature (fangs, reaching arms and shackles, watching
   * eyes, wraps and chains, a lupine crest). Mounted inside the wraith's group
   * at its local origin (ghost/shape.ts: GHOST_SHAPE and GHOST_OUTLINE give
   * the body), so the Ghost owns position, rise, float, dissolve and lunge.
   * Use `transparent` materials so the Ghost can fade the feature with the
   * body; keep it dark and subtle (horror-design.md, "Ghost visual rules").
   */
  GhostFeature: FC<RoomCostumeContext>;
  /** Ambient sound recipe id handed to the Sound_Engine when the room mounts. */
  ambientDrone: DroneId;
}
