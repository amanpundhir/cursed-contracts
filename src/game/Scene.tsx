"use client";

// Scene: the root React Three Fiber <Canvas> for Fine Print Manor.
//
// Loaded only in the browser: GameRoot pulls this file in with React.lazy, and
// GameRoot itself is loaded by GameClient through next/dynamic({ ssr: false }).
// Nothing that runs during SSR or `next build` may import this file
// (Requirements 2.1, 2.5). It is the default export so React.lazy can load it.
//
// For now it draws only an empty dark space (background colour + fog). Rooms,
// camera, flashlight and effects arrive in later tasks.
//
// Lifecycle contract (Requirements 24.2, 25.2, 30.2):
// - `running` false  -> frameloop "never": no frames are drawn.
// - `onFirstFrame(key)` fires once after the first frame drawn for each
//   sceneFrameKey(state) (each beat / room), and again for a fresh canvas.
// - `onContextLost()` fires when the browser drops the live WebGL context.
//   It never fires for the Scene's own, deliberate release on hide/unmount.
// - Hidden by Cache Components' <Activity>, or unmounted: frames stop at once
//   and the canvas is removed, so R3F disposes the renderer and calls
//   forceContextLoss() (see releaseCanvas below). Re-shown: a fresh canvas.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { Canvas, addAfterEffect, useThree, type Dpr, type RootState } from "@react-three/fiber";
import type { LevelDescription } from "@/lib/types";
import type { Preferences } from "@/lib/session";
import { DARK_THEME } from "@/lib/theme";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { sceneFrameKey } from "@/game/state/frameKey";

export interface SceneProps {
  /** Current playthrough state (from GameRoot's reducer). */
  state: PlaythroughState;
  /** The Level being played. */
  level: LevelDescription;
  /** Comfort preferences from the session (reduced scares, mute, volume). */
  prefs: Preferences;
  /** The same dispatcher the HUD uses (Requirement 6.2). */
  dispatch: Dispatch<GameAction>;
  /** False stops the frame loop (page hidden, tab hidden, paused). */
  running: boolean;
  /** Device pixel ratio, or a [min, max] range. Default [1, 2]. The quality toggle lowers it. */
  dpr?: Dpr;
  /** Called once after the first frame drawn for each frame key (Scene_Ready_Signal). */
  onFirstFrame?: (frameKey: string) => void;
  /** Called when the live WebGL context is lost mid-run (switch to the text-only house). */
  onContextLost?: () => void;
}

const DEFAULT_DPR: Dpr = [1, 2];
/** Placeholder fog distances in metres; the hallway task tunes these. */
const FOG_NEAR = 4;
const FOG_FAR = 30;

export default function Scene(props: SceneProps) {
  const { state, running, dpr = DEFAULT_DPR } = props;
  const frameKey = sceneFrameKey(state);

  // Bumped whenever the Scene is hidden or torn down, so the next show gets a
  // brand-new <Canvas> (and a brand-new WebGL context) instead of the released one.
  const [canvasGeneration, setCanvasGeneration] = useState(0);

  // Latest callbacks, so long-lived listeners never call a stale prop.
  const callbacksRef = useRef({ onFirstFrame: props.onFirstFrame, onContextLost: props.onContextLost });
  useLayoutEffect(() => {
    callbacksRef.current = { onFirstFrame: props.onFirstFrame, onContextLost: props.onContextLost };
  });

  const rootRef = useRef<RootState | null>(null);
  const detachLostListenerRef = useRef<(() => void) | null>(null);

  const handleCreated = useCallback((root: RootState) => {
    detachLostListenerRef.current?.();
    const canvas = root.gl.domElement;
    const onLost = () => callbacksRef.current.onContextLost?.();
    canvas.addEventListener("webglcontextlost", onLost);
    detachLostListenerRef.current = () => canvas.removeEventListener("webglcontextlost", onLost);
    rootRef.current = root;
  }, []);

  const handleFirstFrame = useCallback((key: string) => {
    callbacksRef.current.onFirstFrame?.(key);
  }, []);

  // Runs on unmount AND when <Activity> hides the page (React runs layout
  // cleanups on hide). See releaseCanvas for why this is enough to free the GPU.
  useLayoutEffect(() => {
    return () => {
      // 1. Our own release must not look like a crash: stop listening first.
      detachLostListenerRef.current?.();
      detachLostListenerRef.current = null;
      // 2. Stop drawing immediately, without waiting for a React render.
      rootRef.current?.setFrameloop("never");
      rootRef.current = null;
      // 3. Swap in a new canvas key (releaseCanvas).
      setCanvasGeneration((g) => g + 1);
    };
  }, []);

  return (
    <Canvas
      key={canvasGeneration}
      data-testid="game-scene"
      aria-hidden="true"
      frameloop={running ? "always" : "never"}
      dpr={dpr}
      gl={{ antialias: true }}
      camera={{ position: [0, 1.6, 4], fov: 60, near: 0.1, far: 100 }}
      onCreated={handleCreated}
    >
      <color attach="background" args={[DARK_THEME.page]} />
      <fog attach="fog" args={[DARK_THEME.page, FOG_NEAR, FOG_FAR]} />
      <FirstFrameSignal frameKey={frameKey} onFirstFrame={handleFirstFrame} />
    </Canvas>
  );
}

// releaseCanvas — how the WebGL context is released (Requirement 24.2):
// The cleanup above bumps `canvasGeneration`, which changes the <Canvas> key,
// so React removes the old <Canvas> (while hidden, or on reveal at the latest).
// @react-three/fiber 9.8.2 tears a root down only on that final removal (its
// insertion-effect cleanup survives <Activity> hiding on purpose). The teardown
// disposes the scene graph, then, for the renderer it owns, calls
// `gl.dispose()` followed by `gl.forceContextLoss()`
// (node_modules/@react-three/fiber/dist/events-e51d7528.esm.js, disposeRenderer).
// We do not call them ourselves as well: a second forceContextLoss() on an
// already-lost context makes Chrome log a WebGL INVALID_OPERATION warning.

/**
 * Calls `onFirstFrame(frameKey)` once, right after the first frame that was
 * drawn with the scene for `frameKey`. A new key re-arms it; so does a new
 * canvas (this component remounts with it).
 */
function FirstFrameSignal({ frameKey, onFirstFrame }: { frameKey: string; onFirstFrame: (key: string) => void }) {
  const reportedRef = useRef<string | null>(null);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (reportedRef.current === frameKey) return;
    // addAfterEffect runs after the loop has rendered the roots for a frame.
    // This effect runs after React committed the scene for `frameKey`, so the
    // next after-effect follows a frame that shows it.
    const stop = addAfterEffect(() => {
      if (reportedRef.current === frameKey) return;
      reportedRef.current = frameKey;
      onFirstFrame(frameKey);
    });
    invalidate(); // Ask for a frame in case the loop is idle (e.g. "demand").
    return stop;
  }, [frameKey, onFirstFrame, invalidate]);

  return null;
}
