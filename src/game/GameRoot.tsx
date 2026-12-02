"use client";

// GameRoot: holds one playthrough of Fine Print Manor.
//
// - One useReducer(playthroughReducer) and one wrapped dispatcher (`act`),
//   shared by the HUD and the Scene (Requirement 6.2).
// - Owns the ghost encounter phase (rising → choosing → dissolving/attaching),
//   see "Encounter" below. A banish or let-it-be reaches the reducer only after
//   its outro has played.
// - Owns the timers: Arrival and Exit auto-advance (Requirements 7.4, 17.3)
//   and the 1-second Play_Clock tick, all paused while the tab is hidden.
// - Saves each accepted boss choice once: recordBanish / recordLetItBe
//   (Requirements 4.7, 5.1-5.4), see "Session writes" below.
// - Ends the run once: markGamePlayed(), then onFinished() (Requirements 5.5,
//   5.6). The app wrapper (GameClient) does the navigation.
// - Lazy-loads the 3D Scene, and falls back to the Text_Only_House (HUD only)
//   when WebGL is missing, when the Scene chunk fails to load, or when the
//   WebGL context is lost mid-run (Requirements 25.1, 25.2, 25.4).
// - Full screen (Requirement 31.1, 31.2): while the 3D house runs, the game
//   root is a fixed layer over the whole viewport (100vw × 100dvh) with the
//   HUD overlaid on the canvas. It sets data-game-fullscreen="true" on <html>
//   while shown, which hides the site header (globals.css), so the
//   Comfort_Controls the app hands in (`comfortControls`) appear only once, in
//   the game's top bar. The Text_Only_House stays a normal scrollable page
//   under the site header.
// - First person (Requirement 31): holds what the HUD shows about it, all
//   reported by the Scene: the aim prompt, whether the pointer is locked, and
//   whether the player has engaged yet. A wall clause activated in 3D opens
//   "Read the walls" at that clause (and frees the cursor to read it).
//
// This file must not import Three.js: GameClient loads it with
// next/dynamic({ ssr: false }), and Scene.tsx (the only Three.js entry point)
// arrives in its own chunk through React.lazy. If that chunk fails, the HUD
// here is already on screen and runs the text-only house.
//
// Cache Components (<Activity>) and Decision D7, in short:
// - Hiding the page runs every effect cleanup below: timers are cleared, the
//   container ref detaches (running -> false), and Scene's own cleanup stops
//   its frame loop and releases the WebGL context. The sound host's cleanup
//   closes the Sound_Engine at once (see useGameSound).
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
import { INITIAL_QUALITY, type Quality } from "@/game/effects/quality";
import Hud from "@/game/hud/Hud";
import { PART_BUDGET } from "@/game/logic/scriptedTime";
import type { GameAction } from "@/game/state/actions";
import {
  encounterPhaseDurationSec,
  isOutroPhase,
  outroPhaseFor,
  type ComfortTiming,
  type EncounterAction,
  type EncounterPhase,
  type EncounterView,
} from "@/game/state/encounter";
import { sceneFrameKey } from "@/game/state/frameKey";
import { initialState, type PlaythroughState } from "@/game/state/playthrough";
import { playthroughReducer } from "@/game/state/reducer";
import { sessionWriteFor } from "@/game/state/sessionWrites";
import type { GameSound } from "@/game/sound/GameSound";
import { SoundHost } from "@/game/sound/soundHost";
import { useReducedMotion } from "@/game/useReducedMotion";
import { hasWebGL } from "@/game/webgl/probe";
import { releasePointerLock } from "@/game/camera/pointerLock";
import type { WallFocusRequest } from "@/game/hud/ReadTheWalls";

// The only path to Three.js. Loaded on first render of a Scene, in its own chunk.
const Scene = lazy(() => import("./Scene"));

export interface GameRootProps {
  /** The Level being played (from the active session). */
  level: LevelDescription;
  /** Called once when the run ends, after markGamePlayed(). The app navigates. */
  onFinished: () => void;
  /**
   * The app's Comfort_Controls, shown in the full-screen top bar (the site
   * header that normally holds them is hidden then). A slot, so src/game/
   * never imports src/app/.
   */
  comfortControls?: ReactNode;
}

/**
 * Remount boundary for Decision D7. Every hide by <Activity> (and every change
 * of Level) gives the inner GameRun a new key, so its reducer, guards, timers
 * and fallback state all start fresh on the next visit.
 */
