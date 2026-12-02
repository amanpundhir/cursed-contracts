"use client";

// Scene: the root React Three Fiber <Canvas> for Fine Print Manor.
//
// Loaded only in the browser: GameRoot pulls this file in with React.lazy, and
// GameRoot itself is loaded by GameClient through next/dynamic({ ssr: false }).
// Nothing that runs during SSR or `next build` may import this file
// (Requirements 2.1, 2.5). It is the default export so React.lazy can load it.
//
// What it draws today:
// - At the Arrival: the FrontDoor, the house front at night with the door
//   swinging open (Requirement 7.1). Keyed, so leaving the Arrival unmounts it
//   and R3F disposes its meshes.
// - At the Hallway: the corridor with one glowing door per room, the hallway
//   wall clauses and the Following_Ghosts (Requirements 8.1, 8.3–8.6). Keyed,
//   so leaving the Hallway unmounts it and R3F disposes its meshes.
// - In a Room: the RoomShell with that one room's costume and its ghost
//   encounter (Requirements 12.2, 12.10).
// - In the sunrise beats (bedroomDim, bedroomLit, computer): the
//   SunriseEnding bedroom, one subtree keyed "sunrise" for all three beats,
//   so the curtains and the light animate across them (Requirement 19). No
//   fog and no flashlight there (effects/atmosphere.ts).
// - At the Exit: the ExitScene (hallway/ExitScene.tsx), the FrontDoor again
//   (variant "exit", already open) with the camera backing out down the path
//   and every Following_Ghost (bosses let be in this run, never banished or
//   skipped ones) drifting out of the doorway after it, then the door
//   swinging shut behind them (Requirements 17.1, 17.3). Keyed "exit", so it
//   unmounts cleanly when the run ends.
// - Always: the GuidedCamera, which glides (or, under reduced motion, cuts)
//   to the spawn viewpoint of each Beat / Room and then hands the camera to
//   the player: WASD / arrow walking inside the space's walkable box, pointer
//   lock look, and hover / drag look without the lock (Requirements 9.3, 9.6,
//   22.3, 22.4, 31.3–31.5). See camera/viewpoints.ts and camera/walk.ts.
// - Always: the AimProbe (camera/AimProbe.tsx), which finds the interactive
//   object under the crosshair (or the pointer), reports its prompt and runs
//   it on E (Requirement 31.6).
// - Atmosphere (Requirements 10.1–10.3, 31.7): distance fog per Beat
//   (effects/Fog) and, in every haunted-house Beat, the Flashlight aimed under
//   the pointer, or down the view while locked. GuidedCamera, AimProbe and the
//   Flashlight share one pointer (`pointerRef`) and one look state (`lookRef`).
//
// Pointer Lock (Requirement 31.5): a click that hits no interactive object
// (R3F onPointerMissed) asks for the lock. While locked, the Canvas event
// `compute` raycasts from the screen centre, so a click and the hover glows hit
// what the crosshair shows, and the same onClick handlers run as before.
//
// Quality_Setting (Requirements 10.4, 11.1–11.3, Decision D4): `quality`
// comes from GameRoot's state. qualitySettings(quality) gives the Canvas
// `dpr` and `shadows` props, which R3F re-applies on every render of the
// Canvas (root.configure: setDpr when the ratio differs, shadowMap.enabled
// when `shadows` changes), and whether the EffectComposer (effects/Effects)
// is mounted. Rooms and following ghosts get the quality in their costume
// context. None of this keys the Canvas: a toggle never makes a new canvas,
// so the run, the encounter and the camera pose all carry on.
// <Selection> wraps everything so <NoBloom> meshes (parchment, plaques) can
// register themselves with the bloom; on Low it only holds that list.
//
// Tone mapping (effects/toneMapping.ts): the haunted house uses ACES filmic
// at MANOR_EXPOSURE. On Low the renderer applies it per material; on High the
// EffectComposer forces NoToneMapping and its ToneMapping effect applies ACES
// to the frame instead, so both qualities match. Readable parchment and
// plaques keep toneMapped={false}, and their inks are checked for 4.5:1 after
// ACES as well. The sunrise path stays `flat` (no tone mapping), as designed.
// A playthrough is either all haunted-house beats or all sunrise beats, so the
// choice is fixed for the canvas (R3F applies `flat` only when it changes).
//
// Environment: a very dim procedural environment (effects/ManorEnvironment: a few soft light panels,
// no HDR file, rendered once) gives brass, wood grain and normal maps faint
// real reflections in the dark.
//
// Assets (effects/manorAssets.ts): textures and glTF models load through
// Suspense. Each place, the hand-held Flashlight and the FirstFrameSignal sit
// inside one <Suspense>, so the Scene_Ready_Signal for a place fires only
// after its assets are drawn. The camera stays outside it and glides on while
// a place loads. The Arrival and Hallway assets are preloaded at mount, and
// everything is disposed when the Scene unmounts.
//
// Room lifetime (Requirement 28.3): the room subtree is keyed by room index,
// so entering a room creates its meshes and leaving it unmounts them. R3F then
// disposes every declarative geometry and material; ClausePlane and the
// encounter's plaques dispose their own CanvasTextures in effect cleanups.
//
// Triangle budget (Requirement 28.1): TriangleCounter (bottom of this file)
// writes the triangles drawn per frame onto the Canvas wrapper as
// `data-triangles`, for tests/e2e/game-performance.test.ts.
//
// Lifecycle contract (Requirements 24.2, 25.2, 30.2):
// - `running` false  -> frameloop "never": no frames are drawn.
// - `onFirstFrame(key)` fires once after the first frame drawn for each
//   sceneFrameKey(state) (each beat / room), and again for a fresh canvas.
// - `onContextLost()` fires when the browser drops the live WebGL context.
//   It never fires for the Scene's own, deliberate release on hide/unmount.
// - `onGlideChange(gliding)` reports camera glides (true at the start, false
//   at the end or when the canvas goes away mid-glide). The ready signal does
//   not wait for a glide: it means "the first frame of this Beat is drawn".
// - Hidden by Cache Components' <Activity>, or unmounted: frames stop at once
//   and the canvas is removed, so R3F disposes the renderer and calls
//   forceContextLoss() (see releaseCanvas below). Re-shown: a fresh canvas.

