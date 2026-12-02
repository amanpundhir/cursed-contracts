// The costume registry: RoomMonsterType -> RoomCostume (Requirement 12.2),
// plus the shared room layout and the builder for the context the shell hands
// to every costume slot.
//
// Each costume file exports exactly one costume. Tasks 10.1–10.4 edit only
// their own costume file, never this one.

import type { RoomMonsterType, Severity } from "@/lib/types";
import { DARK_THEME } from "@/lib/theme";
import { isPulsing, severityGlow } from "@/game/logic/severityGlow";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, WalkObstacle } from "@/game/rooms/costume";
import { vampireCostume } from "@/game/rooms/VampireRoom";
import { zombieCostume } from "@/game/rooms/ZombieRoom";
import { phantomCostume } from "@/game/rooms/PhantomRoom";
import { mummyCostume } from "@/game/rooms/MummyRoom";
import { werewolfCostume } from "@/game/rooms/WerewolfRoom";

/** One costume per room monster type. A missing or extra type is a compile error. */
export const COSTUMES = {
  Vampire: vampireCostume,
  Zombie: zombieCostume,
  Phantom: phantomCostume,
  Mummy: mummyCostume,
  Werewolf: werewolfCostume,
} as const satisfies Readonly<Record<RoomMonsterType, RoomCostume>>;

export function costumeFor(monsterType: RoomMonsterType): RoomCostume {
  return COSTUMES[monsterType];
}

/** The one room layout every costume is placed in (see RoomLayout for the frame). */
export const ROOM_LAYOUT: Readonly<RoomLayout> = {
  width: 8,
  depth: 10,
  height: 4,
  ghostSpot: [0, 0, -3],
  // The wraith's robe pools 0.66 m around it and trails 1.3 m behind.
  ghostClearRadius: 1.3,
  // To the right of the wraith, at eye level: the 1.4 × 0.9 m sheet spans
  // x 0.92–2.32 and y 1.17–2.07, clear of the body (half-width 0.36 m) and
  // fully on screen from ROOM_VIEWPOINT, above the bottom HUD band. The choice
  // plaques hang on the other side (ghost/encounterLayout.ts).
  parchmentSpot: [1.62, 1.62, -2.15],
  wallTextMinY: 0.9,
  wallTextMaxY: 2.7,
  wallTextDepth: 0.5,
};

export { PARCHMENT_SIZE } from "@/game/rooms/roomGeometry";

/** The props the player cannot walk through in a room (from its costume). */
export function roomObstacles(monsterType: RoomMonsterType): readonly WalkObstacle[] {
  return COSTUMES[monsterType].obstacles;
}

export interface CostumeContextInput {
  monsterType: RoomMonsterType;
  /** Severity of the room's boss finding. */
  severity: Severity;
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
}

/** Builds the context the RoomShell passes to Props, Lighting and GhostFeature. Pure. */
export function buildCostumeContext(input: CostumeContextInput): RoomCostumeContext {
  return {
    colour: DARK_THEME.monsters[input.monsterType],
    severity: input.severity,
    glow: severityGlow(input.severity),
    pulsing: isPulsing(input.severity) && !input.reducedMotion,
    reducedScares: input.reducedScares,
    reducedMotion: input.reducedMotion,
    quality: input.quality,
    layout: ROOM_LAYOUT,
  };
}
