"use client";

// SunriseEnding: the clean-contract ending (Requirements 19.1, 19.3, 19.5–19.8,
// 20.5). A small low-poly bedroom at dawn, mounted by the Scene for the three
// sunrise beats as ONE persistent subtree (keyed "sunrise"), so the curtains
// and the light keep animating across bedroomDim → bedroomLit → computer.
//
// Layout (sunrise/bedroomLayout.ts, "bedroom" camera space): the window with
// two curtains in the middle of the back wall; the bed along the left wall
// with its head at the back, a nightstand with a red twin-bell alarm clock
// beside it; the desk right of the window with the computer (monitor and
// keyboard) and a coffee mug; a round rug, a plant and a little picture.
//
// What happens:
// - bedroomDim: cool, low pre-dawn light (dim but readable). The clock's
//   second hand ticks (GameRoot plays the "alarm" loop, so the text-only
//   house hears it too). Faint,
//   cute ghost silhouettes (decoration only, no Finding data) float in the
//   corners. Clicking the curtains sends { type: "open-curtains" }.
// - curtainsOpen: the curtains slide apart and the room fills with warm light
//   in the Sunrise_Colour (DARK_THEME.sunrise) within 3 s: a golden "sun"
//   through the window, a warm ambient / sky ramp, a sunny patch on the floor
//   and the sky outside turning gold (sunriseLight.ts). The silhouettes fade
//   out (and drift up a little) as the light comes in. The alarm stops (in
//   GameRoot): you are up. The clock keeps running.
// - bedroomLit: clicking the mug sends { type: "drink-coffee" }; clicking the
//   computer sends { type: "go-to-computer" }. The Scene sends these whatever
//   the beat; the reducer decides (Requirement 6.2). Once state.coffeeDrunk
//   turns true the steam stops (GameRoot plays the sip, once, for the mug and
//   the HUD button alike).
// - computer: the camera glides to the desk (GuidedCamera) and the monitor
//   shows the Approve_Screen: "Approve this contract?" and two "[YES]"
//   plaques, both sending { type: "approve" }.
// No encounter, no stinger, no flicker (Requirement 19.8): every light change
// here is a smooth ramp.
//
// Comfort: reduced motion cuts the curtains open, fades the light in 0.4 s,
// stops the second hand, the steam and the floating, and the silhouettes fade
// without drifting. Reduced scares makes the silhouettes fainter and still.
// Read on every frame, so a toggle applies at once.
//
// Quality: Low drops the extra warm fill light at the window (one fewer light).
//
// Hover (Requirement 20.5): every clickable object brightens while the pointer
// is over it, with a pointer cursor; the cursor is restored on pointer out,
// when the object stops being clickable, and on unmount.
//
// Disposal: geometry and materials are declarative JSX (R3F disposes them).
// The monitor's CanvasTexture and the shared "[YES]" CanvasTexture are made in
// useMemo and disposed in effect cleanups. Module-level Colors are plain data.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  SRGBColorSpace,
  type AmbientLight,
  type DirectionalLight,
  type Group,
  type HemisphereLight,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type PointLight,
} from "three";
import { DARK_THEME } from "@/lib/theme";
import { BEDROOM_DIM_VIEWPOINT } from "@/game/camera/viewpoints";
import { interactionUserData } from "@/game/camera/aim";
import NoBloom from "@/game/effects/NoBloom";
import type { Quality } from "@/game/rooms/costume";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { resolveBodyFontStack } from "@/game/text/drawClause";
import {
  BED,
  CLOCK_FACE,
  CURTAINS,
  DESK,
  MUG,
  NIGHTSTAND,
  PLANT,
  ROOM,
  SCREEN,
  SILHOUETTE_SPOTS,
  WINDOW,
  YES_PLAQUES,
} from "@/game/sunrise/bedroomLayout";
import {
  curtainOpenFraction,
  lightLevel,
  silhouetteOpacity,
  silhouetteRise,
} from "@/game/sunrise/sunriseLight";

export interface SunriseEndingProps {
  state: PlaythroughState;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
  reducedMotion: boolean;
  reducedScares: boolean;
  quality: Quality;
}

// ── Colours ────────────────────────────────────────────────────────

const SUN = DARK_THEME.sunrise;
const WALL = "#dccab0";
const CEILING = "#efe6d6";
const FLOOR = "#8b6446";
const SKIRTING = "#cdbd9f";
const TRIM = "#f2ead9";
const WOOD = "#8a5a3b";
const DESK_WOOD = "#a47a52";
const MATTRESS = "#f1ece2";
const BLANKET = "#5f7fb5";
const BLANKET_FOLD = "#e9e2d0";
const PILLOW = "#fbf8f1";
const CURTAIN = "#a9b4d4";
const CLOCK_RED = "#c8553d";
const CLOCK_DIAL = "#f6eed8";
const BRASS = "#c9a25a";
const HAND = "#2a2230";
const MONITOR = "#2b2b31";
const KEYBOARD = "#d8d4cc";
const MUG_RED = "#d0603f";
const COFFEE = "#3b2416";
const POT = "#b5653a";
const LEAF = "#5d8f4e";
const RUG = "#b5654f";
const RUG_INNER = "#dca86e";
const GHOST = "#c9d3f2";
const GHOST_EYES = "#1a1830";
const HOVER_WARM = "#ffcf80";

// Light ramps: dim pre-dawn (0) → full sunrise (1).
const AMBIENT_DIM = new Color("#7b88b8");
const AMBIENT_LIT = new Color("#ffe8c4");
const SKY_DIM = new Color("#55628f");
const SKY_LIT = new Color("#ffd89a");
const GROUND_DIM = new Color("#1d1824");
const GROUND_LIT = new Color("#8a5c38");
const OUTSIDE_DIM = new Color("#1f2746");
const OUTSIDE_LIT = new Color("#ffcf7e");
const HORIZON_DIM = new Color("#2b3256");
const HORIZON_LIT = new Color("#ffad5e");
const HILLS_DIM = new Color("#11152a");
const HILLS_LIT = new Color("#9a8450");
const CURTAIN_GLOW = new Color("#5a68a6");

