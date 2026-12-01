// The costume registry: RoomMonsterType -> RoomCostume (Requirement 12.2),
// plus the shared room layout and the builder for the context the shell hands
// to every costume slot.
//
// Each costume file exports exactly one costume. Tasks 10.1–10.4 edit only
// their own costume file, never this one.

import type { RoomMonsterType, Severity } from "@/lib/types";
import { DARK_THEME } from "@/lib/theme";
import { isPulsing, severityGlow } from "@/game/logic/severityGlow";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout } from "@/game/rooms/costume";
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
  ghostClearRadius: 1.2,
  // To the right of the ghost, not in front of it: centred on x 0 it hid the
  // ghost's body and face from the room viewpoint. At x 1.6 the 1.5 m sheet
  // spans x 0.85–2.35, clear of the ghost (hem radius 0.55), and its bottom
  // edge (y ≈ 1.03) stays above the choice plaques (top y 0.95, z -1.7).
  parchmentSpot: [1.6, 1.5, -2.0],
  wallTextMinY: 0.9,
  wallTextMaxY: 2.7,
  wallTextDepth: 0.5,
};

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
