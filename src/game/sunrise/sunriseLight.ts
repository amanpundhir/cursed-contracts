// Sunrise timing: how far the curtains are open, how much warm light fills the
// bedroom, and how much of the ghost silhouettes is left, all from the time
// since the curtains were opened (Requirements 19.3, 22.3). Pure: no React, no
// Three.js. SunriseEnding.tsx reads these every frame.
//
// - Curtains slide apart over CURTAIN_OPEN_SEC (a cut under reduced motion).
// - The light ramps from the dim pre-dawn room (0) to full Sunrise_Colour
//   light (1) over SUNRISE_FILL_SEC, within the 3 s of Requirement 19.3.
//   Under reduced motion it is a quick fade (SUNRISE_FILL_REDUCED_SEC): a
//   brightness change, not movement, but short so nothing lingers.
// - The silhouettes (the faint smoky presences) fade out as the light comes
//   in and are fully gone at SILHOUETTE_GONE_AT of the light, before the room
//   is fully lit. They drift up a little as they go (not under reduced
//   motion), and their smoke holds still under reduced motion or reduced
//   scares (presencesStill).
// - The sunbeams and the dust in them follow the light (sunbeamStrength),
//   never brighter than SUNBEAM_PEAK.

/** Seconds for the light to fill the room after the curtains open. */
export const SUNRISE_FILL_SEC = 2.4;
/** Seconds for the light to fill the room under reduced motion. */
export const SUNRISE_FILL_REDUCED_SEC = 0.4;
/** Seconds for the curtains to slide fully apart. */
export const CURTAIN_OPEN_SEC = 1.2;
/** Light level at which the silhouettes have fully dissolved. */
export const SILHOUETTE_GONE_AT = 0.7;
/** Silhouette opacity in the dim room (faint). */
export const SILHOUETTE_OPACITY = 0.15;
/** Silhouette opacity in the dim room under reduced scares (fainter still). */
export const SILHOUETTE_OPACITY_REDUCED_SCARES = 0.09;
/** How far (metres) a silhouette drifts up while it dissolves. */
export const SILHOUETTE_RISE_M = 0.35;

function clamp01(x: number): number {
  if (Number.isNaN(x)) return 1;
  return Math.min(1, Math.max(0, x));
}

/** Smoothstep on 0 … 1. */
function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

/** Ease-out (quadratic) on 0 … 1. */
function easeOut(x: number): number {
  const t = clamp01(x);
  return 1 - (1 - t) * (1 - t);
}

/**
 * How open the curtains are: 0 = closed, 1 = fully open. Always 0 while the
 * curtains are closed; a cut to 1 under reduced motion.
 */
export function curtainOpenFraction(sinceOpenSec: number, curtainsOpen: boolean, reducedMotion: boolean): number {
  if (!curtainsOpen) return 0;
  if (reducedMotion) return 1;
  return easeOut(sinceOpenSec / CURTAIN_OPEN_SEC);
}

/**
 * The sunrise light level: 0 = the dim pre-dawn room, 1 = full warm light.
 * 0 while the curtains are closed; reaches exactly 1 at SUNRISE_FILL_SEC
 * (SUNRISE_FILL_REDUCED_SEC under reduced motion) and stays there.
 */
export function lightLevel(sinceOpenSec: number, curtainsOpen: boolean, reducedMotion: boolean): number {
  if (!curtainsOpen) return 0;
  const fill = reducedMotion ? SUNRISE_FILL_REDUCED_SEC : SUNRISE_FILL_SEC;
  return smooth(sinceOpenSec / fill);
}

/** How much of the silhouettes is left at a light level: 1 = all there, 0 = dissolved. */
export function silhouettePresence(level: number): number {
  return 1 - smooth(level / SILHOUETTE_GONE_AT);
}

/** Peak strength of the additive sunbeam shafts (a soft haze, well below the 1.4 bloom threshold). */
export const SUNBEAM_PEAK = 0.22;

/**
 * Strength of the sunbeams and the dust lit inside them at a light level: 0
 * in the dim room, SUNBEAM_PEAK in full light, following the light linearly
 * (so the beams are never brighter than the light that makes them).
 */
export function sunbeamStrength(level: number): number {
  return SUNBEAM_PEAK * clamp01(level);
}

/** Whether the faint presences hold still (no drifting smoke): under reduced motion or reduced scares. */
export function presencesStill(reducedMotion: boolean, reducedScares: boolean): boolean {
  return reducedMotion || reducedScares;
}

/** Silhouette opacity at a light level (faint at most; fainter under reduced scares; 0 once dissolved). */
export function silhouetteOpacity(level: number, reducedScares: boolean): number {
  const base = reducedScares ? SILHOUETTE_OPACITY_REDUCED_SCARES : SILHOUETTE_OPACITY;
  return base * silhouettePresence(level);
}

/** How far a silhouette has drifted up while dissolving (0 under reduced motion). */
export function silhouetteRise(level: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  return SILHOUETTE_RISE_M * (1 - silhouettePresence(level));
}
