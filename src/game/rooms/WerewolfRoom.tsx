// Werewolf costume: moonlit library where decorative words rearrange
// (Requirements 12.8, 12.9). Clause text is never shuffled: every clause is
// drawn by the shell exactly as quoted.
//
// STUB (task 7.1): a light in the Werewolf Monster_Colour, no props and an
// empty ghost feature. Task 10.4 fills this file in; it edits only this file.

import type { RoomCostume, RoomCostumeContext } from "@/game/rooms/costume";

function WerewolfProps() {
  return null;
}

function WerewolfLighting({ colour, layout }: RoomCostumeContext) {
  return <pointLight color={colour} intensity={6} decay={2} position={[0, layout.height - 0.5, 0]} />;
}

function WerewolfGhostFeature() {
  return null;
}

export const werewolfCostume: RoomCostume = {
  monsterType: "Werewolf",
  Props: WerewolfProps,
  Lighting: WerewolfLighting,
  GhostFeature: WerewolfGhostFeature,
  ambientDrone: "werewolf",
};
