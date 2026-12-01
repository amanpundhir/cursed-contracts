// Mummy costume: sealed crypt with bandages and drifting dust (Requirement 12.7).
//
// STUB (task 7.1): a light in the Mummy Monster_Colour, no props and an empty
// ghost feature. Task 10.3 fills this file in; it edits only this file.

import type { RoomCostume, RoomCostumeContext } from "@/game/rooms/costume";

function MummyProps() {
  return null;
}

function MummyLighting({ colour, layout }: RoomCostumeContext) {
  return <pointLight color={colour} intensity={6} decay={2} position={[0, layout.height - 0.5, 0]} />;
}

function MummyGhostFeature() {
  return null;
}

export const mummyCostume: RoomCostume = {
  monsterType: "Mummy",
  Props: MummyProps,
  Lighting: MummyLighting,
  GhostFeature: MummyGhostFeature,
  ambientDrone: "mummy",
};