import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from "react";
import {
  Canvas,
  addAfterEffect,
  events as createPointerEvents,
  useFrame,
  useThree,
  type RootState,
} from "@react-three/fiber";
import { Selection } from "@react-three/postprocessing";
import type { LevelDescription, RoomPlan } from "@/lib/types";
import type { Preferences } from "@/lib/session";
import { DARK_THEME } from "@/lib/theme";
import AimProbe from "@/game/camera/AimProbe";
import GuidedCamera from "@/game/camera/GuidedCamera";
import type { LookState, PointerSample } from "@/game/camera/mouseLook";
import { isPointerLockedTo, requestPointerLockSafely } from "@/game/camera/pointerLock";
import { ARRIVAL_VIEWPOINT, DEFAULT_FOV, viewpointFor } from "@/game/camera/viewpoints";
import { MANOR_NIGHT, hasFlashlight, isSunriseBeat } from "@/game/effects/atmosphere";
import Effects from "@/game/effects/Effects";
import Flashlight from "@/game/effects/Flashlight";
import Fog from "@/game/effects/Fog";
import ManorEnvironment from "@/game/effects/ManorEnvironment";
import { disposeManorAssets, preloadManorAssets } from "@/game/effects/manorAssets";
import { qualitySettings } from "@/game/effects/quality";
import { MANOR_EXPOSURE } from "@/game/effects/toneMapping";
import {
  TRIANGLE_COUNTER_PRIORITY,
  shouldPublishTriangles,
} from "@/game/effects/triangleCount";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import type { EncounterView } from "@/game/state/encounter";
import { sceneFrameKey } from "@/game/state/frameKey";
import Encounter from "@/game/ghost/Encounter";
import ExitScene from "@/game/hallway/ExitScene";
import FrontDoor from "@/game/hallway/FrontDoor";
import Hallway from "@/game/hallway/Hallway";
import RoomShell from "@/game/rooms/RoomShell";
import type { Quality } from "@/game/rooms/costume";
import { buildCostumeContext, costumeFor, roomObstacles } from "@/game/rooms/costumes";
import type { WalkObstacle } from "@/game/camera/walk";
import { HALLWAY_OBSTACLES } from "@/game/hallway/hallwayPlaces";
import { BEDROOM_OBSTACLES } from "@/game/sunrise/bedroomLayout";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";
import SunriseEnding from "@/game/sunrise/SunriseEnding";
import { useReducedMotion } from "@/game/useReducedMotion";