// Lit values are kept moderate: the High-quality bloom picks up every pixel
// above 0.3 luminance, and a fully bright cream room washes out under it.
const AMBIENT_INTENSITY = { dim: 0.45, lit: 0.55 } as const;
const HEMI_INTENSITY = { dim: 0.55, lit: 0.75 } as const;
/** The "sun": a directional light through the window, high enough that its patch lands on the rug. */
const SUN_INTENSITY = 1.9;
const SUN_POSITION: [number, number, number] = [-1, 6, -6];
/** Warm fill just inside the window (High only). */
const WINDOW_FILL_INTENSITY = 2.5;
/** Cool pre-dawn glow behind the closed curtains. */
const PREDAWN_INTENSITY = 0.9;
/** Backlit curtain glow in the dim room (emissive), fading as the room lights up. */
const CURTAIN_GLOW_DIM = 0.35;
const FLOOR_PATCH_OPACITY = 0.32;
/** Height of the sun disc's centre outside: below the hills before dawn, just above them once risen. */
const SUN_DISC_Y = { dim: -0.4, lit: 1.15 } as const;

/** A long pause (tab switch) must not jump the animation. */
const MAX_DELTA_SEC = 0.1;
const HALF_PI = Math.PI / 2;
const TWO_PI = Math.PI * 2;

/** The clock faces the dim viewpoint, so its hands read from the first view. */
const CLOCK_YAW = Math.atan2(
  BEDROOM_DIM_VIEWPOINT.position[0] - CLOCK_FACE[0],
  BEDROOM_DIM_VIEWPOINT.position[2] - CLOCK_FACE[2],
);
/** The silhouettes turn towards the dim viewpoint too. */
function yawToDimView(x: number, z: number): number {
  return Math.atan2(BEDROOM_DIM_VIEWPOINT.position[0] - x, BEDROOM_DIM_VIEWPOINT.position[2] - z);
}
/** Clock time shown: 6:42 and some seconds. */
const HOUR_ANGLE = -((6 + 42 / 60) / 12) * TWO_PI;
const MINUTE_ANGLE = -(42 / 60) * TWO_PI;
const SECOND_START = 17;

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

// ── Clickable objects (Requirement 20.5) ───────────────────────────

interface ClickHandlers {
  /** The ccInteraction tag (camera/aim.ts): crosshair prompt and E key (Requirement 31.6). */
  userData?: Record<string, unknown>;
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
}

/**
 * Hover state, pointer cursor and handlers for one clickable object. While
 * `active` is false the object has no handlers and shows no hover; the cursor
 * is restored as soon as it stops being active, and on unmount.
 */
function useClickable(
  active: boolean,
  prompt: string,
  onSelect: () => void,
): { hovered: boolean; handlers: ClickHandlers } {
  const [hovered, setHovered] = useState(false);
  const cursorSetRef = useRef(false);

  useEffect(() => {
    if (active || !cursorSetRef.current) return;
    cursorSetRef.current = false;
    document.body.style.cursor = "";
  }, [active]);

  useEffect(() => {
    const cursorSet = cursorSetRef;
    return () => {
      if (!cursorSet.current) return;
      cursorSet.current = false;
      document.body.style.cursor = "";
    };
  }, []);

  if (!active) return { hovered: false, handlers: {} };
  return {
    hovered,
    handlers: {
      userData: interactionUserData({ prompt, activate: onSelect }),
      onPointerOver: (e) => {
        e.stopPropagation();
        setHovered(true);
        cursorSetRef.current = true;
        document.body.style.cursor = "pointer";
      },
      onPointerOut: (e) => {
        e.stopPropagation();
        setHovered(false);
        cursorSetRef.current = false;
        document.body.style.cursor = "";
      },
      onClick: (e) => {
        e.stopPropagation();
        onSelect();
      },
    },
  };
}

// ── Canvas textures (monitor screen, [YES] plaques) ────────────────

interface PaintSurface {
  /** null when the browser gives no 2D context: the surface stays blank (the HUD still has the text). */
  g: CanvasRenderingContext2D | null;
  width: number;
  height: number;
}

type Painter = (surface: PaintSurface, font: string) => void;

interface PaintedTexture {
  texture: CanvasTexture;
  /** Paints the canvas with `painter` and uploads it on the next frame. */
  paint(painter: Painter, font: string): void;
}

function createPaintedTexture(width: number, height: number): PaintedTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  const surface: PaintSurface = { g: canvas.getContext("2d"), width, height };
  return {
    texture,
    paint(painter, font) {
      if (!surface.g) return;
      painter(surface, font);
      texture.needsUpdate = true;
    },
  };
}

/**
 * Paints now and again once the page fonts have loaded (canvas text uses the
 * fonts the page already loads, never a download).
 */
function usePaint(painted: PaintedTexture, painter: Painter): void {
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    let alive = true;
    const run = () => {
      if (!alive) return;
      painted.paint(painter, resolveBodyFontStack());
      invalidate();
    };
    run();
    document.fonts?.ready.then(run, () => undefined);
    return () => {
      alive = false;
    };
  }, [painted, painter, invalidate]);
}

const APPROVE_QUESTION = "Approve this contract?";
const APPROVE_LABEL = "[YES]";
const STANDBY_LINE = "1 new document";

function paintStandby({ g, width: w, height: h }: PaintSurface, font: string): void {
  if (!g) return;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#1c2540");
  bg.addColorStop(1, "#111729");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // A little sun logo and the waiting document.
  g.fillStyle = SUN;
  g.beginPath();
  g.arc(w / 2, h * 0.4, h * 0.09, 0, TWO_PI);
  g.fill();
  g.font = `600 ${Math.round(h * 0.09)}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#c9d3ee";
  g.fillText(STANDBY_LINE, w / 2, h * 0.64, w * 0.9);
}

function paintApprove({ g, width: w, height: h }: PaintSurface, font: string): void {
  if (!g) return;
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#fff6e2");
  bg.addColorStop(1, "#ffe7b8");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // Title bar in the Sunrise_Colour, like a friendly dialog box.
  g.fillStyle = SUN;
  g.fillRect(0, 0, w, h * 0.13);
  g.fillStyle = "#2a1d0c";
  g.font = `600 ${Math.round(h * 0.06)}px ${font}`;
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillText("contract.pdf", w * 0.04, h * 0.065, w * 0.9);
  g.font = `700 ${Math.round(h * 0.11)}px ${font}`;
  g.textAlign = "center";
  g.fillText(APPROVE_QUESTION, w / 2, h * 0.36, w * 0.92);
}

function paintYes({ g, width: w, height: h }: PaintSurface, font: string): void {
  if (!g) return;
  const border = Math.max(4, Math.round(h * 0.07));
  g.clearRect(0, 0, w, h);
  g.fillStyle = SUN;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "#8a5a00";
  g.lineWidth = border;
  g.strokeRect(border / 2, border / 2, w - border, h - border);
  g.fillStyle = "#2a1d0c";
  g.font = `700 ${Math.round(h * 0.5)}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(APPROVE_LABEL, w / 2, h / 2 + h * 0.02, w - border * 4);
}

