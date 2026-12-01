"use client";

// GuidedCamera: moves the Scene's camera between the fixed viewpoints of
// viewpoints.ts and adds a small, clamped mouse look on top
// (Requirements 9.1–9.6, 22.3, 22.4). There is no free movement: no keyboard
// walking, no physics, no collision. The camera only ever follows a GlidePlan.
//
// - A new `viewKey` (new Beat or Room) starts a planGlide: a glide of at most
//   3 s with ease-in-out, or a cut under reduced motion (Requirement 22.3).
//   A key change in the middle of a glide plans from the current pose, so two
//   glides never run at once.
// - `onGlideChange(true)` when a glide starts, `onGlideChange(false)` when it
//   ends (and on unmount mid-glide). A cut reports nothing. GameRoot uses this
//   to drop room changes mid-glide (Requirement 9.6).
// - Mouse look (mouseLook.ts) turns the view towards the pointer by at most
//   ±20° yaw / ±10° pitch, eased. The pointer is forgotten at each new
//   viewpoint and when it leaves the canvas, so the camera faces the
//   viewpoint's direction until the pointer moves (Requirement 9.5). Off
//   under reduced motion (Requirement 22.4).
// - The pointer is written to the Scene's shared `pointerRef`, which the
//   Flashlight reads too, so both follow the same pointer with the same
//   "forgotten / idle" rules.
//
// The camera is only changed inside useFrame (the frame loop's own state),
// never during render. Glide progress uses the frame delta, capped per frame,
// so a paused frame loop (hidden tab) pauses the glide too.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils, type PerspectiveCamera } from "three";
import {
  planGlide,
  poseAt,
  type CameraPose,
  type GlidePlan,
  type Viewpoint,
} from "@/game/camera/viewpoints";
import {
  activePointer,
  followLook,
  mouseLookAngles,
  type MouseLookAngles,
  type PointerSample,
} from "@/game/camera/mouseLook";

export interface GuidedCameraProps {
  /** The fixed viewpoint for the current Beat / Room (viewpointFor(state)). */
  viewpoint: Viewpoint;
  /** Changes exactly when a new move is due (the Scene frame key). */
  viewKey: string;
  /** Reduced_Motion: cuts instead of glides, and no mouse look. */
  reducedMotion: boolean;
  /** true when a glide starts, false when it ends. */
  onGlideChange?: (gliding: boolean) => void;
  /**
   * Where GuidedCamera writes the pointer it tracks over the canvas (null =
   * outside the canvas, or not moved since this viewpoint). Shared with the
   * Flashlight, so the beam and the mouse look follow the same pointer.
   */
  pointerRef: RefObject<PointerSample | null>;
}

/** Longest step one frame may advance a glide, so a very slow frame never skips most of it. */
const MAX_FRAME_DELTA_SEC = 0.5;

interface Motion {
  /** The key of the viewpoint the camera is at or heading to; null before the first frame. */
  key: string | null;
  viewpoint: Viewpoint | null;
  plan: GlidePlan | null;
  elapsedSec: number;
  gliding: boolean;
  /** The pose applied on the last frame, before mouse look. */
  pose: CameraPose | null;
}

export default function GuidedCamera(props: GuidedCameraProps) {
  // Latest props for the frame loop, which must not re-subscribe on every render.
  const latestRef = useRef(props);
  useLayoutEffect(() => {
    latestRef.current = props;
  });

  const motionRef = useRef<Motion>({
    key: null,
    viewpoint: null,
    plan: null,
    elapsedSec: 0,
    gliding: false,
    pose: null,
  });
  const lookRef = useRef<MouseLookAngles>({ yawDeg: 0, pitchDeg: 0 });
  const { pointerRef } = props;

  // Track the pointer over the canvas itself; leaving the canvas forgets it.
  const canvas = useThree((s) => s.gl.domElement);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerRef.current = {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: 1 - ((e.clientY - rect.top) / rect.height) * 2,
        movedAtMs: performance.now(),
      };
    };
    const onLeave = () => {
      pointerRef.current = null;
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointercancel", onLeave);
    return () => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onLeave);
    };
  }, [canvas, pointerRef]);

  // Unmounted mid-glide (scene hidden, context lost): report the glide over,
  // so room changes are never blocked by a camera that no longer exists.
  useEffect(() => {
    const motion = motionRef;
    const latest = latestRef;
    return () => {
      if (!motion.current.gliding) return;
      motion.current.gliding = false;
      latest.current.onGlideChange?.(false);
    };
  }, []);

  useFrame((state, delta) => {
    const { viewpoint, viewKey, reducedMotion, onGlideChange } = latestRef.current;
    const motion = motionRef.current;

    if (motion.key !== viewKey) {
      const origin =
        motion.viewpoint && motion.pose ? { viewpoint: motion.viewpoint, pose: motion.pose } : null;
      const plan = planGlide(origin, viewpoint, reducedMotion);
      const wasGliding = motion.gliding;
      motion.key = viewKey;
      motion.viewpoint = viewpoint;
      motion.plan = plan;
      motion.elapsedSec = 0;
      motion.gliding = plan.durationSec > 0;
      // A new Beat: the pointer has "not moved since the Beat started" (9.5).
      pointerRef.current = null;
      if (motion.gliding !== wasGliding) onGlideChange?.(motion.gliding);
    } else if (motion.plan && motion.gliding) {
      motion.elapsedSec += Math.min(MAX_FRAME_DELTA_SEC, Math.max(0, delta));
    }

    const plan = motion.plan;
    if (!plan) return;
    // Reduced motion switched on mid-glide: finish it as a cut.
    if (reducedMotion && motion.gliding) motion.elapsedSec = plan.durationSec;
    const pose = poseAt(plan, motion.elapsedSec);
    motion.pose = pose;
    if (motion.gliding && motion.elapsedSec >= plan.durationSec) {
      motion.gliding = false;
      onGlideChange?.(false);
    }

    // Mouse look, eased; snapped to the centre under reduced motion.
    const want = mouseLookAngles(activePointer(pointerRef.current, performance.now()), { reducedMotion });
    lookRef.current = reducedMotion ? want : followLook(lookRef.current, want, Math.max(0, delta));
    const look = lookRef.current;

    const camera = state.camera;
    camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    // Local turns after lookAt: yaw about the camera's up axis (positive yaw =
    // right, so a negative rotation), then pitch about its right axis.
    camera.rotateY(-MathUtils.degToRad(look.yawDeg));
    camera.rotateX(MathUtils.degToRad(look.pitchDeg));
    if ((camera as PerspectiveCamera).isPerspectiveCamera) {
      const perspective = camera as PerspectiveCamera;
      if (Math.abs(perspective.fov - pose.fov) > 1e-6) {
        perspective.fov = pose.fov;
        perspective.updateProjectionMatrix();
      }
    }
    // Pointer raycasts between frames use the world matrix: keep it current.
    camera.updateMatrixWorld();
  });

  return null;
}
