// Per-Beat atmosphere: the distance fog and whether the flashlight is on
// (Requirements 10.1, 10.2). Pure data and functions: no React, no Three.js.
//
// Fog is linear: nothing is fogged nearer than `near`, everything is the fog
// colour (the page background) beyond `far`. The numbers keep the important
// shapes readable from each viewpoint (see camera/viewpoints.ts):
//
// - Arrival / Exit (camera 4.5–6 m from the front door): the door and the
//   façade stay clear; the house edges fade a little. The moon and stars are
//   unfogged materials, so they read at any distance.
// - Hallway (camera at z 3): the nearest doors are about 3.5 m away (clear),
//   the farthest door slots about 8.5 m (fogFactor ≈ 0.4: dimmed, but its
//   glow still shows), and the end wall 10 m (≈ 0.55).
// - Room: from the encounter viewpoint the ghost's mouth is 3 m away (clear)
//   and the back wall about 5.4 m (≈ 0.08); from the doorway, where the glide
//   starts, the ghost is about 7.2 m away (≈ 0.26) and the back wall about
//   9.6 m (≈ 0.49).
// - Sunrise beats: no fog and no flashlight. The bedroom is small and lit by
//   its own pre-dawn / sunrise lights (sunrise/SunriseEnding.tsx); fog in the
//   page's night colour would grey out the sunrise.

import type { Beat } from "@/game/state/playthrough";

/** Near-black, slightly warm: the haunted house's background and fog colour. */
export const MANOR_NIGHT = "#050406";

export interface FogDistances {
  /** Distance in metres where the fog starts. */
  near: number;
  /** Distance in metres where everything is fog colour. */
  far: number;
}

const ENTRANCE_FOG: FogDistances = { near: 6, far: 16 };
const HALLWAY_FOG: FogDistances = { near: 4, far: 15 };
const ROOM_FOG: FogDistances = { near: 4.5, far: 15 };

/** The fog for each Beat; null = no fog. */
export const FOG_BY_BEAT: Readonly<Record<Beat, FogDistances | null>> = {
  arrival: ENTRANCE_FOG,
  hallway: HALLWAY_FOG,
  room: ROOM_FOG,
  exit: ENTRANCE_FOG,
  bedroomDim: null,
  bedroomLit: null,
  computer: null,
};

/** The distance fog for a Beat, or null when the Beat has none. */
export function fogFor(beat: Beat): FogDistances | null {
  return FOG_BY_BEAT[beat];
}

/**
 * How much of the fog colour covers a point `distance` metres away: 0 = clear,
 * 1 = fully fogged. The same linear ramp as THREE.Fog.
 */
export function fogFactor(fog: FogDistances, distance: number): number {
  if (!(fog.far > fog.near)) return distance >= fog.far ? 1 : 0;
  return Math.min(1, Math.max(0, (distance - fog.near) / (fog.far - fog.near)));
}

/** The haunted-house Beats: fog everywhere, and the player carries the flashlight. */
export function isHauntedHouseBeat(beat: Beat): boolean {
  return beat === "arrival" || beat === "hallway" || beat === "room" || beat === "exit";
}

/** The sunrise Beats (the bedroom): bedroomDim, bedroomLit and computer. */
export function isSunriseBeat(beat: Beat): boolean {
  return beat === "bedroomDim" || beat === "bedroomLit" || beat === "computer";
}

/** The flashlight is on in every haunted-house Beat, and off in the sunrise bedroom. */
export function hasFlashlight(beat: Beat): boolean {
  return isHauntedHouseBeat(beat);
}