// ── The room ───────────────────────────────────────────────────────

interface Anim {
  /** Seconds since the curtains opened (Infinity when mounted with them already open). */
  openSec: number;
  /** Seconds the clock has run (stops under reduced motion). */
  clockSec: number;
  /** Seconds for the idle float and the steam (stops under reduced motion). */
  idleSec: number;
}

export default function SunriseEnding({
  state,
  dispatch,
  reducedMotion,
  reducedScares,
  quality,
}: SunriseEndingProps) {
  const { beat, curtainsOpen, coffeeDrunk } = state;

  // ── Clickables ──
  const curtains = useClickable(beat === "bedroomDim", "Open the curtains", () => dispatch({ type: "open-curtains" }));
  const atBedside = beat === "bedroomDim" || beat === "bedroomLit";
  const mug = useClickable(atBedside && !coffeeDrunk, "Drink the coffee", () => dispatch({ type: "drink-coffee" }));
  const computer = useClickable(atBedside, "Go to the computer", () => dispatch({ type: "go-to-computer" }));

  // ── Animated parts ──
  const anim = useRef<Anim>({ openSec: curtainsOpen ? Number.POSITIVE_INFINITY : 0, clockSec: 0, idleSec: 0 });
  const ambientRef = useRef<AmbientLight>(null);
  const hemiRef = useRef<HemisphereLight>(null);
  const sunRef = useRef<DirectionalLight>(null);
  const fillRef = useRef<PointLight>(null);
  const predawnRef = useRef<PointLight>(null);
  /** [left, right] curtain groups. */
  const curtainRefs = useRef<(Group | null)[]>([]);
  const curtainMatRefs = useRef<(MeshStandardMaterial | null)[]>([]);
  const outsideRef = useRef<MeshBasicMaterial>(null);
  const horizonRef = useRef<MeshBasicMaterial>(null);
  const hillMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const sunDiscRef = useRef<Group>(null);
  const sunDiscMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const patchRef = useRef<Group>(null);
  const patchMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const ghostRefs = useRef<(Group | null)[]>([]);
  const secondHandRef = useRef<Group>(null);
  const steamRefs = useRef<(Group | null)[]>([]);
  const steamMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);

  useFrame((_, delta) => {
    const a = anim.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (curtainsOpen) a.openSec += dt;
    if (!reducedMotion) {
      a.clockSec += dt;
      a.idleSec += dt;
    }
    const level = lightLevel(a.openSec, curtainsOpen, reducedMotion);
    const open = curtainOpenFraction(a.openSec, curtainsOpen, reducedMotion);

    // Lights: cool and low → warm and bright.
    if (ambientRef.current) {
      ambientRef.current.color.lerpColors(AMBIENT_DIM, AMBIENT_LIT, level);
      ambientRef.current.intensity = lerp(AMBIENT_INTENSITY.dim, AMBIENT_INTENSITY.lit, level);
    }
    if (hemiRef.current) {
      hemiRef.current.color.lerpColors(SKY_DIM, SKY_LIT, level);
      hemiRef.current.groundColor.lerpColors(GROUND_DIM, GROUND_LIT, level);
      hemiRef.current.intensity = lerp(HEMI_INTENSITY.dim, HEMI_INTENSITY.lit, level);
    }
    if (sunRef.current) sunRef.current.intensity = SUN_INTENSITY * level;
    if (fillRef.current) fillRef.current.intensity = WINDOW_FILL_INTENSITY * level;
    if (predawnRef.current) predawnRef.current.intensity = PREDAWN_INTENSITY * (1 - level);

    // Outside: the sky, horizon and hills turn gold; the sun comes up.
    outsideRef.current?.color.lerpColors(OUTSIDE_DIM, OUTSIDE_LIT, level);
    horizonRef.current?.color.lerpColors(HORIZON_DIM, HORIZON_LIT, level);
    for (const m of hillMatRefs.current) m?.color.lerpColors(HILLS_DIM, HILLS_LIT, level);
    if (sunDiscRef.current) {
      sunDiscRef.current.visible = level > 0.001;
      sunDiscRef.current.position.y = reducedMotion ? SUN_DISC_Y.lit : lerp(SUN_DISC_Y.dim, SUN_DISC_Y.lit, level);
    }
    sunDiscMatRefs.current.forEach((m, i) => {
      if (m) m.opacity = level * (i === 0 ? 1 : 0.35);
    });

    // Curtains slide apart and bunch up at the window edges.
    const offset = lerp(CURTAINS.closedOffset, CURTAINS.openOffset, open);
    const scaleX = lerp(1, CURTAINS.openScale, open);
    curtainRefs.current.forEach((c, i) => {
      if (!c) return;
      c.position.x = WINDOW.centre[0] + (i === 0 ? offset : -offset);
      c.scale.x = scaleX;
    });
    for (const m of curtainMatRefs.current) {
      if (!m) continue;
      if (curtains.hovered) {
        m.emissive.set(HOVER_WARM);
        m.emissiveIntensity = 0.45;
      } else {
        m.emissive.copy(CURTAIN_GLOW);
        m.emissiveIntensity = CURTAIN_GLOW_DIM * (1 - level);
      }
    }

    // The sunny patch on the floor.
    if (patchRef.current) patchRef.current.visible = level > 0.001;
    for (const m of patchMatRefs.current) if (m) m.opacity = FLOOR_PATCH_OPACITY * level;

    // Ghost silhouettes dissolve in the light (and drift up a little).
    const ghostOpacity = silhouetteOpacity(level, reducedScares);
    const rise = silhouetteRise(level, reducedMotion);
    const still = reducedMotion || reducedScares;
    const eyeOpacity = Math.min(1, ghostOpacity * EYE_OPACITY_FACTOR);
    SILHOUETTE_SPOTS.forEach((spot, i) => {
      const g = ghostRefs.current[i];
      if (!g) return;
      g.visible = ghostOpacity > 0.001;
      const bob = still ? 0 : 0.04 * Math.sin(a.idleSec * 1.3 + i * 1.7);
      g.position.y = spot[1] + rise + bob;
      if (!g.visible) return;
      g.traverse((o) => {
        const m = (o as Mesh).material;
        if (!m || Array.isArray(m)) return;
        m.opacity = m.userData.eye === true ? eyeOpacity : ghostOpacity;
      });
    });

    // The second hand ticks once a second (stopped under reduced motion).
    if (secondHandRef.current) {
      secondHandRef.current.rotation.z = -((SECOND_START + Math.floor(a.clockSec)) / 60) * TWO_PI;
    }

    // Steam from the mug: three puffs rising and fading; static under reduced motion; gone once drunk.
    steamRefs.current.forEach((s, i) => {
      if (!s) return;
      s.visible = !coffeeDrunk;
      const phase = reducedMotion ? (i + 0.5) / 3 : (a.idleSec * 0.45 + i / 3) % 1;
      s.position.set(Math.sin(phase * 5 + i) * 0.012, 0.13 + phase * 0.16, 0);
      s.scale.setScalar(0.6 + phase * 0.8);
      const m = steamMatRefs.current[i];
      if (m) m.opacity = 0.22 * Math.sin(phase * Math.PI);
    });
  });

  const hw = ROOM.halfWidth;
  const depth = ROOM.frontZ - ROOM.backZ;
  const midZ = (ROOM.frontZ + ROOM.backZ) / 2;
  const winL = WINDOW.centre[0] - WINDOW.width / 2;
  const winR = WINDOW.centre[0] + WINDOW.width / 2;
  const winB = WINDOW.centre[1] - WINDOW.height / 2;
  const winT = WINDOW.centre[1] + WINDOW.height / 2;
  const wallT = 0.12;
  const backWallZ = ROOM.backZ - wallT / 2;
  const curtainH = CURTAINS.top - CURTAINS.bottom;
  const curtainY = (CURTAINS.top + CURTAINS.bottom) / 2;

  return (
    <group name="sunrise-bedroom">
      {/* ── Lights ── */}
      <ambientLight ref={ambientRef} color={AMBIENT_DIM} intensity={AMBIENT_INTENSITY.dim} />
      <hemisphereLight ref={hemiRef} args={[SKY_DIM, GROUND_DIM, HEMI_INTENSITY.dim]} />
      <directionalLight ref={sunRef} color={SUN} intensity={0} position={SUN_POSITION} />
      {quality === "High" && (
        <pointLight
          ref={fillRef}
          color={SUN}
          intensity={0}
          distance={7}
          decay={2}
          position={[WINDOW.centre[0], WINDOW.centre[1], ROOM.backZ + 0.6]}
        />
      )}
      <pointLight
        ref={predawnRef}
        color="#8494d0"
        intensity={PREDAWN_INTENSITY}
        distance={5}
        decay={2}
        position={[WINDOW.centre[0], WINDOW.centre[1], ROOM.backZ + 0.8]}
      />

      {/* ── Shell: floor, ceiling, side and front walls, skirting ── */}
      <mesh name="bedroom-floor" rotation={[-HALF_PI, 0, 0]} position={[0, 0, midZ]}>
        <planeGeometry args={[hw * 2, depth]} />
        <meshStandardMaterial color={FLOOR} roughness={0.85} metalness={0} />
      </mesh>
      {/* Floorboard lines */}
      {[-1.65, -1.1, -0.55, 0, 0.55, 1.1, 1.65].map((x) => (
        <mesh key={x} rotation={[-HALF_PI, 0, 0]} position={[x, 0.002, midZ]}>
          <planeGeometry args={[0.015, depth]} />
          <meshStandardMaterial color="#6f4f37" roughness={1} metalness={0} />
        </mesh>
      ))}
      <mesh rotation={[HALF_PI, 0, 0]} position={[0, ROOM.height, midZ]}>
        <planeGeometry args={[hw * 2, depth]} />
        <meshStandardMaterial color={CEILING} roughness={1} metalness={0} />
      </mesh>
      <mesh rotation={[0, HALF_PI, 0]} position={[-hw, ROOM.height / 2, midZ]}>
        <planeGeometry args={[depth, ROOM.height]} />
        <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
      </mesh>
      <mesh rotation={[0, -HALF_PI, 0]} position={[hw, ROOM.height / 2, midZ]}>
        <planeGeometry args={[depth, ROOM.height]} />
        <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
      </mesh>
      <mesh rotation={[0, Math.PI, 0]} position={[0, ROOM.height / 2, ROOM.frontZ]}>
        <planeGeometry args={[hw * 2, ROOM.height]} />
        <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
      </mesh>
      <mesh position={[0, 0.05, ROOM.backZ + 0.01]}>
        <boxGeometry args={[hw * 2, 0.1, 0.02]} />
        <meshStandardMaterial color={SKIRTING} roughness={0.9} metalness={0} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (hw - 0.01), 0.05, midZ]}>
          <boxGeometry args={[0.02, 0.1, depth]} />
          <meshStandardMaterial color={SKIRTING} roughness={0.9} metalness={0} />
        </mesh>
      ))}

      {/* ── Back wall with the window opening ── */}
      <group name="back-wall">
        <mesh position={[(-hw + winL) / 2, ROOM.height / 2, backWallZ]}>
          <boxGeometry args={[winL + hw, ROOM.height, wallT]} />
          <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
        </mesh>
        <mesh position={[(hw + winR) / 2, ROOM.height / 2, backWallZ]}>
          <boxGeometry args={[hw - winR, ROOM.height, wallT]} />
          <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
        </mesh>
        <mesh position={[WINDOW.centre[0], winB / 2, backWallZ]}>
          <boxGeometry args={[WINDOW.width, winB, wallT]} />
          <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
        </mesh>
        <mesh position={[WINDOW.centre[0], (winT + ROOM.height) / 2, backWallZ]}>
          <boxGeometry args={[WINDOW.width, ROOM.height - winT, wallT]} />
          <meshStandardMaterial color={WALL} roughness={0.95} metalness={0} />
        </mesh>
      </group>

      {/* ── Window: frame, cross bars, sill ── */}
      <group name="window">
        {[-1, 1].map((side) => (
          <mesh key={`v${side}`} position={[WINDOW.centre[0] + side * (WINDOW.width / 2 + 0.03), WINDOW.centre[1], ROOM.backZ + 0.01]}>
            <boxGeometry args={[0.06, WINDOW.height + 0.12, 0.05]} />
            <meshStandardMaterial color={TRIM} roughness={0.8} metalness={0} />
          </mesh>
        ))}
        <mesh position={[WINDOW.centre[0], winT + 0.03, ROOM.backZ + 0.01]}>
          <boxGeometry args={[WINDOW.width + 0.12, 0.06, 0.05]} />
          <meshStandardMaterial color={TRIM} roughness={0.8} metalness={0} />
        </mesh>
        <mesh position={[WINDOW.centre[0], winB - 0.02, ROOM.backZ + 0.05]}>
          <boxGeometry args={[WINDOW.width + 0.24, 0.04, 0.14]} />
          <meshStandardMaterial color={TRIM} roughness={0.8} metalness={0} />
        </mesh>
        <mesh position={[WINDOW.centre[0], WINDOW.centre[1], backWallZ]}>
          <boxGeometry args={[0.035, WINDOW.height, 0.035]} />
          <meshStandardMaterial color={TRIM} roughness={0.8} metalness={0} />
        </mesh>
        <mesh position={[WINDOW.centre[0], WINDOW.centre[1] + 0.1, backWallZ]}>
          <boxGeometry args={[WINDOW.width, 0.035, 0.035]} />
          <meshStandardMaterial color={TRIM} roughness={0.8} metalness={0} />
        </mesh>
        {/* Curtain rod */}
        <mesh position={[WINDOW.centre[0], CURTAINS.top + 0.03, CURTAINS.z + 0.02]} rotation={[0, 0, HALF_PI]}>
          <cylinderGeometry args={[0.015, 0.015, WINDOW.width + 0.9, 8]} />
          <meshStandardMaterial color={BRASS} roughness={0.45} metalness={0.6} />
        </mesh>
      </group>

      {/* ── Outside: sky, horizon, hills and the rising sun (seen only through the window) ── */}
      <group name="outside">
        <mesh position={[0, 2.6, -7.5]}>
          <planeGeometry args={[14, 6]} />
          <meshBasicMaterial ref={outsideRef} color={OUTSIDE_DIM} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.6, -7.4]}>
          <planeGeometry args={[14, 1.6]} />
          <meshBasicMaterial ref={horizonRef} color={HORIZON_DIM} toneMapped={false} />
        </mesh>
        <group ref={sunDiscRef} position={[-0.4, SUN_DISC_Y.dim, -7.2]} visible={false}>
          <mesh>
            <circleGeometry args={[0.7, 28]} />
            <meshBasicMaterial
              ref={(m) => {
                sunDiscMatRefs.current[0] = m;
              }}
              color="#ffe6a0"
              transparent
              opacity={0}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0, -0.05]}>
            <circleGeometry args={[1.4, 28]} />
            <meshBasicMaterial
              ref={(m) => {
                sunDiscMatRefs.current[1] = m;
              }}
              color={SUN}
              transparent
              opacity={0}
              depthWrite={false}
              blending={AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        </group>
        {/* Rolling hills in front of the sun */}
        {[
          [-2.2, 3.4],
          [1.6, 3.0],
          [4.6, 3.6],
        ].map(([x, r], i) => (
          <mesh key={x} position={[x, -2.2, -6.8]} scale={[1.6, 1, 1]}>
            <circleGeometry args={[r, 24]} />
            <meshBasicMaterial
              ref={(m) => {
                hillMatRefs.current[i] = m;
              }}
              color={HILLS_DIM}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>

      {/* ── Curtains (clickable in the dim room) ── */}
      <group name="curtains" {...curtains.handlers}>
        {[0, 1].map((i) => (
          <group
            key={i}
            ref={(g) => {
              curtainRefs.current[i] = g;
            }}
            position={[WINDOW.centre[0] + (i === 0 ? 1 : -1) * CURTAINS.closedOffset, curtainY, CURTAINS.z]}
          >
            <mesh name={i === 0 ? "curtain-left" : "curtain-right"}>
              <boxGeometry args={[CURTAINS.width, curtainH, 0.03]} />
              <meshStandardMaterial
                ref={(m) => {
                  curtainMatRefs.current[i] = m;
                }}
                color={CURTAIN}
                emissive={CURTAIN_GLOW}
                emissiveIntensity={CURTAIN_GLOW_DIM}
                roughness={1}
                metalness={0}
              />
            </mesh>
            {/* Soft vertical folds */}
            {[-0.26, -0.09, 0.09, 0.26].map((fx) => (
              <mesh key={fx} position={[fx * CURTAINS.width, 0, 0.018]}>
                <boxGeometry args={[0.03, curtainH, 0.012]} />
                <meshStandardMaterial color="#949fc2" roughness={1} metalness={0} />
              </mesh>
            ))}
          </group>
        ))}
      </group>

      {/* ── Sunny patch on the floor, in the window's shape (four panes) ── */}
      <group ref={patchRef} name="sun-patch" position={[0.25, 0.012, -0.75]} visible={false}>
        {[
          [-0.33, -0.32],
          [0.33, -0.32],
          [-0.33, 0.28],
          [0.33, 0.28],
        ].map(([x, z], i) => (
          <mesh key={i} rotation={[-HALF_PI, 0, 0]} position={[x, 0, z]}>
            <planeGeometry args={[0.6, i < 2 ? 0.5 : 0.62]} />
            <meshBasicMaterial
              ref={(m) => {
                patchMatRefs.current[i] = m;
              }}
              color={SUN}
              transparent
              opacity={0}
              depthWrite={false}
              blending={AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>

      {/* ── Rug ── */}
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0.2, 0.006, -0.3]} scale={[1, 0.62, 1]}>
        <circleGeometry args={[1.0, 32]} />
        <meshStandardMaterial color={RUG} roughness={1} metalness={0} />
      </mesh>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0.2, 0.008, -0.3]} scale={[1, 0.62, 1]}>
        <ringGeometry args={[0.7, 0.8, 32]} />
        <meshStandardMaterial color={RUG_INNER} roughness={1} metalness={0} />
      </mesh>

      <Bed />
      <Nightstand secondHandRef={secondHandRef} />
      <Picture />
      <Plant />

      {/* ── Desk ── */}
      <group name="desk" position={DESK.centre}>
        <mesh position={[0, DESK.size[1] - 0.02, 0]}>
          <boxGeometry args={[DESK.size[0], 0.04, DESK.size[2]]} />
          <meshStandardMaterial color={DESK_WOOD} roughness={0.7} metalness={0} />
        </mesh>
        {[
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ].map(([sx, sz]) => (
          <mesh
            key={`${sx}${sz}`}
            position={[sx * (DESK.size[0] / 2 - 0.04), (DESK.size[1] - 0.04) / 2, sz * (DESK.size[2] / 2 - 0.04)]}
          >
            <boxGeometry args={[0.04, DESK.size[1] - 0.04, 0.04]} />
            <meshStandardMaterial color={DESK_WOOD} roughness={0.7} metalness={0} />
          </mesh>
        ))}
      </group>

      {/* ── Computer (clickable from the bedside) ── */}
      <group name="computer" {...computer.handlers}>
        <Computer hovered={computer.hovered} approve={beat === "computer"} dispatch={dispatch} />
      </group>

      {/* ── Coffee mug (clickable until drunk) ── */}
      <group name="coffee-mug" position={MUG} {...mug.handlers}>
        <mesh position={[0, 0.055, 0]}>
          <cylinderGeometry args={[0.05, 0.046, 0.11, 16]} />
          <meshStandardMaterial
            color={MUG_RED}
            emissive={HOVER_WARM}
            emissiveIntensity={mug.hovered ? 0.55 : 0}
            roughness={0.5}
            metalness={0}
          />
        </mesh>
        <mesh position={[0.058, 0.058, 0]}>
          <torusGeometry args={[0.028, 0.008, 6, 14]} />
          <meshStandardMaterial
            color={MUG_RED}
            emissive={HOVER_WARM}
            emissiveIntensity={mug.hovered ? 0.55 : 0}
            roughness={0.5}
            metalness={0}
          />
        </mesh>
        <mesh rotation={[-HALF_PI, 0, 0]} position={[0, coffeeDrunk ? 0.03 : 0.1, 0]}>
          <circleGeometry args={[0.044, 16]} />
          <meshStandardMaterial color={coffeeDrunk ? "#5a3a26" : COFFEE} roughness={0.3} metalness={0} />
        </mesh>
        {[0, 1, 2].map((i) => (
          <group
            key={i}
            ref={(g) => {
              steamRefs.current[i] = g;
            }}
          >
            <mesh>
              <sphereGeometry args={[0.025, 8, 6]} />
              <meshBasicMaterial
                ref={(m) => {
                  steamMatRefs.current[i] = m;
                }}
                color="#ffffff"
                transparent
                opacity={0}
                depthWrite={false}
              />
            </mesh>
          </group>
        ))}
        {/* A larger invisible hit box, so the small mug is easy to click. */}
        <mesh position={[0, 0.08, 0]}>
          <boxGeometry args={[0.26, 0.24, 0.26]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      </group>

      {/* ── Faint decorative ghost silhouettes (no Finding data) ── */}
      {SILHOUETTE_SPOTS.map((spot, i) => (
        <group
          key={i}
          ref={(g) => {
            ghostRefs.current[i] = g;
          }}
          name={`sunrise-silhouette-${i}`}
          position={spot}
          rotation={[0, yawToDimView(spot[0], spot[2]), 0]}
        >
          <SilhouetteGhost opacity={silhouetteOpacity(0, reducedScares)} />
        </group>
      ))}
    </group>
  );
}

// ── Furniture ──────────────────────────────────────────────────────

function Bed() {
  const [cx, , cz] = BED.centre;
  const headZ = cz - BED.length / 2;
  return (
    <group name="bed">
      {/* Base and mattress */}
      <mesh position={[cx, 0.22, cz]}>
        <boxGeometry args={[BED.width, 0.26, BED.length]} />
        <meshStandardMaterial color={WOOD} roughness={0.8} metalness={0} />
      </mesh>
      <mesh position={[cx, 0.44, cz]}>
        <boxGeometry args={[BED.width - 0.06, 0.18, BED.length - 0.06]} />
        <meshStandardMaterial color={MATTRESS} roughness={1} metalness={0} />
      </mesh>
      {/* Legs */}
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh key={`${sx}${sz}`} position={[cx + sx * (BED.width / 2 - 0.05), 0.045, cz + sz * (BED.length / 2 - 0.05)]}>
          <boxGeometry args={[0.07, 0.09, 0.07]} />
          <meshStandardMaterial color={WOOD} roughness={0.8} metalness={0} />
        </mesh>
      ))}
      {/* Headboard (back) and a low footboard */}
      <mesh position={[cx, 0.5, headZ + 0.03]}>
        <boxGeometry args={[BED.width + 0.06, 1.0, 0.06]} />
        <meshStandardMaterial color={WOOD} roughness={0.75} metalness={0} />
      </mesh>
      <mesh position={[cx, 0.32, headZ + BED.length - 0.03]}>
        <boxGeometry args={[BED.width + 0.06, 0.64, 0.06]} />
        <meshStandardMaterial color={WOOD} roughness={0.75} metalness={0} />
      </mesh>
      {/* Pillow */}
      <mesh position={[cx, BED.top + 0.03, headZ + 0.28]} rotation={[0, 0, HALF_PI]} scale={[0.42, 1, 0.7]}>
        <capsuleGeometry args={[0.16, 0.55, 4, 10]} />
        <meshStandardMaterial color={PILLOW} roughness={1} metalness={0} />
      </mesh>
      {/* Blanket, turned down near the pillow, hanging a little over the side */}
      <mesh position={[cx, BED.top + 0.005, cz + 0.23]}>
        <boxGeometry args={[BED.width + 0.04, 0.05, BED.length - 0.56]} />
        <meshStandardMaterial color={BLANKET} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[cx + BED.width / 2 + 0.015, BED.top - 0.12, cz + 0.23]}>
        <boxGeometry args={[0.02, 0.24, BED.length - 0.56]} />
        <meshStandardMaterial color={BLANKET} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[cx, BED.top + 0.035, headZ + 0.62]}>
        <boxGeometry args={[BED.width + 0.04, 0.03, 0.18]} />
        <meshStandardMaterial color={BLANKET_FOLD} roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}