export default function GameRoot({ level, onFinished, comfortControls }: GameRootProps) {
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

  const sound = useGameSound();

  return (
    <GameRun
      key={run.visit}
      level={level}
      onFinished={onFinished}
      sound={sound}
      comfortControls={comfortControls}
    />
  );
}

// ── Sound (Requirements 23.3–23.5, 24.1) ───────────────────────────

/**
 * One SoundHost per mounted GameRoot, handed down as the `sound` prop.
 * - Mute / volume / reduced scares go to the engine on every change (it ramps
 *   the master gain in about 90 ms, inside the 200 ms of Requirement 23.4).
 *   This layout effect is declared first, so the prefs are in place before the
 *   engine is activated below.
 * - Shown: activate (unlock listeners on window; unlock at once when the page
 *   already has a user activation). Hidden by <Activity> or unmounted: the
 *   cleanup closes the engine synchronously, so every sound stops at once
 *   (Requirement 24.1). The next show makes a fresh engine, as D7 makes a fresh run.
 * - Tab hidden / shown (visibilitychange): suspend / resume the same engine.
 */
function useGameSound(): GameSound {
  const [host] = useState(() => new SoundHost());

  const prefs = useSessionState()?.preferences ?? null;
  const muted = prefs?.muted;
  const volume = prefs?.volume;
  const reducedScares = prefs?.reducedScares;
  useLayoutEffect(() => {
    if (muted === undefined || volume === undefined || reducedScares === undefined) return;
    host.setPrefs({ muted, volume, reducedScares });
  }, [host, muted, volume, reducedScares]);

  useLayoutEffect(() => {
    const onVisibility = () => {
      host.setDocumentHidden(document.visibilityState === "hidden", hasUserActivation());
    };
    onVisibility();
    host.activate(window, hasUserActivation());
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      host.release();
    };
  }, [host]);

  return host;
}

/** True once the player has clicked or pressed a key on this page (the browser then allows audio). */
function hasUserActivation(): boolean {
  try {
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } };
    return nav.userActivation?.hasBeenActive === true;
  } catch {
    return false;
  }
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

/** The encounter as GameRun holds it: the public view plus the choice waiting for its outro. */
interface EncounterRun {
  roomIndex: number;
  phase: EncounterPhase;
  /** Set during "dissolving" / "attaching": the action sent to the reducer when the outro ends. */
  pending?: EncounterAction;
}

/** The room the encounter belongs to right now, or null outside a room. */
function encounterRoomOf(state: PlaythroughState): number | null {
  return state.beat === "room" ? state.currentRoomIndex : null;
}

interface GameRunProps extends GameRootProps {
  /** GameRoot's sound host, passed on to the Scene. */
  sound: GameSound;
}

