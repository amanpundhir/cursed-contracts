"use client";

// Effects: the postprocessing passes for High quality (Requirement 10.4):
// a slight bloom on the ghosts and other glowing things, a subtle vignette and
// a fine film grain. The Scene mounts this only while quality is High; on Low
// nothing here exists, so R3F renders the scene straight to the screen
// (Requirement 11.2). Mounting and unmounting it never touches the Canvas or
// the run: the composer is built in an effect and disposed in its cleanup.
//
// Bloom without washing out the text. The bloom works on luminance, and the
// readable surfaces (the boss parchment, the choice and door plaques) are
// brighter than a red or green ghost (see NoBloom.tsx). So this uses
// SelectiveBloom in "inverted" mode: everything bright blooms EXCEPT the
// meshes wrapped in <NoBloom>, and the Scene's <Selection> collects those.
// The ghosts need no wrapper and no extra render: their glow is read from
// the frame that was already drawn. SelectiveBloom only adds a small depth
// render of the excluded meshes to find their pixels.
//
// Light settings for software WebGL (SwiftShader in the e2e tests) and slow
// laptops: no multisampling (it would also blur the depth test that finds the
// excluded pixels), no normal pass, mipmap blur with 6 levels.
//
// Comfort: none of these passes flashes. The grain changes every frame but
// stays at a low opacity, so it reads as texture, not flicker. Reduced scares
// keeps them all.
//
// Tone mapping: while the composer is mounted, @react-three/postprocessing
// switches the renderer to NoToneMapping (the scene is drawn into a
// half-float buffer and the passes work on those values). There is no
// ToneMapping pass: it would also tone-map the parchment and push its Mummy
// ink below 4.5:1. The Canvas is `flat` (no tone mapping) on Low as well, so
// both qualities show the same colours.

import { useMemo, useRef } from "react";
import { EffectComposer, Noise, SelectiveBloom, Vignette } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";
import type { AmbientLight } from "three";

/**
 * Bloom: only pixels above this luminance start to glow. Ghost bodies, door
 * glow panels, flames, lanterns and the moon pass it; the dark walls, even
 * where the flashlight hits them, mostly stay below.
 */
export const BLOOM_LUMINANCE_THRESHOLD = 0.3;
/** Bloom: how softly the threshold fades in. */
export const BLOOM_LUMINANCE_SMOOTHING = 0.2;
export const BLOOM_INTENSITY = 0.9;
/** Bloom: mipmap blur radius (0 … 1). */
export const BLOOM_RADIUS = 0.55;
/** Bloom: mipmap levels; fewer levels is cheaper and keeps the halo close to the ghost. */
export const BLOOM_LEVELS = 6;
/** Vignette: where the darkening starts (0 = centre, larger = closer to the edges). */
export const VIGNETTE_OFFSET = 0.35;
/** Vignette: how dark the corners get (0 … 1). */
export const VIGNETTE_DARKNESS = 0.55;
/** Film grain strength. Overlay keeps the average brightness, so blacks are not lifted. */
export const NOISE_OPACITY = 0.18;

export default function Effects() {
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
        <Vignette offset={VIGNETTE_OFFSET} darkness={VIGNETTE_DARKNESS} eskil={false} />
        <Noise opacity={NOISE_OPACITY} premultiply={false} blendFunction={BlendFunction.OVERLAY} />
      </EffectComposer>
    </>
  );
}