function Nightstand({ secondHandRef }: { secondHandRef: RefObject<Group | null> }) {
  const [nx, , nz] = NIGHTSTAND.centre;
  const [w, h, d] = NIGHTSTAND.size;
  return (
    <group name="nightstand">
      <mesh position={[nx, h / 2, nz]}>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={WOOD} roughness={0.8} metalness={0} />
      </mesh>
      {/* Drawer and knob */}
      <mesh position={[nx, h * 0.68, nz + d / 2 + 0.005]}>
        <boxGeometry args={[w - 0.06, h * 0.32, 0.01]} />
        <meshStandardMaterial color="#9b6a48" roughness={0.8} metalness={0} />
      </mesh>
      <mesh position={[nx, h * 0.68, nz + d / 2 + 0.02]}>
        <sphereGeometry args={[0.018, 8, 6]} />
        <meshStandardMaterial color={BRASS} roughness={0.4} metalness={0.6} />
      </mesh>

      {/* Alarm clock: a red twin-bell clock with a softly glowing dial, facing the room */}
      <group name="alarm-clock" position={CLOCK_FACE} rotation={[0, CLOCK_YAW, 0]}>
        <mesh rotation={[HALF_PI, 0, 0]} position={[0, 0, -0.03]}>
          <cylinderGeometry args={[0.1, 0.1, 0.06, 20]} />
          <meshStandardMaterial color={CLOCK_RED} roughness={0.5} metalness={0.1} />
        </mesh>
        <mesh position={[0, 0, 0.001]}>
          <circleGeometry args={[0.085, 24]} />
          <meshStandardMaterial color={CLOCK_DIAL} emissive={CLOCK_DIAL} emissiveIntensity={0.3} roughness={0.8} metalness={0} />
        </mesh>
        {/* Hour marks at 12, 3, 6 and 9 */}
        {[0, 1, 2, 3].map((q) => (
          <group key={q} rotation={[0, 0, (-q * Math.PI) / 2]} position={[0, 0, 0.003]}>
            <mesh position={[0, 0.07, 0]}>
              <planeGeometry args={[0.008, 0.016]} />
              <meshBasicMaterial color={HAND} />
            </mesh>
          </group>
        ))}
        <group rotation={[0, 0, HOUR_ANGLE]} position={[0, 0, 0.005]}>
          <mesh position={[0, 0.022, 0]}>
            <planeGeometry args={[0.01, 0.046]} />
            <meshBasicMaterial color={HAND} />
          </mesh>
        </group>
        <group rotation={[0, 0, MINUTE_ANGLE]} position={[0, 0, 0.007]}>
          <mesh position={[0, 0.032, 0]}>
            <planeGeometry args={[0.007, 0.066]} />
            <meshBasicMaterial color={HAND} />
          </mesh>
        </group>
        <group ref={secondHandRef} position={[0, 0, 0.009]}>
          <mesh position={[0, 0.03, 0]}>
            <planeGeometry args={[0.003, 0.074]} />
            <meshBasicMaterial color={CLOCK_RED} />
          </mesh>
        </group>
        <mesh position={[0, 0, 0.011]}>
          <circleGeometry args={[0.007, 10]} />
          <meshBasicMaterial color={HAND} />
        </mesh>
        {/* Bells, the hammer between them, and two little feet */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.068, 0.088, -0.03]} rotation={[0, 0, side * -0.5]}>
            <sphereGeometry args={[0.038, 12, 8, 0, TWO_PI, 0, HALF_PI]} />
            <meshStandardMaterial color={BRASS} roughness={0.35} metalness={0.7} />
          </mesh>
        ))}
        <mesh position={[0, 0.11, -0.03]}>
          <boxGeometry args={[0.012, 0.03, 0.012]} />
          <meshStandardMaterial color={BRASS} roughness={0.35} metalness={0.7} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.06, -0.12, -0.03]}>
            <cylinderGeometry args={[0.008, 0.012, 0.04, 6]} />
            <meshStandardMaterial color={BRASS} roughness={0.35} metalness={0.7} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** A small framed sunrise picture above the bed head. */
