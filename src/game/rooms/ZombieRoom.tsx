// Zombie costume: cellar with a door that keeps creaking open (Requirement 12.5).
//
// STUB (task 7.1): a light in the Zombie Monster_Colour, no props and an empty
// ghost feature. Task 10.1 fills this file in; it edits only this file.

import type { RoomCostume, RoomCostumeContext } from "@/game/rooms/costume";

function ZombieProps() {
  return null;
}

function ZombieLighting({ colour, layout }: RoomCostumeContext) {
  return <pointLight color={colour} intensity={6} decay={2} position={[0, layout.height - 0.5, 0]} />;
}

function ZombieGhostFeature() {
  return null;
}

export const zombieCostume: RoomCostume = {
  monsterType: "Zombie",
  Props: ZombieProps,
  Lighting: ZombieLighting,
  GhostFeature: ZombieGhostFeature,
  ambientDrone: "zombie",
};