export interface SceneProps {
  /** Current playthrough state (from GameRoot's reducer). */
  state: PlaythroughState;
  /** The Level being played. */
  level: LevelDescription;
  /** Comfort preferences from the session (reduced scares, mute, volume). */
  prefs: Preferences;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses (Requirement 6.2). */
  dispatch: Dispatch<GameAction>;
  /** The current ghost encounter phase, owned by GameRoot; null outside a room. */
  encounter?: EncounterView | null;
  /** False stops the frame loop (page hidden, tab hidden, paused). */
  running: boolean;
  /** Quality_Setting from the HUD toggle (GameRoot state, never saved). */
  quality: Quality;
  /** Called once after the first frame drawn for each frame key (Scene_Ready_Signal). */
  onFirstFrame?: (frameKey: string) => void;
  /** Called when the live WebGL context is lost mid-run (switch to the text-only house). */
  onContextLost?: () => void;
  /** Called with true when a camera glide starts and false when it ends. */
  onGlideChange?: (gliding: boolean) => void;
  /**
   * GameRoot's sound host (mute, volume, suspend and close are applied there).
   * Passed to the FrontDoor (creak), the Hallway (drone) and the RoomShell
   * (costume drone). The encounter stinger and chime, and the sunrise alarm
   * and sip, are played by GameRoot (so the text-only house hears them too).
   */
  sound?: GameSound;
  /** The aimed object's prompt (e.g. "Enter the Vampire room"), or null. Called on change only. */
  onAimChange?: (prompt: string | null) => void;
  /** Called when the pointer lock starts (true) or ends (false). */
  onLockChange?: (locked: boolean) => void;
  /** Called once, the first time the player walks, drags or locks the pointer. */
  onEngage?: () => void;
  /** Called with the wall-place index when the player activates a wall clause in the current place. */
  onReadWall?: (index: number) => void;
  /** The "Banish it" rewrites sub-menu, owned by GameRoot and shared with the HUD. */
  rewritesOpen?: boolean;
  /** Opens or closes the shared rewrites sub-menu (from the 3D plaques). */
  onRewritesOpenChange?: (open: boolean) => void;
}

type PointerEventsFactory = typeof createPointerEvents;

/**
 * R3F's pointer events, except that while the pointer is locked to the canvas
 * every event raycasts from the screen centre (the crosshair). Unlocked, the
 * default compute (the pointer's offset in the canvas) runs as before.
 */
const crosshairEvents: PointerEventsFactory = (store) => {
  const base = createPointerEvents(store);
  return {
    ...base,
    compute(event, state, previous) {
      if (isPointerLockedTo(state.gl.domElement)) {
        state.pointer.set(0, 0);
        state.raycaster.setFromCamera(state.pointer, state.camera);
        return;
      }
      base.compute?.(event, state, previous);
    },
  };
};