function Picture() {
  const x = BED.centre[0];
  const z = ROOM.backZ + 0.015;
  return (
    <group name="picture" position={[x, 1.55, z]}>
      <mesh>
        <boxGeometry args={[0.5, 0.38, 0.025]} />
        <meshStandardMaterial color={WOOD} roughness={0.7} metalness={0} />
      </mesh>
      <mesh position={[0, 0, 0.014]}>
        <planeGeometry args={[0.42, 0.3]} />
        <meshStandardMaterial color="#f6d08a" roughness={1} metalness={0} />
      </mesh>
      <mesh position={[0.06, -0.02, 0.016]}>
        <circleGeometry args={[0.07, 16]} />
        <meshStandardMaterial color="#f08a4b" roughness={1} metalness={0} />
      </mesh>
      <mesh position={[0, -0.1, 0.018]}>
        <planeGeometry args={[0.42, 0.1]} />
        <meshStandardMaterial color="#6f8f5a" roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}

/** A potted plant beside the desk. */
function Plant() {
  return (
    <group name="plant" position={PLANT}>
      <mesh position={[0, 0.13, 0]}>
        <cylinderGeometry args={[0.14, 0.1, 0.26, 12]} />
        <meshStandardMaterial color={POT} roughness={0.9} metalness={0} />
      </mesh>
      {[
        [0, 0.5, 0, 0, 0],
        [0.08, 0.45, 0.02, -0.5, 0.2],
        [-0.08, 0.44, 0.03, 0.5, -0.1],
        [0.02, 0.42, -0.08, 0.1, 0.5],
        [-0.03, 0.4, 0.09, -0.2, -0.5],
      ].map(([x, y, z, rz, rx], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[rx, 0, rz]}>
          <coneGeometry args={[0.06, 0.48, 6]} />
          <meshStandardMaterial color={LEAF} roughness={0.9} metalness={0} />
        </mesh>
      ))}
    </group>
  );
}