function GameRun({ level, onFinished, sound, comfortControls }: GameRunProps) {
  const [state, dispatch] = useReducer(playthroughReducer, level, initialState);
  const session = useSessionState();
  const prefs = session?.preferences ?? null;
  const { markGamePlayed, recordBanish, recordLetItBe } = useSessionActions();

  // Comfort settings that change encounter timing, read live (Requirement 22.6).
  const reducedScares = prefs?.reducedScares ?? false;
  const reducedMotion = useReducedMotion();

  // Quality_Setting (Requirements 11.1–11.3, Decision D4): this run's memory
  // only, never the session. It starts at High; a D7 remount (a new visit)
  // starts at High again. Changing it re-renders the Scene with new props;
  // the reducer state, the encounter and the camera are untouched.
  const [quality, setQuality] = useState<Quality>(INITIAL_QUALITY);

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

  // ── Encounter (Requirements 14.1–14.7, 22.1, 22.2) ──
  // Entering a room starts "rising"; after riseDurationSec it becomes
  // "choosing". A banish / let-it-be picked while choosing (from the HUD or the
  // Scene, both through `act`) starts its outro, "dissolving" or "attaching",
  // and only when the outro ends is the action sent to the reducer. The reducer
  // then moves on to the Hallway (or Exit) at once, which ends the encounter.
  // Both phase timers are pausable, so a hidden tab or page freezes them.
  const encounterRoom = encounterRoomOf(state);
  const [storedEncounter, setStoredEncounter] = useState<EncounterRun | null>(null);
  // A new room (or leaving the room) resets the encounter. React's "adjust
  // state while rendering" pattern: one extra render, no effect, no flash.
  if ((storedEncounter?.roomIndex ?? null) !== encounterRoom) {
    setStoredEncounter(encounterRoom === null ? null : { roomIndex: encounterRoom, phase: "rising" });
  }
  const encounter: EncounterRun | null =
    encounterRoom === null
      ? null
      : storedEncounter?.roomIndex === encounterRoom
        ? storedEncounter
        : { roomIndex: encounterRoom, phase: "rising" };

  const comfort: ComfortTiming = { reducedScares, reducedMotion };
  const phaseDurationSec = encounter ? encounterPhaseDurationSec(encounter.phase, comfort) : 0;

  // The latest state and encounter, for `act` and the timer callbacks, which
  // must stay stable. `act` also writes the encounter here at once, so two
  // clicks in one frame cannot both start an outro.
  const latestRef = useRef({ state, encounter });
  useLayoutEffect(() => {
    latestRef.current = { state, encounter };
  });

  // ── Camera glides (Requirement 9.6) ──
  // The Scene's GuidedCamera reports when a glide starts and ends. While one
  // is in progress, `act` drops "enter-room" and "skip-room", so two glides
  // never overlap. The reducer stays timing-free. The callback writes the ref
  // at once (a click in the same frame is already gated); the layout effect
  // further down keeps it equal to `cameraGliding`, which is never true in the
  // text-only house.
  const [gliding, setGliding] = useState(false);
  const glidingRef = useRef(false);
  const handleGlideChange = useCallback((next: boolean) => {
    glidingRef.current = next;
    setGliding(next);
  }, []);

  const finishRise = useCallback(() => {
    const current = latestRef.current.encounter;
    if (!current || current.phase !== "rising") return;
    const next: EncounterRun = { roomIndex: current.roomIndex, phase: "choosing" };
    latestRef.current.encounter = next;
    setStoredEncounter(next);
  }, []);

  const finishOutro = useCallback(() => {
    const { state: latest, encounter: current } = latestRef.current;
    if (!current || !isOutroPhase(current.phase) || !current.pending) return;
    if (encounterRoomOf(latest) !== current.roomIndex) return;
    const pending = current.pending;
    if (playthroughReducer(latest, pending) === latest) {
      // Defensive: the reducer would refuse it now, so offer the choice again.
      const back: EncounterRun = { roomIndex: current.roomIndex, phase: "choosing" };
      latestRef.current.encounter = back;
      setStoredEncounter(back);
      return;
    }
    // The reducer leaves the room, which resets the encounter on the next render.
    dispatch(pending);
  }, []);

  const risePhaseKey =
    encounter?.phase === "rising" ? `rise:${encounter.roomIndex}` : null;
  const outroPhaseKey =
    encounter && isOutroPhase(encounter.phase) ? `${encounter.phase}:${encounter.roomIndex}` : null;
  usePausableTimeout(risePhaseKey, running, phaseDurationSec * 1000, finishRise);
  usePausableTimeout(outroPhaseKey, running, phaseDurationSec * 1000, finishOutro);

  // Encounter sounds live here, not in the 3D Encounter, so the text-only
  // house and the 3D house play exactly the same cues, once each: the stinger
  // as a ghost starts rising (the engine skips it under Reduced_Scares,
  // Requirement 22.1) and the chime as a banished ghost starts dissolving.
  // Keyed on the phase, so a pause or a re-render never replays them.
  const chimePhaseKey =
    encounter?.phase === "dissolving" ? `dissolving:${encounter.roomIndex}` : null;
  useEffect(() => {
    if (risePhaseKey !== null) sound.play("stinger");
  }, [risePhaseKey, sound]);
  useEffect(() => {
    if (chimePhaseKey !== null) sound.play("chime");
  }, [chimePhaseKey, sound]);

  // Sunrise sounds live here too, for the same reason (Requirement 19.7): the
  // alarm loop rings while the bedroom is dim and stops when the curtains open
  // (the beat moves on), the run ends, or GameRun unmounts (the cleanup is the
  // loop's stop function). The sip plays once, when the reducer accepts a drink
  // (coffeeDrunk turns false → true), whether from the mug or the HUD button;
  // a run that starts with the coffee already drunk plays nothing.
  const alarmRinging = state.beat === "bedroomDim" && !state.ended;
  useEffect(() => {
    if (!alarmRinging) return;
    return sound.startLoop("alarm");
  }, [alarmRinging, sound]);
  const coffeeDrunkRef = useRef(state.coffeeDrunk);
  useEffect(() => {
    if (state.coffeeDrunk && !coffeeDrunkRef.current) sound.play("sip");
    coffeeDrunkRef.current = state.coffeeDrunk;
  }, [state.coffeeDrunk, sound]);

  /**
   * The dispatcher the HUD and the Scene share. It gates the two encounter
   * choices on the phase and plays their outro first; every other action goes
   * straight to the reducer.
   * - banish / let-it-be: only while "choosing" in the current room, and only
   *   when the reducer would accept it (e.g. a valid "Rewrite n"). Ignored
   *   while rising and during the outro.
   * - enter-room: ignored while the camera glides (Requirement 9.6).
   * - skip-room: ignored while the camera glides, and during the outro (the
   *   choice is already made).
   * - leave-early / end: always immediate, never a trap. Leaving during an
   *   outro drops the pending choice, so nothing is written.
   */
  const act = useCallback((action: GameAction) => {
    const { state: latest, encounter: current } = latestRef.current;
    switch (action.type) {
      case "enter-room":
        if (glidingRef.current) return;
        break;
      case "banish":
      case "let-it-be": {
        if (!current || current.phase !== "choosing") return;
        if (encounterRoomOf(latest) !== current.roomIndex) return;
        if (playthroughReducer(latest, action) === latest) return;
        const next: EncounterRun = {
          roomIndex: current.roomIndex,
          phase: outroPhaseFor(action.type),
          pending: action,
        };
        latestRef.current.encounter = next;
        setStoredEncounter(next);
        return;
      }
      case "skip-room":
        if (glidingRef.current) return;
        if (current && isOutroPhase(current.phase)) return;
        break;
      case "leave-early":
        if (current?.pending) {
          // Drop the pending choice before the reducer leaves the room.
          latestRef.current.encounter = { roomIndex: current.roomIndex, phase: current.phase };
        }
        break;
      default:
        break;
    }
    dispatch(action);
  }, []);

  const encounterView: EncounterView | null = encounter
    ? { roomIndex: encounter.roomIndex, phase: encounter.phase, phaseDurationSec }
    : null;

  // ── "Banish it" rewrites sub-menu, shared by the HUD and the 3D plaques ──
  // One state for both, so opening (or "Back") in either place shows in the
  // other at once. It belongs to one room and phase: the stored key no longer
  // matches as soon as the room changes or the phase leaves "choosing", so the
  // menu is closed again without an effect.
  const rewritesKey =
    encounter && encounter.phase === "choosing" ? `${encounter.roomIndex}:${encounter.phase}` : null;
  const [rewritesMenu, setRewritesMenu] = useState<{ key: string | null; open: boolean }>({
    key: null,
    open: false,
  });
  const rewritesOpen = rewritesKey !== null && rewritesMenu.key === rewritesKey && rewritesMenu.open;
  const handleRewritesOpenChange = useCallback((open: boolean) => {
    const current = latestRef.current.encounter;
    if (!current || current.phase !== "choosing") return;
    setRewritesMenu({ key: `${current.roomIndex}:${current.phase}`, open });
  }, []);

  // ── Session writes for boss choices (Requirements 4.7, 5.1–5.4) ──
  // Driven by the reducer's output, not by the dispatched action: a room's
  // entry in state.choices appears only when the reducer ACCEPTED a banish or
  // let-it-be, and the reducer never changes or removes it afterwards. So a
  // rejected or repeated action (same state returned) writes nothing, and
  // skips / leaving early (no choice recorded) write nothing.
  // `writtenRoomsRef` makes each room write at most once for this run, even
  // when StrictMode runs this effect twice. A D7 remount is a new GameRun with
  // empty choices, so it writes nothing either. This effect sits above the
  // ending effect so a write always lands before markGamePlayed().
  const writtenRoomsRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    const written = writtenRoomsRef.current;
    for (const [key, choice] of Object.entries(state.choices)) {
      const roomIndex = Number(key);
      if (written.has(roomIndex)) continue;
      written.add(roomIndex);
      const write = sessionWriteFor(level, roomIndex, choice);
      if (write.kind === "banish") {
        recordBanish(write.findingIndex, write.rewriteIndex);
      } else if (write.kind === "let-it-be") {
        recordLetItBe(write.findingIndex);
      } else {
        // No contract text in the message (Requirement 4.7).
        console.warn("[game] boss finding not found in allFindings; choice not saved");
      }
    }
  }, [state.choices, level, recordBanish, recordLetItBe]);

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

  // Only a mounted 3D Scene can glide; the text-only house never does.
  const cameraGliding = gliding && showScene;
  useLayoutEffect(() => {
    glidingRef.current = cameraGliding;
  }, [cameraGliding]);

  // ── Scene_Ready_Signal (Requirement 30.2) ──
  // "true" only once the Scene reports a first frame for the current frame key,
  // so it reads "false" again the moment the beat or room changes. The
  // text-only house has no frames to wait for, so it is always "true" there.
  // It does not wait for the camera glide: the first frame of a room shows the
  // doorway view (the start of the glide). `data-camera-gliding` tells tests
  // when the camera has arrived (and room changes are accepted again).
  const frameKey = sceneFrameKey(state);
  const [readyFrameKey, setReadyFrameKey] = useState<string | null>(null);
  const handleFirstFrame = useCallback((key: string) => setReadyFrameKey(key), []);
  const sceneReady = textOnly || (showScene && readyFrameKey === frameKey);

  // ── Full screen (Requirement 31.1, 31.2) ──
  const immersive = !textOnly && showScene;
  useLayoutEffect(() => {
    if (!immersive) return;
    const html = document.documentElement;
    html.dataset.gameFullscreen = "true";
    return () => {
      delete html.dataset.gameFullscreen;
    };
  }, [immersive]);

  // ── First person (Requirement 31) ──
  // The Scene reports these on change only; they never touch the reducer.
  const [aimPrompt, setAimPrompt] = useState<string | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const handleEngage = useCallback(() => setEngaged(true), []);

  // A wall clause activated in 3D opens "Read the walls" at it. The request
  // belongs to one place: a new beat or room drops it (React's "adjust state
  // while rendering" pattern), so revisiting the hallway never reopens it.
  const [wallFocus, setWallFocus] = useState<(WallFocusRequest & { key: string }) | null>(null);
  if (wallFocus !== null && wallFocus.key !== frameKey) setWallFocus(null);
  const handleReadWall = useCallback((index: number) => {
    // Free the cursor, so the player can read and scroll the list.
    releasePointerLock();
    const key = sceneFrameKey(latestRef.current.state);
    setWallFocus((prev) => ({ key, index, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);
  const hudWallFocus = wallFocus !== null && wallFocus.key === frameKey ? wallFocus : null;

  return (
    <div
      ref={containerRef}
      data-testid="game-root"
      data-scene-ready={sceneReady ? "true" : "false"}
      data-text-only={textOnly ? "true" : "false"}
      data-camera-gliding={cameraGliding ? "true" : "false"}
      data-pointer-locked={pointerLocked ? "true" : "false"}
      className={
        immersive
          ? "fixed inset-0 z-40 h-dvh w-screen overflow-hidden"
          : "flex w-full flex-col gap-4"
      }
      style={immersive ? { backgroundColor: DARK_THEME.page } : undefined}
    >
      {immersive && (
        <div className="absolute inset-0 select-none">
          <SceneBoundary onError={handleSceneError}>
            <Suspense fallback={null}>
              <Scene
                state={state}
                level={level}
                prefs={prefs}
                dispatch={act}
                encounter={encounterView}
                running={running}
                quality={quality}
                onFirstFrame={handleFirstFrame}
                onContextLost={handleContextLost}
                onGlideChange={handleGlideChange}
                sound={sound}
                onAimChange={setAimPrompt}
                onLockChange={setPointerLocked}
                onEngage={handleEngage}
                onReadWall={handleReadWall}
                rewritesOpen={rewritesOpen}
                onRewritesOpenChange={handleRewritesOpenChange}
              />
            </Suspense>
          </SceneBoundary>
        </div>
      )}
      <Hud
        state={state}
        level={level}
        dispatch={act}
        encounter={encounterView}
        textOnly={textOnly}
        quality={quality}
        onQualityChange={setQuality}
        immersive={immersive}
        comfortControls={immersive ? comfortControls : undefined}
        aimPrompt={immersive ? aimPrompt : null}
        pointerLocked={immersive && pointerLocked}
        engaged={engaged}
        wallFocus={hudWallFocus}
        rewritesOpen={rewritesOpen}
        onRewritesOpenChange={handleRewritesOpenChange}
      />
    </div>
  );
}