export default function Scene(props: SceneProps) {
  const { state, level, prefs, dispatch, encounter = null, running, quality, sound = SILENT_SOUND } = props;
  const frameKey = sceneFrameKey(state);
  const reducedMotion = useReducedMotion();
  const settings = qualitySettings(quality);

  // The pointer over the canvas: written by GuidedCamera, read by the Flashlight and AimProbe.
  const pointerRef = useRef<PointerSample | null>(null);
  // Pointer Lock on or off: written by GuidedCamera, read by the Flashlight and AimProbe.
  const lookRef = useRef<LookState>({ locked: false });

  const roomIndex = state.beat === "room" ? state.currentRoomIndex : null;
  const room = roomIndex === null ? undefined : level.rooms[roomIndex];
  // Fixed for the whole playthrough: the haunted house or the sunrise bedroom.
  const manorLook = state.path !== "sunrise";
  const viewpoint = viewpointFor(state);
  // The large props of the current space: the player walks around them and the hand pulls back from them.
  const obstacles = useMemo(() => {
    if (state.beat === "hallway") return HALLWAY_OBSTACLES;
    if (room) return roomObstacles(room.monsterType);
    if (isSunriseBeat(state.beat)) return BEDROOM_OBSTACLES;
    return NO_OBSTACLES;
  }, [state.beat, room]);

  // Bumped whenever the Scene is hidden or torn down, so the next show gets a
  // brand-new <Canvas> (and a brand-new WebGL context) instead of the released one.
  const [canvasGeneration, setCanvasGeneration] = useState(0);

  // Latest callbacks, so long-lived listeners never call a stale prop.
  const callbacksRef = useRef({
    onFirstFrame: props.onFirstFrame,
    onContextLost: props.onContextLost,
    onGlideChange: props.onGlideChange,
    onAimChange: props.onAimChange,
    onLockChange: props.onLockChange,
    onEngage: props.onEngage,
    onReadWall: props.onReadWall,
  });
  useLayoutEffect(() => {
    callbacksRef.current = {
      onFirstFrame: props.onFirstFrame,
      onContextLost: props.onContextLost,
      onGlideChange: props.onGlideChange,
      onAimChange: props.onAimChange,
      onLockChange: props.onLockChange,
      onEngage: props.onEngage,
      onReadWall: props.onReadWall,
    };
  });

  const rootRef = useRef<RootState | null>(null);
  const detachLostListenerRef = useRef<(() => void) | null>(null);

  const handleCreated = useCallback((root: RootState) => {
    detachLostListenerRef.current?.();
    const canvas = root.gl.domElement;
    const onLost = () => callbacksRef.current.onContextLost?.();
    canvas.addEventListener("webglcontextlost", onLost);
    detachLostListenerRef.current = () => canvas.removeEventListener("webglcontextlost", onLost);
    // TriangleCounter resets the renderer's stats once per frame itself, so
    // they add up every render() of a frame (composer passes included).
    root.gl.info.autoReset = false;
    rootRef.current = root;
  }, []);

  // The exposure only matters with tone mapping on (the haunted house); the
  // flat sunrise canvas ignores it.
  const manorLookRef = useRef(manorLook);
  const handleCreatedWithExposure = useCallback(
    (root: RootState) => {
      root.gl.toneMappingExposure = manorLookRef.current ? MANOR_EXPOSURE : 1;
      handleCreated(root);
    },
    [handleCreated],
  );

  // Start downloading the Arrival and Hallway assets at once, so "Skip intro"
  // finds the hallway cached (the sunrise path uses none of them).
  useEffect(() => {
    if (!manorLookRef.current) {
      preloadManorAssets("bedroom");
      return;
    }
    preloadManorAssets("arrival");
    preloadManorAssets("hallway");
  }, []);

  // In the hallway, start fetching this level's rooms, so a door opens onto a
  // room that is (nearly) ready. Only this level's rooms, never the others.
  const roomTypesKey = level.rooms.map((r) => r.monsterType).join(",");
  const inHallway = state.beat === "hallway";
  useEffect(() => {
    if (!inHallway) return;
    for (const type of roomTypesKey.split(",")) {
      if (type === "Vampire" || type === "Zombie" || type === "Phantom" || type === "Mummy" || type === "Werewolf") {
        preloadManorAssets(type);
      }
    }
  }, [inHallway, roomTypesKey]);

  const handleFirstFrame = useCallback((key: string) => {
    callbacksRef.current.onFirstFrame?.(key);
  }, []);

  const handleGlideChange = useCallback((gliding: boolean) => {
    callbacksRef.current.onGlideChange?.(gliding);
  }, []);
  const handleAimChange = useCallback((prompt: string | null) => {
    callbacksRef.current.onAimChange?.(prompt);
  }, []);
  const handleLockChange = useCallback((locked: boolean) => {
    callbacksRef.current.onLockChange?.(locked);
  }, []);
  const handleEngage = useCallback(() => {
    callbacksRef.current.onEngage?.();
  }, []);
  const handleReadWall = useCallback((index: number) => {
    callbacksRef.current.onReadWall?.(index);
  }, []);

  // A left click on empty scene (no interactive object hit) asks for the pointer lock.
  const handlePointerMissed = useCallback((event: MouseEvent) => {
    if (event.type !== "click" || event.button !== 0) return;
    const canvas = rootRef.current?.gl.domElement;
    if (!canvas || isPointerLockedTo(canvas)) return;
    requestPointerLockSafely(canvas);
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
      // 4. Free the cached models and textures; a new canvas loads them again.
      disposeManorAssets();
    };
  }, []);

  return (
    <Canvas
      key={canvasGeneration}
      data-testid="game-scene"
      aria-hidden="true"
      frameloop={running ? "always" : "never"}
      dpr={settings.dpr}
      shadows={settings.shadows ? "percentage" : false}
      flat={!manorLook}
      gl={{ antialias: true }}
      camera={{ position: [...ARRIVAL_VIEWPOINT.position], fov: DEFAULT_FOV, near: 0.05, far: 100 }}
      events={crosshairEvents}
      onCreated={handleCreatedWithExposure}
      onPointerMissed={handlePointerMissed}
    >
      <Selection>
        <color attach="background" args={[manorLook ? MANOR_BACKGROUND : DARK_THEME.page]} />
        <Fog beat={state.beat} />
        {manorLook && <ManorEnvironment />}
        <GuidedCamera
          viewpoint={viewpoint}
          viewKey={frameKey}
          beat={state.beat}
          reducedMotion={reducedMotion}
          onGlideChange={handleGlideChange}
          pointerRef={pointerRef}
          lookRef={lookRef}
          onLockChange={handleLockChange}
          onEngage={handleEngage}
          obstacles={obstacles}
        />
        {/* After GuidedCamera, so both aim from this frame's camera pose. */}
        <AimProbe pointerRef={pointerRef} lookRef={lookRef} onAimChange={handleAimChange} />
        {/* Everything that may load assets, and the ready signal that waits for them. */}
        <Suspense fallback={null}>
        {hasFlashlight(state.beat) && (
          <Flashlight
            pointerRef={pointerRef}
            lookRef={lookRef}
            reducedMotion={reducedMotion}
            space={viewpoint.space}
            shadows={settings.shadows}
            dust={settings.composer && !reducedMotion}
            obstacles={obstacles}
          />
        )}
        {state.beat === "arrival" && (
          <FrontDoor
            key="arrival"
            variant="arrival"
            open="auto"
            reducedMotion={reducedMotion}
            reducedScares={prefs.reducedScares}
            sound={sound}
          />
        )}
        {state.beat === "hallway" && (
          <Hallway
            key="hallway"
            level={level}
            state={state}
            reducedScares={prefs.reducedScares}
            reducedMotion={reducedMotion}
            quality={quality}
            dispatch={dispatch}
            sound={sound}
            onReadWall={handleReadWall}
          />
        )}
        {roomIndex !== null && room && (
          <RoomStage
            key={`room-${roomIndex}`}
            roomIndex={roomIndex}
            room={room}
            reducedScares={prefs.reducedScares}
            reducedMotion={reducedMotion}
            quality={quality}
            encounter={encounter}
            dispatch={dispatch}
            sound={sound}
            onReadWall={handleReadWall}
            rewritesOpen={props.rewritesOpen}
            onRewritesOpenChange={props.onRewritesOpenChange}
          />
        )}
        {state.beat === "exit" && (
          <ExitScene
            key="exit"
            level={level}
            state={state}
            reducedMotion={reducedMotion}
            reducedScares={prefs.reducedScares}
            quality={quality}
            sound={sound}
          />
        )}
        {/* One subtree for all three sunrise beats, so the curtains and the light carry on between them. */}
        {isSunriseBeat(state.beat) && (
          <SunriseEnding
            key="sunrise"
            state={state}
            dispatch={dispatch}
            reducedMotion={reducedMotion}
            reducedScares={prefs.reducedScares}
            quality={quality}
          />
        )}
        <FirstFrameSignal frameKey={frameKey} onFirstFrame={handleFirstFrame} />
        </Suspense>
        {/* High only. Mounting / unmounting builds / disposes the composer; the Canvas stays. */}
        {settings.composer && <Effects toneMapping={manorLook} />}
        <TriangleCounter frameKey={frameKey} />
      </Selection>
    </Canvas>
  );
}

