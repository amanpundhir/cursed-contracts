"use client";

// GameRoot: holds one playthrough of Fine Print Manor.
//
// - One useReducer(playthroughReducer) and one `dispatch`, shared by the HUD
//   and the Scene (Requirement 6.2).
// - Owns the timers: Arrival and Exit auto-advance (Requirements 7.4, 17.3)
//   and the 1-second Play_Clock tick, all paused while the tab is hidden.
// - Ends the run once: markGamePlayed(), then onFinished() (Requirements 5.5,
//   5.6). The app wrapper (GameClient) does the navigation.
// - Lazy-loads the 3D Scene, and falls back to the Text_Only_House (HUD only)
//   when WebGL is missing, when the Scene chunk fails to load, or when the
//   WebGL context is lost mid-run (Requirements 25.1, 25.2, 25.4).
//
// This file must not import Three.js: GameClient loads it with
// next/dynamic({ ssr: false }), and Scene.tsx (the only Three.js entry point)
// arrives in its own chunk through React.lazy. If that chunk fails, the HUD
// here is already on screen and runs the text-only house.
//
// Cache Components (<Activity>) and Decision D7, in short:
// - Hiding the page runs every effect cleanup below: timers are cleared, the
//   container ref detaches (running -> false), and Scene's own cleanup stops
//   its frame loop and releases the WebGL context.
// - The same hide also bumps GameRoot's `visit` counter, which remounts the
//   inner GameRun with a fresh reducer (initialState(level)) while the page is
//   still hidden. So the next visit starts at the first beat with no flash of
//   the old run (Requirement 24.3). Session choices are never touched here
//   (Requirement 24.4).

