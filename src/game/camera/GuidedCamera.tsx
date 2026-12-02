"use client";

// GuidedCamera: the first-person camera of Fine Print Manor
// (Requirements 9.3, 9.6, 22.3, 22.4, 31.3–31.5).
//
// Two modes, one after the other in every space:
// 1. Glide. A new `viewKey` (new Beat or Room) plans a glide to the space's
//    spawn viewpoint (viewpoints.ts): at most 3 s with ease-in-out, or a cut
//    under reduced motion. A key change mid-glide (or mid-walk) plans from the
//    current pose, so two glides never run at once. `onGlideChange(true)` when
//    a glide starts, `onGlideChange(false)` when it ends (and on unmount
//    mid-glide); a cut reports nothing. GameRoot uses this to drop room
//    changes mid-glide (Requirement 9.6), and it drives data-camera-gliding.
// 2. Player. When the glide ends (or at once after a cut) the camera is the
//    player's: a position and a heading (yaw, pitch) starting at the spawn.
//    - Walking (walk.ts): W A S D or the arrow keys at 3.2 m/s, around the space's large props, clamped to the
//      space's walkable box. Off in spaces without a box (the entrance, so the
//      Arrival and the Exit), and while the focused element owns the keys (a
//      form field, the walls drawer, the rewrite menu).
//    - Pointer-lock look: Scene requests the lock when the player clicks empty
//      scene. While locked, mouse movement turns the heading all the way round
//      (pitch clamped), and Esc (the browser) releases it.
//    - Without the lock: the old hover look (mouseLook.ts: an eased turn of at
//      most ±20° / ±10° towards the pointer, off under reduced motion) on top
//      of the heading, plus drag look (hold the left button and move).
//      Pointer-lock and drag look are the player's own hand, so they stay on
//      under reduced motion; only the automatic hover turn is switched off.
//
// The pointer is written to the Scene's shared `pointerRef` (null = outside
// the canvas, not moved since this viewpoint, or locked), which the Flashlight
// and AimProbe read too. `lookRef.current.locked` tells them about the lock.
//
// The camera is only changed inside useFrame (the frame loop's own state),
// never during render. Glide progress and walking use the frame delta, capped
// per frame, so a paused frame loop (hidden tab) pauses both.
//
// For the e2e tests, the player's position and yaw are written straight to the
// Canvas wrapper (data-testid="game-scene") as `data-player-position`
// ("x,y,z", 2 decimals) and `data-player-yaw` (degrees), only when they change.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils, type PerspectiveCamera } from "three";
import {
  planGlide,
  poseAt,
  type CameraPose,
  type GlidePlan,
  type Vec3,
  type Viewpoint,
} from "@/game/camera/viewpoints";
import {
  activePointer,
  followLook,
  mouseLookAngles,
  type LookState,
  type MouseLookAngles,
  type PointerSample,
} from "@/game/camera/mouseLook";
import {
  NO_KEYS,
  WALK_BOUNDS,
  canWalk,
  headingOf,
  lookTargetFrom,
  moveKeyFor,
  turnHeading,
  walkStepAround,
  type Heading,
  type MoveKeys,
  type WalkObstacle,
} from "@/game/camera/walk";
import { focusOwnsKeys, isPointerLockedTo, releasePointerLock } from "@/game/camera/pointerLock";
import type { Beat } from "@/game/state/playthrough";

export interface GuidedCameraProps {
  /** The spawn viewpoint for the current Beat / Room (viewpointFor(state)). */
  viewpoint: Viewpoint;
  /** Changes exactly when a new move is due (the Scene frame key). */
  viewKey: string;
  /** The current Beat (walking is off in the Arrival and the Exit). */
  beat: Beat;
  /** Reduced_Motion: cuts instead of glides, and no automatic hover look. */
  reducedMotion: boolean;
  /** true when a glide starts, false when it ends. */
  onGlideChange?: (gliding: boolean) => void;
  /**
   * Where GuidedCamera writes the pointer it tracks over the canvas (null =
   * outside the canvas, not moved since this viewpoint, or locked). Shared with
   * the Flashlight and AimProbe.
   */
  pointerRef: RefObject<PointerSample | null>;
  /** Shared look state: GuidedCamera keeps `locked` equal to the pointer lock. */
  lookRef: RefObject<LookState>;
  /** Called when the pointer lock starts (true) or ends (false). */
  onLockChange?: (locked: boolean) => void;
  /** Called once, the first time the player walks, drags or locks the pointer. */
  onEngage?: () => void;
  /** Large props in the current space that the player walks around (walk.ts walkStepAround). */
  obstacles?: readonly WalkObstacle[];
}

