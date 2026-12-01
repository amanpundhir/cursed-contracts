// Scene frame key: names "the place the Scene is drawing right now", so the
// Scene_Ready_Signal can be reset and re-armed for each beat and each room
// (Requirement 30.2). Pure: no React, no Three.js, no browser APIs.
//
// GameRoot and Scene both use this one helper, so they always agree on when a
// new "first frame" is due. GameRoot imports it from here (never from
// Scene.tsx), which keeps Three.js out of GameRoot's chunk.

import type { PlaythroughState } from "@/game/state/playthrough";

/** "hallway:-", "room:2", "bedroomLit:-", … Changes exactly when the beat or the room changes. */
export function sceneFrameKey(state: PlaythroughState): string {
  return `${state.beat}:${state.currentRoomIndex ?? "-"}`;
}
