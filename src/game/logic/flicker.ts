// The room-light flicker when the camera arrives in a room
// (Requirement 14.1, 22.1, 22.5). Pure.

/** One light change: at `atSec` seconds after the flicker starts, the light turns on or off. */
export interface FlickerStep {
  readonly atSec: number;
  readonly lightOn: boolean;
}

/** The flicker never lasts longer than this. */
export const FLICKER_MAX_DURATION_SEC = 1;
/** Photosensitivity limit: at most this many flashes in any one second. */
export const FLICKER_MAX_FLASHES_PER_SEC = 3;

/**
 * Three short dips in the light, finished by 0.8 s, ending with the light on.
 * A "flash" is one off step followed by its on step.
 */
const FLICKER_STEPS: readonly FlickerStep[] = [
  { atSec: 0, lightOn: false },
  { atSec: 0.1, lightOn: true },
  { atSec: 0.3, lightOn: false },
  { atSec: 0.4, lightOn: true },
  { atSec: 0.65, lightOn: false },
  { atSec: 0.8, lightOn: true },
];

/** The flicker steps in time order. Empty when reduced scares is on. */
export function flickerSchedule(opts: { reducedScares: boolean }): readonly FlickerStep[] {
  return opts.reducedScares ? [] : FLICKER_STEPS;
}