/** Longest step one frame may advance a glide, so a very slow frame never skips most of it. */
const MAX_FRAME_DELTA_SEC = 0.5;
/** A press that moves less than this (pixels) before release is a click, not a drag. */
const DRAG_THRESHOLD_PX = 4;
/** At most one position report to the DOM per this many milliseconds. */
const PUBLISH_INTERVAL_MS = 100;

interface Motion {
  /** The key of the viewpoint the camera is at or heading to; null before the first frame. */
  key: string | null;
  viewpoint: Viewpoint | null;
  plan: GlidePlan | null;
  elapsedSec: number;
  gliding: boolean;
  /** The pose applied on the last frame, before hover look. */
  pose: CameraPose | null;
}

/** The player's own pose once the glide has handed over. */
interface Player {
  position: Vec3;
  heading: Heading;
  fov: number;
}

interface Input {
  keys: MoveKeys;
  /** Mouse movement (pixels) not yet applied to the heading. */
  dx: number;
  dy: number;
  /** The left button is held on the canvas (unlocked): how far it has moved. */
  drag: { movedPx: number } | null;
}

function playerPose(player: Player): CameraPose {
  return { position: player.position, target: lookTargetFrom(player.position, player.heading), fov: player.fov };
}

export default function GuidedCamera(props: GuidedCameraProps) {
  // Latest props for the frame loop and listeners, which must not re-subscribe on every render.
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
  const playerRef = useRef<Player | null>(null);
  const hoverRef = useRef<MouseLookAngles>({ yawDeg: 0, pitchDeg: 0 });
  const inputRef = useRef<Input>({ keys: { ...NO_KEYS }, dx: 0, dy: 0, drag: null });
  const engagedRef = useRef(false);
  const publishedRef = useRef({ text: "", atMs: 0 });
  const { pointerRef, lookRef } = props;

  const canvas = useThree((s) => s.gl.domElement);

  useEffect(() => {
    const input = inputRef.current;
    // The shared look state object (not a DOM node): the same one for the Scene's lifetime.
    const look = lookRef.current;
    const engage = () => {
      if (engagedRef.current) return;
      engagedRef.current = true;
      latestRef.current.onEngage?.();
    };

    const onMove = (e: PointerEvent) => {
      if (look.locked) {
        input.dx += e.movementX;
        input.dy += e.movementY;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerRef.current = {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: 1 - ((e.clientY - rect.top) / rect.height) * 2,
        movedAtMs: performance.now(),
      };
      if (input.drag && (e.buttons & 1) === 1) {
        input.drag.movedPx += Math.abs(e.movementX) + Math.abs(e.movementY);
        if (input.drag.movedPx >= DRAG_THRESHOLD_PX) {
          input.dx += e.movementX;
          input.dy += e.movementY;
          engage();
        }
      }
    };
    const onDown = (e: PointerEvent) => {
      if (look.locked || e.button !== 0) return;
      input.drag = { movedPx: 0 };
    };
    const onUp = () => {
      input.drag = null;
    };
    const onLeave = () => {
      pointerRef.current = null;
    };
    const onLockChange = () => {
      const locked = isPointerLockedTo(canvas);
      if (locked === look.locked) return;
      look.locked = locked;
      input.drag = null;
      input.dx = 0;
      input.dy = 0;
      pointerRef.current = null;
      if (locked) engage();
      latestRef.current.onLockChange?.(locked);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const key = moveKeyFor(e.code);
      if (key === null || e.ctrlKey || e.metaKey || e.altKey) return;
      if (focusOwnsKeys(document.activeElement)) return;
      input.keys[key] = true;
      engage();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const key = moveKeyFor(e.code);
      if (key !== null) input.keys[key] = false;
    };
    const releaseKeys = () => {
      input.keys = { ...NO_KEYS };
      input.drag = null;
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointercancel", onLeave);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    document.addEventListener("pointerlockchange", onLockChange);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseKeys);
    document.addEventListener("visibilitychange", releaseKeys);
    return () => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointercancel", onLeave);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseKeys);
      document.removeEventListener("visibilitychange", releaseKeys);
      // The canvas is going away (hidden page, lost context): give the cursor back.
      if (isPointerLockedTo(canvas)) releasePointerLock();
      if (look.locked) {
        look.locked = false;
        latestRef.current.onLockChange?.(false);
      }
      releaseKeys();
    };
  }, [canvas, pointerRef, lookRef]);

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
    const { viewpoint, viewKey, beat, reducedMotion, onGlideChange, obstacles = [] } = latestRef.current;
    const motion = motionRef.current;
    const input = inputRef.current;
    const dt = Math.min(MAX_FRAME_DELTA_SEC, Math.max(0, delta));

    if (motion.key !== viewKey) {
      // Plan from where the camera really is: the player's pose once walking.
      const current = playerRef.current ? playerPose(playerRef.current) : motion.pose;
      const origin = motion.viewpoint && current ? { viewpoint: motion.viewpoint, pose: current } : null;
      const plan = planGlide(origin, viewpoint, reducedMotion);
      const wasGliding = motion.gliding;
      motion.key = viewKey;
      motion.viewpoint = viewpoint;
      motion.plan = plan;
      motion.elapsedSec = 0;
      motion.gliding = plan.durationSec > 0;
      playerRef.current = null;
      input.dx = 0;
      input.dy = 0;
      // A new Beat: the pointer has "not moved since the Beat started" (9.5).
      pointerRef.current = null;
      if (motion.gliding !== wasGliding) onGlideChange?.(motion.gliding);
    } else if (motion.plan && motion.gliding) {
      motion.elapsedSec += dt;
    }

    const plan = motion.plan;
    if (!plan) return;
    // Reduced motion switched on mid-glide: finish it as a cut.
    if (reducedMotion && motion.gliding) motion.elapsedSec = plan.durationSec;
    let pose = poseAt(plan, motion.elapsedSec);
    if (motion.gliding && motion.elapsedSec >= plan.durationSec) {
      motion.gliding = false;
      onGlideChange?.(false);
    }

    const locked = lookRef.current.locked;
    const dragging = input.drag !== null && input.drag.movedPx >= DRAG_THRESHOLD_PX;

    if (motion.gliding) {
      // The glide owns the camera: mouse movement during it is dropped.
      input.dx = 0;
      input.dy = 0;
    } else {
      // Hand over at the spawn pose (the end of the glide).
      if (playerRef.current === null) {
        playerRef.current = {
          position: [plan.end.position[0], plan.end.position[1], plan.end.position[2]],
          heading: headingOf(plan.end.position, plan.end.target),
          fov: plan.end.fov,
        };
      }
      const player = playerRef.current;
      if (input.dx !== 0 || input.dy !== 0) {
        player.heading = turnHeading(player.heading, input.dx, input.dy);
        input.dx = 0;
        input.dy = 0;
      }
      const bounds = WALK_BOUNDS[viewpoint.space];
      let walked = false;
      if (bounds && canWalk(beat, viewpoint.space, false, focusOwnsKeys(document.activeElement))) {
        // Walk where the view faces, hover turn included.
        const walkYaw = player.heading.yawRad - MathUtils.degToRad(hoverRef.current.yawDeg);
        const before = player.position;
        player.position = walkStepAround(player.position, walkYaw, input.keys, delta, bounds, obstacles);
        walked = player.position[0] !== before[0] || player.position[2] !== before[2];
      }
      lookRef.current.walking = walked;
      pose = playerPose(player);
    }
    if (motion.gliding) lookRef.current.walking = false;
    motion.pose = pose;

    // Hover look, eased: off while locked, frozen while dragging, snapped under reduced motion.
    const want: MouseLookAngles = locked
      ? { yawDeg: 0, pitchDeg: 0 }
      : dragging
        ? hoverRef.current
        : mouseLookAngles(activePointer(pointerRef.current, performance.now()), { reducedMotion });
    hoverRef.current = reducedMotion ? want : followLook(hoverRef.current, want, dt);
    const hover = hoverRef.current;

    const camera = state.camera;
    camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    // Local turns after lookAt: yaw about the camera's up axis (positive yaw =
    // right, so a negative rotation), then pitch about its right axis.
    camera.rotateY(-MathUtils.degToRad(hover.yawDeg));
    camera.rotateX(MathUtils.degToRad(hover.pitchDeg));
    if ((camera as PerspectiveCamera).isPerspectiveCamera) {
      const perspective = camera as PerspectiveCamera;
      if (Math.abs(perspective.fov - pose.fov) > 1e-6) {
        perspective.fov = pose.fov;
        perspective.updateProjectionMatrix();
      }
    }
    // Pointer raycasts between frames use the world matrix: keep it current.
    camera.updateMatrixWorld();

    publishPose(state.gl.domElement, playerRef.current, publishedRef.current);
  });

  return null;
}

/** Writes the player's pose to the Canvas wrapper for the e2e tests (only when it changed). */
function publishPose(canvas: HTMLCanvasElement, player: Player | null, published: { text: string; atMs: number }) {
  if (player === null) return;
  const now = performance.now();
  if (now - published.atMs < PUBLISH_INTERVAL_MS) return;
  const [x, y, z] = player.position;
  const position = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
  const yaw = MathUtils.radToDeg(player.heading.yawRad).toFixed(1);
  const text = `${position}|${yaw}`;
  if (text === published.text) return;
  const target = canvas.closest<HTMLElement>('[data-testid="game-scene"]') ?? canvas;
  target.setAttribute("data-player-position", position);
  target.setAttribute("data-player-yaw", yaw);
  published.text = text;
  published.atMs = now;
}