// ── Computer and the Approve_Screen ────────────────────────────────

const SCREEN_PX = { w: 1024, h: 640 } as const;
const YES_PX = { w: 380, h: 150 } as const;

function Computer({
  hovered,
  approve,
  dispatch,
}: {
  hovered: boolean;
  approve: boolean;
  dispatch: Dispatch<GameAction>;
}) {
  const [sx, sy, sz] = SCREEN.centre;
  const bodyZ = sz - 0.016;
  const deskTop = DESK.size[1];
  const glow = hovered ? 0.45 : 0;

  const screen = useMemo(() => createPaintedTexture(SCREEN_PX.w, SCREEN_PX.h), []);
  useEffect(() => () => screen.texture.dispose(), [screen]);
  usePaint(screen, approve ? paintApprove : paintStandby);

  return (
    <>
      {/* Stand */}
      <mesh position={[sx, deskTop + 0.008, bodyZ - 0.02]}>
        <boxGeometry args={[0.2, 0.016, 0.13]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.6} metalness={0.2} />
      </mesh>
      <mesh position={[sx, (deskTop + sy - SCREEN.height / 2) / 2 + 0.01, bodyZ - 0.03]}>
        <boxGeometry args={[0.035, sy - SCREEN.height / 2 - deskTop, 0.025]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.6} metalness={0.2} />
      </mesh>
      {/* Body */}
      <mesh position={[sx, sy, bodyZ]}>
        <boxGeometry args={[SCREEN.width + 0.05, SCREEN.height + 0.05, 0.03]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.6} metalness={0.2} />
      </mesh>
      {/* Screen: unlit, kept out of the bloom so its text stays crisp */}
      <NoBloom>
        <mesh name="computer-screen" position={[sx, sy, sz + 0.002]}>
          <planeGeometry args={[SCREEN.width, SCREEN.height]} />
          <meshBasicMaterial map={screen.texture} toneMapped={false} />
        </mesh>
      </NoBloom>
      {/* Keyboard and mouse */}
      <mesh position={[sx, deskTop + 0.012, -1.72]}>
        <boxGeometry args={[0.42, 0.022, 0.14]} />
        <meshStandardMaterial color={KEYBOARD} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.7} metalness={0} />
      </mesh>
      {[-0.035, 0, 0.035].map((dz) => (
        <mesh key={dz} position={[sx, deskTop + 0.024, -1.72 + dz]}>
          <boxGeometry args={[0.38, 0.004, 0.022]} />
          <meshStandardMaterial color="#b9b3a8" roughness={0.8} metalness={0} />
        </mesh>
      ))}
      <mesh position={[sx + 0.3, deskTop + 0.012, -1.7]}>
        <boxGeometry args={[0.06, 0.022, 0.1]} />
        <meshStandardMaterial color={KEYBOARD} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.7} metalness={0} />
      </mesh>
      {approve && <ApproveButtons dispatch={dispatch} />}
    </>
  );
}

