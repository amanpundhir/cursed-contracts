"use client";

// Effects: the postprocessing passes for High quality (Requirement 10.4),
// tuned for a dark PC-horror look: restrained bloom on the brightest points
// only (flames, bulbs, the flashlight lens, ghost eyes), ACES filmic tone
// mapping, a deep vignette and a fine film grain. The Scene mounts this only
// while quality is High; on Low nothing here exists, so R3F renders the scene
// straight to the screen (Requirement 11.2) and the renderer applies the same
// ACES tone mapping per material. Mounting and unmounting it never touches
// the Canvas or the run.
//
// Bloom without washing out walls or text. The scene is drawn into a
// half-float buffer before tone mapping, so lit walls can exceed 1.0 under
// the flashlight. The threshold is high (BLOOM_LUMINANCE_THRESHOLD), so only
// emissive points pass it. SelectiveBloom runs in "inverted" mode: everything
// bright blooms EXCEPT the meshes wrapped in <NoBloom> (parchment, plaques,
// nameplates), which the Scene's <Selection> collects.
//
// Tone mapping: while the composer is mounted, @react-three/postprocessing
// switches the renderer to NoToneMapping. `toneMapping` adds the ToneMapping
// effect (ACES filmic, at the renderer's toneMappingExposure, see
// toneMapping.ts) after the bloom, so High and Low show the same colours. It
// tone-maps the readable parchment too; toneMapping.test.ts checks that every
// ink keeps 4.5:1 after it. The sunrise bedroom passes `toneMapping={false}`,
// because it was designed without tone mapping.
//
// Light settings for software WebGL (SwiftShader in the e2e tests) and slow
// laptops: no multisampling, no normal pass, mipmap blur with 5 levels.
//
// Comfort: none of these passes flashes. The grain changes every frame but
// stays at a low opacity, so it reads as texture, not flicker.

import { useMemo, useRef } from "react";
import { EffectComposer, Noise, SelectiveBloom, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode } from "postprocessing";
import type { AmbientLight } from "three";

/** Bloom: only pixels above this (linear, pre-tone-mapping) luminance glow: emissive points, not lit walls. */
export const BLOOM_LUMINANCE_THRESHOLD = 1.4;
/** Bloom: how softly the threshold fades in. */
export const BLOOM_LUMINANCE_SMOOTHING = 0.25;
export const BLOOM_INTENSITY = 0.55;
/** Bloom: mipmap blur radius (0 … 1). */
export const BLOOM_RADIUS = 0.6;
/** Bloom: mipmap levels; fewer levels is cheaper and keeps the halo close to the source. */
export const BLOOM_LEVELS = 5;
/** Vignette: where the darkening starts (0 = centre, larger = closer to the edges). */
export const VIGNETTE_OFFSET = 0.22;
/** Vignette: how dark the corners get (0 … 1). */
export const VIGNETTE_DARKNESS = 0.82;
/** Film grain strength. Overlay keeps the average brightness, so blacks are not lifted. */
export const NOISE_OPACITY = 0.11;

export interface EffectsProps {
  /** Apply ACES filmic tone mapping in the composer (the haunted house). */
  toneMapping?: boolean;
}

export default function Effects({ toneMapping = true }: EffectsProps) {
  // SelectiveBloom asks for at least one light on its selection layer and
  // logs a warning without one. Its depth render ignores lights, so a light
  // with zero intensity satisfies it without changing the picture.
  const selectionLightRef = useRef<AmbientLight>(null);
  const lights = useMemo(() => [selectionLightRef], []);

  return (
    <>
      <ambientLight ref={selectionLightRef} name="bloom-selection-light" intensity={0} />
      <EffectComposer multisampling={0} enableNormalPass={false}>
        <SelectiveBloom
          inverted
          lights={lights}
          luminanceThreshold={BLOOM_LUMINANCE_THRESHOLD}
          luminanceSmoothing={BLOOM_LUMINANCE_SMOOTHING}
          intensity={BLOOM_INTENSITY}
          mipmapBlur
          radius={BLOOM_RADIUS}
          levels={BLOOM_LEVELS}
        />
        {/* `toneMapping` is fixed for a canvas (it follows level.path), so this child never toggles. */}
        {toneMapping ? <ToneMapping mode={ToneMappingMode.ACES_FILMIC} /> : <></>}
        <Vignette offset={VIGNETTE_OFFSET} darkness={VIGNETTE_DARKNESS} eskil={false} />
        <Noise opacity={NOISE_OPACITY} premultiply={false} blendFunction={BlendFunction.OVERLAY} />
      </EffectComposer>
    </>
  );
}
