// Tone mapping for Fine Print Manor. Pure: no React, no Three.js.
//
// The haunted-house beats use ACES filmic tone mapping at MANOR_EXPOSURE:
// - Low quality: the renderer applies it per material (Scene.tsx sets
//   renderer.toneMapping and toneMappingExposure). Readable parchment and
//   plaques use toneMapped={false} and skip it.
// - High quality: the EffectComposer draws the scene into a half-float buffer
//   without tone mapping, and its ToneMapping effect (Effects.tsx) applies ACES
//   to the whole frame, readable surfaces included.
// So every ink that must keep 4.5:1 is checked twice: on the raw colours, and
// after acesFilmicSrgb() at MANOR_EXPOSURE (tests/unit/game/toneMapping.test.ts).
//
// The sunrise bedroom keeps no tone mapping, so its warm light looks as designed.
//
// acesFilmic() is the same fit as three.js's ACESFilmicToneMapping
// (src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js).

import { parseHex, type HexColour } from "@/lib/theme";

/** Exposure for ACES filmic tone mapping in the haunted house. */
export const MANOR_EXPOSURE = 1.1;

export type Rgb = readonly [number, number, number];

/** sRGB channel (0..1) to linear. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Linear channel (0..1) to sRGB. */
export function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

function rrtAndOdtFit(v: number): number {
  const a = v * (v + 0.0245786) - 0.000090537;
  const b = v * (0.983729 * v + 0.432951) + 0.238081;
  return a / b;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** ACES filmic tone mapping of a linear colour, as three.js does it. */
export function acesFilmic(linear: Rgb, exposure: number = MANOR_EXPOSURE): Rgb {
  const k = exposure / 0.6;
  const [r, g, b] = [linear[0] * k, linear[1] * k, linear[2] * k];
  // ACESInputMat (column-major in GLSL), applied to the colour.
  const i0 = 0.59719 * r + 0.35458 * g + 0.04823 * b;
  const i1 = 0.076 * r + 0.90834 * g + 0.01566 * b;
  const i2 = 0.0284 * r + 0.13383 * g + 0.83777 * b;
  const f0 = rrtAndOdtFit(i0);
  const f1 = rrtAndOdtFit(i1);
  const f2 = rrtAndOdtFit(i2);
  // ACESOutputMat.
  return [
    clamp01(1.60475 * f0 - 0.53108 * f1 - 0.07367 * f2),
    clamp01(-0.10208 * f0 + 1.10813 * f1 - 0.00605 * f2),
    clamp01(-0.00327 * f0 - 0.07276 * f1 + 1.07602 * f2),
  ];
}

/** A hex colour after ACES at `exposure`, back as a #RRGGBB hex colour. */
export function acesFilmicHex(hex: HexColour, exposure: number = MANOR_EXPOSURE): HexColour {
  const { r, g, b } = parseHex(hex);
  const mapped = acesFilmic([srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255)], exposure);
  const toByte = (c: number) => Math.round(clamp01(linearToSrgb(c)) * 255).toString(16).padStart(2, "0");
  return `#${toByte(mapped[0])}${toByte(mapped[1])}${toByte(mapped[2])}` as HexColour;
}
