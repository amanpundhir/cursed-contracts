"use client";

// AimProbe: what the player is aiming at, and the E key (Requirement 31.6).
//
// Every frame it casts one ray: from the screen centre (the crosshair) while
// Pointer Lock is on, otherwise through the pointer (or the centre when the
// pointer is outside the canvas). It tests only the objects that have R3F
// pointer handlers (`internal.interaction`, the same list R3F's own clicks
// use), then pickInteraction (aim.ts) finds the nearest tagged object within
// reach. Its prompt goes to `onAimChange` only when it changes, so React
// re-renders the HUD only then.
//
// - E (not held, no modifier, and not while a form field or a HUD menu owns
//   the keys) calls the aimed object's `activate`, the same callback as its
//   click.
// - While locked, R3F's own hover state is refreshed about ten times a second
//   (events.update replays the last pointer event through the Scene's
//   crosshair `compute`), so hover glows follow the crosshair as the player
//   walks, not only when the mouse moves.
//
// Mounted after GuidedCamera, so it aims from this frame's camera pose.

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Raycaster, Vector2 } from "three";
import { pickInteraction, type Interaction } from "@/game/camera/aim";
import type { LookState, PointerSample } from "@/game/camera/mouseLook";
import { focusOwnsKeys } from "@/game/camera/pointerLock";

export interface AimProbeProps {
  /** The pointer over the canvas (GuidedCamera writes it; null = outside or locked). */
  pointerRef: RefObject<PointerSample | null>;
  /** Shared look state: aim from the centre while `locked`. */
  lookRef: RefObject<LookState>;
  /** The aimed object's prompt, or null when nothing is aimed at. Called on change only. */
  onAimChange?: (prompt: string | null) => void;
}

/** How often R3F's hover state is refreshed while locked, in milliseconds. */
const HOVER_REFRESH_MS = 100;

export default function AimProbe({ pointerRef, lookRef, onAimChange }: AimProbeProps) {
  const raycaster = useMemo(() => new Raycaster(), []);
  const ndc = useMemo(() => new Vector2(), []);
  const aimRef = useRef<Interaction | null>(null);
  const promptRef = useRef<string | null>(null);
  const refreshedAtRef = useRef(0);

  const onAimChangeRef = useRef(onAimChange);
  useLayoutEffect(() => {
    onAimChangeRef.current = onAimChange;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (focusOwnsKeys(document.activeElement)) return;
      const aimed = aimRef.current;
      if (aimed === null) return;
      e.preventDefault();
      aimed.activate();
    };
    window.addEventListener("keydown", onKeyDown);
    const prompt = promptRef;
    const report = onAimChangeRef;
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      // Nothing is aimed at once the scene is gone.
      if (prompt.current !== null) {
        prompt.current = null;
        report.current?.(null);
      }
    };
  }, []);

  useFrame((state) => {
    const locked = lookRef.current.locked;
    const pointer = locked ? null : pointerRef.current;
    ndc.set(pointer ? pointer.x : 0, pointer ? pointer.y : 0);
    raycaster.setFromCamera(ndc, state.camera);
    const hits = raycaster.intersectObjects(state.internal.interaction, true);
    const aimed = pickInteraction(hits);
    aimRef.current = aimed;
    const prompt = aimed?.prompt ?? null;
    if (prompt !== promptRef.current) {
      promptRef.current = prompt;
      onAimChangeRef.current?.(prompt);
    }

    if (locked) {
      const now = performance.now();
      if (now - refreshedAtRef.current >= HOVER_REFRESH_MS) {
        refreshedAtRef.current = now;
        state.events.update?.();
      }
    }
  });

  return null;
}