/** No props to walk around (the Arrival and the Exit only glide). */
const NO_OBSTACLES: readonly WalkObstacle[] = [];

/** The colour beyond the fog in the haunted house (the fog fades into it). */
const MANOR_BACKGROUND = MANOR_NIGHT;
interface RoomStageProps {
  roomIndex: number;
  room: RoomPlan;
  reducedScares: boolean;
  reducedMotion: boolean;
  quality: Quality;
  encounter: EncounterView | null;
  dispatch: Dispatch<GameAction>;
  sound: GameSound;
  onReadWall: (index: number) => void;
  rewritesOpen?: boolean;
  onRewritesOpenChange?: (open: boolean) => void;
}

/**
 * The current room only (Requirement 12.10): the RoomShell with the one
 * costume for room.monsterType (Requirement 12.2) and, while the encounter
 * belongs to this room, the ghost encounter in the shell's ghost slot.
 * Keyed by room index in the Scene, so each room gets fresh meshes.
 */
function RoomStage({
  roomIndex,
  room,
  reducedScares,
  reducedMotion,
  quality,
  encounter,
  dispatch,
  sound,
  onReadWall,
  rewritesOpen,
  onRewritesOpenChange,
}: RoomStageProps) {
  const costume = costumeFor(room.monsterType);
  const severity = room.bossFinding.severity;
  // Rebuilt when a comfort setting or the quality changes, so live toggles
  // reach every slot (Requirements 11.3, 22.6) without remounting the room.
  const ctx = useMemo(
    () => buildCostumeContext({ monsterType: room.monsterType, severity, reducedScares, reducedMotion, quality }),
    [room.monsterType, severity, reducedScares, reducedMotion, quality],
  );

  const active = encounter !== null && encounter.roomIndex === roomIndex ? encounter : null;
  const showParchment = active !== null && active.phase !== "rising";

  return (
    <RoomShell
      room={room}
      costume={costume}
      ctx={ctx}
      showParchment={showParchment}
      sound={sound}
      onReadWall={onReadWall}
    >
      {active && (
        <Encounter
          boss={room.bossFinding}
          ctx={ctx}
          Feature={costume.GhostFeature}
          phase={active.phase}
          phaseDurationSec={active.phaseDurationSec}
          dispatch={dispatch}
          rewritesOpen={rewritesOpen}
          onRewritesOpenChange={onRewritesOpenChange}
        />
      )}
    </RoomShell>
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

/**
 * Triangle budget probe (Requirement 28.1). Writes, on the Canvas wrapper
 * (data-testid="game-scene"):
 * - `data-triangles`: every triangle drawn in one whole frame (scene, shadow
 *   maps and postprocessing passes), from `renderer.info.render.triangles`;
 * - `data-triangles-frame`: the frame key that frame showed ("hallway:-", "room:1", …);
 * - `data-triangles-sample`: a counter bumped on each write, so a test can wait for a fresh one.
 *
 * `info.autoReset` is turned off in handleCreated and `info.reset()` is called here, once per
 * frame, before anything else runs or renders (see effects/triangleCount.ts
 * for why). The value is read just before that reset, so it is the previous
 * frame's total. It is written straight to the DOM, never into React state,
 * and only at a new frame key or every TRIANGLE_PUBLISH_INTERVAL_FRAMES frames.
 */
function TriangleCounter({ frameKey }: { frameKey: string }) {
  const keyRef = useRef(frameKey);
  useLayoutEffect(() => {
    keyRef.current = frameKey;
  });
  const statsRef = useRef({
    drawnKey: null as string | null,
    publishedKey: null as string | null,
    frames: 0,
    sample: 0,
  });

  useFrame(({ gl }) => {
    const info = gl.info;
    const stats = statsRef.current;
    if (stats.drawnKey !== null) {
      stats.frames += 1;
      if (shouldPublishTriangles(stats.frames, stats.drawnKey, stats.publishedKey)) {
        const target = gl.domElement.closest<HTMLElement>('[data-testid="game-scene"]') ?? gl.domElement;
        stats.sample += 1;
        target.setAttribute("data-triangles", String(info.render.triangles));
        target.setAttribute("data-triangles-frame", stats.drawnKey);
        target.setAttribute("data-triangles-sample", String(stats.sample));
        stats.publishedKey = stats.drawnKey;
        stats.frames = 0;
      }
    }
    info.reset();
    // The scene committed for this key is what this frame is about to draw.
    stats.drawnKey = keyRef.current;
  }, TRIANGLE_COUNTER_PRIORITY);

  return null;
}
