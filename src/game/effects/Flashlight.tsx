"use client";

// Flashlight: a warm spotlight the player carries, aimed at the spot under the
// mouse pointer (Requirement 10.2). It is what makes the wall clauses readable
// in the dark house (Requirement 10.3); the HUD's "Read the walls" list gives
// the same text to every player.
//
// - Every frame the light stands at the camera and its target is moved along
//   the ray through the pointer (flashlightAim.ts). Because the beam starts at
//   the eye, its centre lands exactly on what is under the pointer at any
//   distance, so no raycast is needed.
// - Same pointer as Mouse_Look: GuidedCamera tracks it into the shared
//   `pointerRef` and forgets it at each new viewpoint and when it leaves the
//   canvas; it counts as idle after POINTER_IDLE_MS. Then the beam points at
//   the centre of the view.
// - Reduced motion: the beam still follows the pointer, because that movement
//   comes from the player's own hand, not from the scene. It only loses its
//   easing and jumps straight to the pointer. (Mouse look, which turns the
//   whole view, stays off as before.)
// - No shadows: a light at the eye casts every shadow straight behind the
//   object that casts it, so the player would never see them, and a shadow
//   map would cost one extra render of the scene per frame.
//
// This runs after GuidedCamera's frame callback (same priority, mounted
// later), so it aims from the camera pose of the current frame.

import { useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Object3D, Vector3, type SpotLight } from "three";
import type { PointerNdc, PointerSample } from "@/game/camera/mouseLook";
import { AIM_CENTRE, flashlightAimNdc, followAim } from "@/game/effects/flashlightAim";

export interface FlashlightProps {
  /** The pointer GuidedCamera tracks over the canvas (shared with Mouse_Look). */
  pointerRef: RefObject<PointerSample | null>;
  /** Reduced_Motion: the beam jumps to the pointer instead of easing. */
  reducedMotion: boolean;
}

/** Warm white, like an old torch bulb. */
export const FLASHLIGHT_COLOUR = "#ffe6c2";
/** Luminous intensity in candela (physically based lights, decay 2). */
export const FLASHLIGHT_INTENSITY = 32;
/**
 * Half-angle of the cone, in radians (about 17°). Narrow enough that the
 * bright patch stays around the pointer on a wall seen at a slant (the near
 * side of a slanted patch is brighter, which pulls a wide patch off-centre).
 */
export const FLASHLIGHT_ANGLE = 0.3;
/** Share of the cone that fades softly towards its edge. */
export const FLASHLIGHT_PENUMBRA = 0.5;
export const FLASHLIGHT_DECAY = 2;
/** Beyond this distance the beam adds nothing (the hallway end wall is 10 m away). */
export const FLASHLIGHT_DISTANCE = 18;
/** How far along the pointer ray the target is placed. Any distance works; the light is at the eye. */
const AIM_DISTANCE = 6;

export default function Flashlight({ pointerRef, reducedMotion }: FlashlightProps) {
  const lightRef = useRef<SpotLight>(null);
  const target = useMemo(() => new Object3D(), []);
  const aimRef = useRef<PointerNdc>({ ...AIM_CENTRE });
  const scratch = useMemo(() => new Vector3(), []);

  useFrame((state, delta) => {
    const light = lightRef.current;
    if (light === null) return;
    const want = flashlightAimNdc(pointerRef.current, performance.now());
    aimRef.current = followAim(aimRef.current, want, delta, reducedMotion);
    const aim = aimRef.current;

    const camera = state.camera;
    light.position.copy(camera.position);
    // The point on the far side of the pointer: unproject NDC (x, y, 0.5),
    // then walk AIM_DISTANCE metres from the camera along that ray.
    scratch.set(aim.x, aim.y, 0.5).unproject(camera).sub(camera.position);
    if (scratch.lengthSq() > 0) scratch.normalize();
    target.position.copy(camera.position).addScaledVector(scratch, AIM_DISTANCE);
    target.updateMatrixWorld();
  });

  return (
    <>
      <primitive object={target} />
      <spotLight
        ref={lightRef}
        name="flashlight"
        color={FLASHLIGHT_COLOUR}
        intensity={FLASHLIGHT_INTENSITY}
        angle={FLASHLIGHT_ANGLE}
        penumbra={FLASHLIGHT_PENUMBRA}
        decay={FLASHLIGHT_DECAY}
        distance={FLASHLIGHT_DISTANCE}
        target={target}
        castShadow={false}
      />
    </>
  );
}