/** The two "[YES]" plaques on the Approve_Screen. Both send `approve`. One shared texture. */
function ApproveButtons({ dispatch }: { dispatch: Dispatch<GameAction> }) {
  const label = useMemo(() => createPaintedTexture(YES_PX.w, YES_PX.h), []);
  useEffect(() => () => label.texture.dispose(), [label]);
  usePaint(label, paintYes);

  return (
    <>
      {YES_PLAQUES.offsets.map(([dx, dy], i) => (
        <YesPlaque
          key={i}
          index={i}
          texture={label.texture}
          position={[SCREEN.centre[0] + dx, SCREEN.centre[1] + dy, SCREEN.centre[2] + 0.008]}
          onSelect={() => dispatch({ type: "approve" })}
        />
      ))}
    </>
  );
}

function YesPlaque({
  index,
  texture,
  position,
  onSelect,
}: {
  index: number;
  texture: CanvasTexture;
  position: [number, number, number];
  onSelect: () => void;
}) {
  const { hovered, handlers } = useClickable(true, "[YES]", onSelect);
  return (
    <NoBloom>
      <mesh name={`approve-yes-${index + 1}`} position={position} scale={hovered ? 1.1 : 1} {...handlers}>
        <planeGeometry args={[YES_PLAQUES.width, YES_PLAQUES.height]} />
        <meshBasicMaterial map={texture} color={hovered ? "#ffffff" : "#e4e0d8"} toneMapped={false} />
      </mesh>
    </NoBloom>
  );
}

