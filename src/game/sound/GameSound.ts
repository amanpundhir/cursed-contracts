// GameSound: the narrow sound interface the game components see (task 11.3).
//
// GameRoot owns the real Sound_Engine (through SoundHost) and hands this
// interface down: GameRoot -> Scene -> FrontDoor / Hallway / RoomShell (and,
// in task 12, SunriseEnding). Components never touch the engine class, the
// AudioContext or the preferences: the host applies mute, volume, reduced
// scares, suspend and close for them.
//
// Type-only imports, no React, no Three.js, no Web Audio: safe for any part
// of src/game/ to import.

import type { LoopId, OneShotId } from "@/game/sound/SoundEngine";

export type { LoopId, OneShotId } from "@/game/sound/SoundEngine";

export interface GameSound {
  /** Plays a one-shot ("creak", "stinger", "chime", "sip"). Never throws. */
  play(id: OneShotId): void;
  /**
   * Starts a loop (a DroneId or "alarm") and returns its stop function. Call
   * the stop function in the effect cleanup that started it. Never throws.
   */
  startLoop(id: LoopId): () => void;
}

const noop = (): void => {};

/** The default when no `sound` prop is given: does nothing. */
export const SILENT_SOUND: GameSound = Object.freeze({
  play: noop,
  startLoop: () => noop,
});
