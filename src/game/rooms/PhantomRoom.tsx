// Phantom costume: portrait gallery where the eyes follow you (Requirement 12.6).
//
// STUB (task 7.1): a light in the Phantom Monster_Colour, no props and an empty
// ghost feature. Task 10.2 fills this file in; it edits only this file.

import type { RoomCostume, RoomCostumeContext } from "@/game/rooms/costume";

function PhantomProps() {
  return null;
}

function PhantomLighting({ colour, layout }: RoomCostumeContext) {
  return <pointLight color={colour} intensity={6} decay={2} position={[0, layout.height - 0.5, 0]} />;
}

function PhantomGhostFeature() {
  return null;
}

export const phantomCostume: RoomCostume = {
  monsterType: "Phantom",
  Props: PhantomProps,
  Lighting: PhantomLighting,
  GhostFeature: PhantomGhostFeature,
  ambientDrone: "phantom",
};