// ── Ghost silhouette ───────────────────────────────────────────────

/** Eye opacity relative to the body (the eyes read a touch more solid). */
const EYE_OPACITY_FACTOR = 2.2;
const HEM_BUMPS = [0, 1, 2, 3, 4, 5, 6] as const;

/**
 * A small, cute sheet-ghost silhouette: a round head, a flared skirt with a
 * wavy hem and two dark eyes. Translucent, unlit, no depth writes. The
 * SunriseEnding fades every material under it each frame; eye materials are
 * marked with `userData.eye`.
 */
function SilhouetteGhost({ opacity }: { opacity: number }) {
  const eyeOpacity = Math.min(1, opacity * EYE_OPACITY_FACTOR);
  return (
    <group>
      <mesh position={[0, 0.14, 0]}>
        <sphereGeometry args={[0.14, 14, 10, 0, TWO_PI, 0, HALF_PI]} />
        <meshBasicMaterial color={GHOST} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.14, 0.19, 0.24, 14, 1, true]} />
        <meshBasicMaterial color={GHOST} transparent opacity={opacity} depthWrite={false} side={DoubleSide} />
      </mesh>
      {HEM_BUMPS.map((k) => {
        const ang = (k / HEM_BUMPS.length) * TWO_PI;
        return (
          <mesh key={k} position={[Math.sin(ang) * 0.165, -0.1, Math.cos(ang) * 0.165]}>
            <sphereGeometry args={[0.04, 8, 6]} />
            <meshBasicMaterial color={GHOST} transparent opacity={opacity} depthWrite={false} />
          </mesh>
        );
      })}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.05, 0.17, 0.142]} scale={[0.8, 1.2, 1]} renderOrder={1}>
          <circleGeometry args={[0.022, 12]} />
          <meshBasicMaterial
            color={GHOST_EYES}
            transparent
            opacity={eyeOpacity}
            depthWrite={false}
            userData={{ eye: true }}
          />
        </mesh>
      ))}
    </group>
  );
}
