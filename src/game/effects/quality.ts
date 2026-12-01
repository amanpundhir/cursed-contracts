// Quality_Setting: what the High / Low toggle changes (Requirements 10.4,
// 11.1, 11.2; Decision D4). Pure: no React, no Three.js, so GameRoot and the
// HUD can use it without pulling in the 3D chunk.
//
// - High: the EffectComposer (bloom, vignette, film grain) is mounted, the
//   device pixel ratio may go up to 2 on a high-density screen, and the
//   renderer's shadow map is enabled.
// - Low: no EffectComposer at all, the device pixel ratio is fixed at 1, and
//   the shadow map is off. Costumes also get ctx.quality "Low" and drop their
//   extra lights (for example vampireLightSpots("Low")).
//
// No light in the game casts shadows today (the flashlight sits at the eye, so
// its shadows would hide behind the objects that cast them, and point-light
// shadows cost six extra renders per light). `shadows` still drives the
// Canvas shadow map, so Low is guaranteed shadow-free if a later task adds a
// shadow-casting light.
//
// The setting lives in GameRoot's state only. It starts at High on every
// visit and is never written to the session (Decision D4).

import type { Quality } from "@/game/rooms/costume";

export type { Quality } from "@/game/rooms/costume";

/** The quality every playthrough starts with (Requirement 11.1, Decision D4). */
export const INITIAL_QUALITY: Quality = "High";

/** The toggle's options, in the order the HUD shows them. */
export const QUALITY_OPTIONS: readonly Quality[] = ["High", "Low"];

/** Device pixel ratio for the Canvas: a fixed ratio, or a [min, max] range R3F clamps the screen's ratio to. */
export type QualityDpr = number | [min: number, max: number];

export interface QualitySettings {
  /** Mount the EffectComposer with bloom, vignette and film grain. */
  composer: boolean;
  /** The Canvas `dpr` prop. */
  dpr: QualityDpr;
  /** The Canvas `shadows` prop (renderer shadow map on or off). */
  shadows: boolean;
}

const HIGH: QualitySettings = { composer: true, dpr: [1, 2], shadows: true };
const LOW: QualitySettings = { composer: false, dpr: 1, shadows: false };

/** What a Quality_Setting turns on. Always returns the same object per quality. */
export function qualitySettings(quality: Quality): QualitySettings {
  return quality === "Low" ? LOW : HIGH;
}