import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { LevelDescription } from "@/lib/types";
import { DARK_THEME } from "@/lib/theme";
import { useSessionActions, useSessionState } from "@/lib/useSession";
import Hud from "@/game/hud/Hud";
import { PART_BUDGET } from "@/game/logic/scriptedTime";
import { sceneFrameKey } from "@/game/state/frameKey";
import { initialState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { hasWebGL } from "@/game/webgl/probe";

// The only path to Three.js. Loaded on first render of a Scene, in its own chunk.
const Scene = lazy(() => import("./Scene"));

export interface GameRootProps {
  /** The Level being played (from the active session). */
  level: LevelDescription;
  /** Called once when the run ends, after markGamePlayed(). The app navigates. */
  onFinished: () => void;
}

/**
 * Remount boundary for Decision D7. Every hide by <Activity> (and every change
 * of Level) gives the inner GameRun a new key, so its reducer, guards, timers
 * and fallback state all start fresh on the next visit.
 */
export default function GameRoot({ level, onFinished }: GameRootProps) {
  const [run, setRun] = useState({ level, visit: 0 });

  // A different Level (a new contract was picked while /game was hidden)
  // starts a new run. This is React's "reset state when a prop changes"
  // pattern: a setState during render, guarded so it runs once per change.
  if (run.level !== level) {
    setRun({ level, visit: run.visit + 1 });
  }

  // Cleanup runs when <Activity> hides the page (and on unmount, where the
  // update is simply dropped). Under StrictMode in development this also runs
  // once on the first mount, which costs one extra remount of GameRun there.
  useLayoutEffect(() => {
    return () => {
      setRun((r) => ({ level: r.level, visit: r.visit + 1 }));
    };
  }, []);

  return <GameRun key={run.visit} level={level} onFinished={onFinished} />;
}

// ── WebGL probe, run after mount ───────────────────────────────────

/** null until probed. Probed once per page load; a later visit reuses it. */
let webglProbeResult: boolean | null = null;

// useSyncExternalStore calls subscribe from a passive effect, i.e. after the
// first render has been committed, and never on the server. So the probe
// (which creates a throwaway canvas) runs after mount, not during render.
function subscribeWebGLProbe(onChange: () => void): () => void {
  if (webglProbeResult === null) {
    webglProbeResult = hasWebGL();
    onChange();
  }
  return () => {};
}

function getWebGLProbe(): boolean | null {
  return webglProbeResult;
}

function getServerWebGLProbe(): boolean | null {
  return null;
}

// ── Tab visibility ─────────────────────────────────────────────────

function subscribeVisibility(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function getDocumentVisible(): boolean {
  return document.visibilityState !== "hidden";
}

function getServerDocumentVisible(): boolean {
  return true;
}

// ── Pausable one-shot timer ────────────────────────────────────────

/**
 * Calls `onFire` once `durationMs` of running time has passed in `phase`.
 * Pausing (running false) keeps the time already spent; a new phase starts
 * from zero. `phase` null means "no timer now". The timer is cleared in every
 * cleanup, so StrictMode's double effects never leave a second timer behind.
 */
function usePausableTimeout(
  phase: string | null,
  running: boolean,
  durationMs: number,
  onFire: () => void,
): void {
  const progressRef = useRef<{ phase: string | null; elapsedMs: number }>({
    phase: null,
    elapsedMs: 0,
  });

  useEffect(() => {
    if (phase === null || !running) return;
    if (progressRef.current.phase !== phase) {
      progressRef.current = { phase, elapsedMs: 0 };
    }
    const progress = progressRef.current;
    const startedAt = performance.now();
    const id = window.setTimeout(onFire, Math.max(0, durationMs - progress.elapsedMs));
    return () => {
      window.clearTimeout(id);
      progress.elapsedMs += performance.now() - startedAt;
    };
  }, [phase, running, durationMs, onFire]);
}

// ── Scene error boundary ───────────────────────────────────────────

interface SceneBoundaryProps {
  onError: () => void;
  children: ReactNode;
}

interface SceneBoundaryState {
  failed: boolean;
}

/** Catches a failed Scene chunk download (or any Scene render error). */
class SceneBoundary extends Component<SceneBoundaryProps, SceneBoundaryState> {
  state: SceneBoundaryState = { failed: false };

  static getDerivedStateFromError(): SceneBoundaryState {
    return { failed: true };
  }

  componentDidCatch(): void {
    // No error details: they could in theory carry clause text from props.
    console.warn("[game] the 3D scene could not load; switching to the text-only house");
    this.props.onError();
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

// ── One run ────────────────────────────────────────────────────────

type SceneFailure = "load-failed" | "context-lost";

const ARRIVAL_MS = PART_BUDGET.arrival * 1000;
const EXIT_MS = PART_BUDGET.exit * 1000;
const TICK_MS = 1000;

function GameRun({ level, onFinished }: GameRootProps) {
  const [state, dispatch] = useReducer(playthroughReducer, level, initialState);
  const session = useSessionState();
  const prefs = session?.preferences ?? null;
  const { markGamePlayed } = useSessionActions();

  // "Shown" = this run's DOM is attached and visible. React detaches refs when
  // <Activity> hides a tree, so the ref cleanup flips this back to false.
  const [shown, setShown] = useState(false);
  const containerRef = useCallback((node: HTMLDivElement | null) => {
    if (node === null) return;
    setShown(true);
    return () => setShown(false);
  }, []);

  const documentVisible = useSyncExternalStore(
    subscribeVisibility,
    getDocumentVisible,
    getServerDocumentVisible,
  );
  const running = shown && documentVisible && !state.ended;

  // ── Timers ──
  const arrivalTimeout = useCallback(() => dispatch({ type: "arrival-timeout" }), []);
  const exitTimeout = useCallback(() => dispatch({ type: "exit-timeout" }), []);
  usePausableTimeout(state.beat === "arrival" ? "arrival" : null, running, ARRIVAL_MS, arrivalTimeout);
  usePausableTimeout(state.beat === "exit" ? "exit" : null, running, EXIT_MS, exitTimeout);

  // Play_Clock: one tick per visible second (hidden time is not counted).
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => dispatch({ type: "tick", seconds: 1 }), TICK_MS);
    return () => window.clearInterval(id);
  }, [running]);

  // ── Ending (idempotent, Requirement 5.6) ──
  const finishedRef = useRef(false);
  useEffect(() => {
    if (!state.ended || finishedRef.current) return;
    finishedRef.current = true;
    markGamePlayed();
    onFinished();
  }, [state.ended, markGamePlayed, onFinished]);

  // ── 3D or text-only ──
  const webgl = useSyncExternalStore(subscribeWebGLProbe, getWebGLProbe, getServerWebGLProbe);
  const [sceneFailure, setSceneFailure] = useState<SceneFailure | null>(null);
  const handleSceneError = useCallback(() => {
    setSceneFailure((f) => f ?? "load-failed");
  }, []);
  const handleContextLost = useCallback(() => {
    console.warn("[game] the WebGL context was lost; switching to the text-only house");
    setSceneFailure((f) => f ?? "context-lost");
  }, []);

  const textOnly = webgl === false || sceneFailure !== null;
  const showScene = webgl === true && sceneFailure === null && prefs !== null;

  // ── Scene_Ready_Signal (Requirement 30.2) ──
  // "true" only once the Scene reports a first frame for the current frame key,
  // so it reads "false" again the moment the beat or room changes. The
  // text-only house has no frames to wait for, so it is always "true" there.
  const frameKey = sceneFrameKey(state);
  const [readyFrameKey, setReadyFrameKey] = useState<string | null>(null);
  const handleFirstFrame = useCallback((key: string) => setReadyFrameKey(key), []);
  const sceneReady = textOnly || (showScene && readyFrameKey === frameKey);

  return (
    <div
      ref={containerRef}
      data-testid="game-root"
      data-scene-ready={sceneReady ? "true" : "false"}
      data-text-only={textOnly ? "true" : "false"}
      className="flex w-full flex-col gap-4"
    >
      {!textOnly && (
        <div
          className="relative h-[60vh] min-h-72 w-full overflow-hidden rounded-md border border-white/10"
          style={{ backgroundColor: DARK_THEME.page }}
        >
          {showScene && (
            <SceneBoundary onError={handleSceneError}>
              <Suspense fallback={null}>
                <Scene
                  state={state}
                  level={level}
                  prefs={prefs}
                  dispatch={dispatch}
                  running={running}
                  onFirstFrame={handleFirstFrame}
                  onContextLost={handleContextLost}
                />
              </Suspense>
            </SceneBoundary>
          )}
        </div>
      )}
      <Hud state={state} level={level} dispatch={dispatch} textOnly={textOnly} />
    </div>
  );
}
