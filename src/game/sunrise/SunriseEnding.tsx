"use client";

// SunriseEnding: the clean-contract ending (Requirements 19.1, 19.3, 19.5–19.8,
// 20.5). A small, worn bedroom at dawn, built from real CC0 Poly Haven assets,
// mounted by the Scene for the three sunrise beats as ONE persistent subtree
// (keyed "sunrise"), so the curtains and the light keep animating across
// bedroomDim → bedroomLit → computer.
//
// Layout (sunrise/bedroomLayout.ts, "bedroom" camera space): the window with
// two heavy burgundy curtains on the back wall; the GothicBed_01 along the
// left wall with its head at the back, a ClassicNightstand_01 beside it with
// the alarm_clock_01 on top; a dark plank desk right of the window with the
// computer, a keyboard, a few papers and a steaming mug; an ArmChair_01 in
// the front-left corner, a framed picture (fancy_picture_frame_01) above the
// bed head, a worn rug where the sun lands, a plant and the door.
//
// Look: PBR surfaces in the local CC0 texture sets (old_wood_floor floor,
// decrepit_wallpaper walls in a warmer, lighter tint than the manor,
// damaged_plaster ceiling and window reveals, dark_wooden_planks skirting,
// cornice, window frame, desk and door). The canvas is `flat` here (no tone
// mapping) and has no flashlight; on High the bloom (threshold 1.4) only
// catches the rising sun outside.
//
// What happens:
// - bedroomDim: cool, low pre-dawn light (dark but readable), light leaking
//   faintly through the closed curtains. The clock's second hand ticks once a
//   second (its glTF node, turned about the dial axis; GameRoot plays the
//   "alarm" loop, so the text-only house hears it too). Faint presences, soft
//   blue-grey smoke wisps (decoration only, no Finding data), linger in the
//   corners and over the bed. Clicking the curtains sends { type: "open-curtains" }.
// - curtainsOpen: the curtains part over CURTAIN_OPEN_SEC and warm light in
//   the Sunrise_Colour (DARK_THEME.sunrise) fills the room within 3 s
//   (sunriseLight.ts lightLevel): the warm directional sun, a warm ambient /
//   sky ramp, soft additive sunbeams from the four window panes, a sunny
//   patch on the floor, dust glinting in the beams (High) and the sky outside
//   turning gold as the sun clears the hills. The wisps dissolve (and drift up
//   a little) as the light comes in. The alarm stops (in GameRoot).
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
// stops the second hand, the steam, the drifting smoke, the dust and the
// beams' slow shimmer, and the wisps fade without drifting up. Reduced scares
// makes the wisps fainter and still. Read on every frame, so a toggle applies
// at once.
//
// Quality: Low drops the extra warm fill light at the window (one fewer
// light), the dust in the beams and some of the smoke.
//
// Hover (Requirement 20.5): every clickable object brightens while the pointer
// is over it, with a pointer cursor; the cursor is restored on pointer out,
// when the object stops being clickable, and on unmount. Each clickable also
// carries its interactionUserData tag (camera/aim.ts) with the same prompt,
// for the crosshair and the E key. Models and decorative effects never take
// raycasts, so they cannot block a click.
//
// Disposal: declarative JSX geometry and materials are disposed by R3F. The
// wall, curtain, floor-patch, sunbeam, smoke, steam and dust geometries and
// shader materials are made in useMemo and disposed in effect cleanups, as are
// the monitor's and the "[YES]" CanvasTextures. Models and PBR materials come
// from manorAssets.ts, which disposes its own.
//
// Triangles: see bedroomTriangleEstimate() in bedroomLayout.ts (about 40,000,
// under the 60,000 room-prop budget).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type RefObject } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  LinearFilter,
  Matrix4,
  Path,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type AmbientLight,
  type DirectionalLight,
  type Group,
  type HemisphereLight,
  Mesh,
  type MeshBasicMaterial,
  type NormalOrGLBufferAttributes,
  MeshStandardMaterial,
  type Object3D,
  type PointLight,
  type Points,
} from "three";
import { DARK_THEME } from "@/lib/theme";
import { interactionUserData } from "@/game/camera/aim";
import { DEFAULT_FOV } from "@/game/camera/viewpoints";
import { ignoreRaycasts, tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
import NoBloom from "@/game/effects/NoBloom";
import type { Quality, Vec3 } from "@/game/rooms/costume";
import type { GameAction } from "@/game/state/actions";
import type { PlaythroughState } from "@/game/state/playthrough";
import { resolveBodyFontStack } from "@/game/text/drawClause";
import {
  ARMCHAIR_PLACEMENT,
  BED_PLACEMENT,
  CLOCK_HAND_BASE_DEG,
  CLOCK_PLACEMENT,
  CLOCK_TIME,
  CURTAINS,
  CURTAIN_FOLD_DEPTH,
  CURTAIN_OPEN_FOLD_SCALE,
  DESK,
  DOOR,
  KEYBOARD,
  MUG,
  NIGHTSTAND_PLACEMENT,
  PICTURE,
  PLANT,
  PLANT_POT_RADIUS,
  RIGHT_CURTAIN_DZ,
  ROOM,
  RUG,
  SCREEN,
  SILHOUETTE_HEIGHTS,
  SILHOUETTE_SPOTS,
  SILL_FRONT_Z,
  SILL_OVERHANG,
  SUN_DIRECTION,
  WINDOW,
  WINDOW_TRANSOM_Y,
  YES_PLAQUES,
  clockHandDeg,
  clockHandTurnRad,
  secondHandDeg,
  sunPatchQuads,
  sunShafts,
} from "@/game/sunrise/bedroomLayout";
import {
  curtainOpenFraction,
  lightLevel,
  presencesStill,
  silhouetteOpacity,
  silhouetteRise,
  sunbeamStrength,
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
/** Tints over the CC0 diffuse maps: warmer and lighter than the manor's. */
const TINT = {
  floor: "#9a8270",
  wallpaper: "#c9b9a0",
  ceiling: "#cfc6b8",
  reveal: "#b9ae9e",
  trim: "#5e4a3b",
  desk: "#7a6250",
  door: "#5a4636",
  rug: "#9a5a48",
} as const;
const CURTAIN = "#5e2630";
const IRON = "#2b2622";
const BRASS = "#8c6c3a";
const MONITOR = "#1d1d21";
const KEYBOARD_GREY = "#2c2c30";
const KEYCAP = "#3a3a40";
const MUG_GLAZE = "#d9d2c3";
const COFFEE = "#2e1b10";
const COFFEE_DREGS = "#4a2e1c";
const POT = "#8f5236";
const SOIL = "#2a1e16";
const LEAF = "#4d6b3c";
const PAPER = "#e9e4d8";
const HOVER_WARM = "#ffcf80";
/** The presences' smoke: a soft, dark blue-grey. */
const WISP_COLOUR = new Color("#6c7790");
const STEAM_COLOUR = new Color("#f3efe8");
const BEAM_COLOUR = new Color("#ffd9a0");
const DUST_COLOUR = new Color("#ffe6c0");
const PATCH_COLOUR = new Color(SUN);

// Light ramps: dim pre-dawn (0) → full sunrise (1).
const AMBIENT_DIM = new Color("#6f7aa6");
const AMBIENT_LIT = new Color("#ffe3bd");
const SKY_DIM = new Color("#55628f");
const SKY_LIT = new Color("#ffd89a");
const GROUND_DIM = new Color("#1d1824");
const GROUND_LIT = new Color("#7a5234");
const OUTSIDE_DIM = new Color("#1b2240");
const OUTSIDE_LIT = new Color("#ffcf7e");
const HORIZON_DIM = new Color("#29304f");
const HORIZON_LIT = new Color("#ffa95a");
const HILLS_DIM = new Color("#0d1020");
const HILLS_LIT = new Color("#4a3a28");
/** Cool pre-dawn light seeping through the closed curtains (emissive). */
const CURTAIN_GLOW = new Color("#3b3456");
/** The rising sun outside: brighter than white, so the High bloom catches it (and nothing else). */
const SUN_DISC_HDR = new Color("#ffe6a0").multiplyScalar(2.6);

const AMBIENT_INTENSITY = { dim: 0.35, lit: 0.5 } as const;
const HEMI_INTENSITY = { dim: 0.5, lit: 0.8 } as const;
/** The "sun": a directional light along SUN_DIRECTION, in through the window. */
const SUN_INTENSITY = 2.2;
const SUN_POSITION: Vec3 = [-SUN_DIRECTION[0] * 8, -SUN_DIRECTION[1] * 8, -SUN_DIRECTION[2] * 8];
/** Warm fill just inside the window (High only). */
const WINDOW_FILL_INTENSITY = 2.6;
/** Cool pre-dawn glow behind the closed curtains. */
const PREDAWN_INTENSITY = 1.1;
/** Backlit curtain glow in the dim room (emissive), fading as the room lights up. */
const CURTAIN_GLOW_DIM = 0.35;
const FLOOR_PATCH_OPACITY = 0.3;
/** Height of the sun disc's centre outside: below the hills before dawn, just above them once risen. */
const SUN_DISC_Y = { dim: -0.4, lit: 1.15 } as const;

/** A long pause (tab switch) must not jump the animation. */
const MAX_DELTA_SEC = 0.1;
const HALF_PI = Math.PI / 2;
const TWO_PI = Math.PI * 2;
/** Point sprites never get bigger than this (pixels), whatever the GPU allows. */
const MAX_POINT_PX = 256;

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Deterministic pseudo-random numbers (mulberry32), so the smoke and dust are the same every visit. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pixels per metre at 1 m from the camera, for sizing point sprites in metres. */
function pixelsPerMetre(heightPx: number, pixelRatio: number, fovDeg: number): number {
  return (heightPx * pixelRatio) / (2 * Math.tan((fovDeg * Math.PI) / 360));
}

function fovOf(camera: object): number {
  return "fov" in camera && typeof camera.fov === "number" ? camera.fov : DEFAULT_FOV;
}

// ── Shared animation state ─────────────────────────────────────────

/** What the main frame loop works out each frame; the parts of the room read it. */
interface Anim {
  /** Seconds since the curtains opened (Infinity when mounted with them already open). */
  openSec: number;
  /** Seconds the clock has run (stops under reduced motion). */
  clockSec: number;
  /** Seconds for the idle motion: smoke, steam, dust, beam shimmer (stops under reduced motion). */
  idleSec: number;
  /** lightLevel: 0 dim … 1 full sunrise. */
  level: number;
}

// ── Pure helpers (exported for tests) ──────────────────────────────

/**
 * How far a point of a curtain is pushed out of its plane by the folds
 * (metres, before the bunching scale): about six deep folds across, a little
 * irregular, slightly deeper towards the top where the fabric gathers on the
 * rod. `u` runs 0 … 1 across the curtain, `v` 0 (hem) … 1 (top). Always
 * within ±CURTAIN_FOLD_DEPTH.
 */
export function curtainFoldZ(u: number, v: number): number {
  const folds = 0.8 * Math.sin(u * 6 * TWO_PI) + 0.2 * Math.sin(u * 17.3 + 1.1);
  return CURTAIN_FOLD_DEPTH * folds * (0.8 + 0.2 * Math.min(1, Math.max(0, v)));
}

/** One flat card of a sunbeam: a plane along the beam, centred on it. */
export interface SunbeamCard {
  position: Vec3;
  /** Quaternion [x, y, z, w]: turns the plane's local +y along the beam (SUN_DIRECTION). */
  quaternion: [number, number, number, number];
  /** Across the beam (the plane's local x). */
  width: number;
  /** Along the beam (the plane's local y), window to floor. */
  length: number;
  /** The card's normal, perpendicular to the beam. */
  normal: Vec3;
}

/**
 * The sunbeams as crossed pairs of soft cards, one pair per window pane
 * (sunShafts in bedroomLayout.ts): one card spread across the beam
 * horizontally, one vertically, both running from the pane to the floor. A
 * soft, view-faded shader on each makes the pair read as a hazy shaft from
 * any angle, for 4 triangles a pane.
 */
export function sunbeamCards(): readonly SunbeamCard[] {
  const out: SunbeamCard[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  for (const s of sunShafts()) {
    const x = new Vector3(...s.xAxis);
    const y = new Vector3(...s.yAxis);
    const z = new Vector3(...s.zAxis);
    // Card A spans xAxis × zAxis (normal −yAxis); card B spans yAxis × zAxis (normal xAxis).
    const pairs: [Vector3, Vector3, number][] = [
      [x, y.clone().negate(), s.size[0]],
      [y, x, s.size[1]],
    ];
    for (const [across, normal, width] of pairs) {
      m.makeBasis(across, z, normal);
      q.setFromRotationMatrix(m);
      out.push({
        position: s.centre,
        quaternion: [q.x, q.y, q.z, q.w],
        width,
        length: s.size[2],
        normal: [normal.x, normal.y, normal.z],
      });
    }
  }
  return out;
}

/**
 * Starting positions for the dust glinting in the sunbeams: spread through the
 * middle of the four shafts (within 40 % of each shaft's size across,
 * 10 … 80 % along its length, so none sinks into the floor). Deterministic.
 */
export function beamDustPositions(count: number, seed = 0x5a17): Float32Array {
  const rand = seeded(seed);
  const shafts = sunShafts();
  const out = new Float32Array(Math.max(0, count) * 3);
  for (let i = 0; i < count; i++) {
    const s = shafts[i % shafts.length];
    const a = (rand() - 0.5) * 0.8 * s.size[0];
    const b = (rand() - 0.5) * 0.8 * s.size[1];
    const c = (0.1 + rand() * 0.7 - 0.5) * s.size[2];
    for (let k = 0; k < 3; k++) {
      out[i * 3 + k] = s.centre[k] + s.xAxis[k] * a + s.yAxis[k] * b + s.zAxis[k] * c;
    }
  }
  return out;
}

/** One presence's smoke: point offsets (around its spot), per-point phase and size (metres). */
export interface WispCloud {
  positions: Float32Array;
  phases: Float32Array;
  sizes: Float32Array;
}

/**
 * The points of one smoky wisp `height` metres tall, centred on its spot: a
 * loose column that is widest in the upper middle and frays to nothing at
 * the bottom, at most 0.3 × height from its axis. Deterministic per seed.
 */
export function wispCloud(height: number, count: number, seed: number): WispCloud {
  const rand = seeded(seed);
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = rand(); // 0 bottom … 1 top
    const radius = 0.3 * height * Math.pow(Math.sin(Math.PI * (0.15 + 0.8 * v)), 0.8) * Math.sqrt(rand());
    const angle = rand() * TWO_PI;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = (v - 0.5) * height;
    positions[i * 3 + 2] = Math.sin(angle) * radius * 0.7;
    phases[i] = rand() * TWO_PI;
    sizes[i] = height * (0.28 + 0.3 * rand()) * (0.6 + 0.4 * v);
  }
  return { positions, phases, sizes };
}

// ── Shaders ────────────────────────────────────────────────────────

const NOISE_GLSL = /* glsl */ `
  float ccHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float ccNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ccHash(i), ccHash(i + vec2(1.0, 0.0)), f.x), mix(ccHash(i + vec2(0.0, 1.0)), ccHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`;

/** A sunbeam card: soft across, fading towards the floor, faded when seen edge-on, slow dusty streaks. */
const BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    vFacing = abs(dot(n, normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }
`;
const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uStrength;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  varying float vFacing;
  ${NOISE_GLSL}
  void main() {
    float across = abs(vUv.x - 0.5) * 2.0;
    float soft = 1.0 - smoothstep(0.25, 1.0, across);
    float along = smoothstep(0.0, 0.06, vUv.y) * (1.0 - 0.65 * smoothstep(0.2, 1.0, vUv.y)) * (1.0 - smoothstep(0.93, 1.0, vUv.y));
    float streaks = 0.6 + 0.4 * ccNoise(vec2(vUv.x * 7.0 + uSeed, vUv.y * 1.6 - uTime * 0.05));
    float haze = 0.85 + 0.15 * ccNoise(vec2(vUv.x * 19.0 - uTime * 0.07, vUv.y * 9.0 + uSeed * 1.3));
    float a = soft * along * streaks * haze * smoothstep(0.05, 0.55, vFacing) * uStrength;
    gl_FragColor = vec4(uColour * a, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The sunny patch on the floor: the four panes with soft edges. */
const PATCH_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const PATCH_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 e = min(vUv, 1.0 - vUv);
    float soft = smoothstep(0.0, 0.12, e.x) * smoothstep(0.0, 0.12, e.y);
    gl_FragColor = vec4(uColour * soft * uOpacity, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Smoke (the presences) and steam (the mug): soft, noisy, alpha-blended puffs sized in metres. */
const SMOKE_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  uniform float uTime;
  uniform float uScale;
  uniform float uDrift;
  uniform float uRise;
  varying float vAlpha;
  varying float vPhase;
  void main() {
    vec3 p = position;
    float t = uTime * 0.35 + aPhase;
    // Presences: a slow swirl (uDrift metres). Steam: each puff rises uRise metres and fades.
    p.x += uDrift * (sin(t) + 0.6 * sin(t * 0.63 + p.y * 3.0));
    p.z += uDrift * cos(t * 0.8);
    p.y += uDrift * 0.6 * sin(t * 0.5);
    float life = uRise > 0.0 ? fract(uTime * 0.45 + aPhase / 6.2831853) : 0.5;
    p.y += uRise * life;
    p.x += uRise > 0.0 ? 0.08 * uRise * sin(life * 5.0 + aPhase) : 0.0;
    float grow = uRise > 0.0 ? 0.6 + 0.9 * life : 1.0;
    vAlpha = uRise > 0.0 ? sin(life * 3.14159265) : 1.0;
    vPhase = aPhase;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * grow * uScale / max(-mv.z, 0.2), 1.0, ${MAX_POINT_PX.toFixed(1)});
  }
`;
const SMOKE_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uOpacity;
  varying float vAlpha;
  varying float vPhase;
  ${NOISE_GLSL}
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float soft = smoothstep(0.5, 0.05, d);
    float n = ccNoise(gl_PointCoord * 3.5 + vec2(vPhase * 3.1, vPhase * 1.7));
    float a = soft * soft * (0.45 + 0.55 * n) * vAlpha * uOpacity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(uColour, a);
    #include <colorspace_fragment>
  }
`;

/** Dust in the sunbeams: tiny additive motes, only as bright as the beams. */
const DUST_VERTEX = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  void main() {
    vec3 p = position + 0.035 * vec3(sin(uTime * 0.4 + aPhase), sin(uTime * 0.27 + aPhase * 1.7), cos(uTime * 0.33 + aPhase));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * (2.0 + fract(aPhase * 7.13) * 2.0) * (1.6 / max(-mv.z, 0.25)), 1.0, 7.0);
  }
`;
const DUST_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uStrength;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColour * soft * uStrength * 2.2, 1.0);
    #include <colorspace_fragment>
  }
`;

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

export default function SunriseEnding({
  state,
  dispatch,
  reducedMotion,
  reducedScares,
  quality,
}: SunriseEndingProps) {
  const { beat, curtainsOpen, coffeeDrunk } = state;
  const high = quality === "High";

  // ── Clickables ──
  const curtains = useClickable(beat === "bedroomDim", "Open the curtains", () => dispatch({ type: "open-curtains" }));
  const atBedside = beat === "bedroomDim" || beat === "bedroomLit";
  const mug = useClickable(atBedside && !coffeeDrunk, "Drink the coffee", () => dispatch({ type: "drink-coffee" }));
  const computer = useClickable(atBedside, "Go to the computer", () => dispatch({ type: "go-to-computer" }));

  // ── Animated parts ──
  const anim = useRef<Anim>({
    openSec: curtainsOpen ? Number.POSITIVE_INFINITY : 0,
    clockSec: 0,
    idleSec: 0,
    level: curtainsOpen ? 1 : 0,
  });
  const ambientRef = useRef<AmbientLight>(null);
  const hemiRef = useRef<HemisphereLight>(null);
  const sunRef = useRef<DirectionalLight>(null);
  const fillRef = useRef<PointLight>(null);
  const predawnRef = useRef<PointLight>(null);
  /** [left, right] curtain groups. */
  const curtainRefs = useRef<(Group | null)[]>([]);
  const curtainMatRefs = useRef<(MeshStandardMaterial | null)[]>([]);

  useFrame((_, delta) => {
    const a = anim.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (curtainsOpen) a.openSec += dt;
    if (!reducedMotion) {
      a.clockSec += dt;
      a.idleSec += dt;
    }
    const level = lightLevel(a.openSec, curtainsOpen, reducedMotion);
    a.level = level;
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

    // Curtains slide apart and bunch up at the window edges; their folds deepen as they bunch.
    const offset = lerp(CURTAINS.closedOffset, CURTAINS.openOffset, open);
    const scaleX = lerp(1, CURTAINS.openScale, open);
    const foldScale = lerp(1, CURTAIN_OPEN_FOLD_SCALE, open);
    curtainRefs.current.forEach((c, i) => {
      if (!c) return;
      c.position.x = WINDOW.centre[0] + (i === 0 ? offset : -offset);
      c.scale.set(scaleX, 1, foldScale);
    });
    for (const m of curtainMatRefs.current) {
      if (!m) continue;
      if (curtains.hovered) {
        m.emissive.set(HOVER_WARM);
        m.emissiveIntensity = 0.3;
      } else {
        m.emissive.copy(CURTAIN_GLOW);
        m.emissiveIntensity = CURTAIN_GLOW_DIM * (1 - level);
      }
    }
  });

  const curtainGeometry = useMemo(() => makeCurtainGeometry(CURTAINS.width, CURTAINS.top - CURTAINS.bottom), []);
  useEffect(() => () => curtainGeometry.dispose(), [curtainGeometry]);
  const curtainY = (CURTAINS.top + CURTAINS.bottom) / 2;

  return (
    <group name="sunrise-bedroom">
      {/* ── Lights (4 on Low, 5 on High; no shadows, no flicker) ── */}
      <ambientLight ref={ambientRef} color={AMBIENT_DIM} intensity={AMBIENT_INTENSITY.dim} />
      <hemisphereLight ref={hemiRef} args={[SKY_DIM, GROUND_DIM, HEMI_INTENSITY.dim]} />
      <directionalLight ref={sunRef} color={SUN} intensity={0} position={SUN_POSITION} />
      {high && (
        <pointLight
          ref={fillRef}
          color={SUN}
          intensity={0}
          distance={6}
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

      <BedroomShell />
      <WindowAndOutside anim={anim} />

      {/* ── Curtains (clickable in the dim room) ── */}
      <group name="curtains" {...curtains.handlers}>
        {[0, 1].map((i) => (
          <group
            key={i}
            ref={(g) => {
              curtainRefs.current[i] = g;
            }}
            position={[
              WINDOW.centre[0] + (i === 0 ? 1 : -1) * CURTAINS.closedOffset,
              curtainY,
              CURTAINS.z + (i === 0 ? 0 : RIGHT_CURTAIN_DZ),
            ]}
          >
            <mesh name={i === 0 ? "curtain-left" : "curtain-right"} geometry={curtainGeometry}>
              <meshStandardMaterial
                ref={(m) => {
                  curtainMatRefs.current[i] = m;
                }}
                color={CURTAIN}
                emissive={CURTAIN_GLOW}
                emissiveIntensity={CURTAIN_GLOW_DIM}
                roughness={1}
                metalness={0}
                side={DoubleSide}
              />
            </mesh>
          </group>
        ))}
      </group>
      <CurtainRod />

      <SunPatch anim={anim} />
      <Sunbeams anim={anim} high={high} />

      <Furniture anim={anim} />
      <Desk />

      {/* ── Computer (clickable from the bedside) ── */}
      <group name="computer" {...computer.handlers}>
        <Computer hovered={computer.hovered} approve={beat === "computer"} dispatch={dispatch} />
      </group>

      {/* ── Coffee mug (clickable until drunk) ── */}
      <group name="coffee-mug" position={MUG} {...mug.handlers}>
        <Mug hovered={mug.hovered} coffeeDrunk={coffeeDrunk} anim={anim} />
      </group>

      <Presences anim={anim} reducedMotion={reducedMotion} reducedScares={reducedScares} high={high} />
    </group>
  );
}

// ── Shell: walls, floor, ceiling, trim, door ───────────────────────

interface Rect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * A wall in its own frame: x from −width/2 to width/2, y from the floor up,
 * facing +z, with rectangular holes. ShapeGeometry's UVs are the shape's own
 * coordinates, so they are in metres: one per-metre texture repeat tiles
 * every wall at the same real scale.
 */
function wallGeometry(width: number, height: number, holes: readonly Rect[] = []): ShapeGeometry {
  const shape = new Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(width / 2, height);
  shape.lineTo(-width / 2, height);
  shape.closePath();
  for (const h of holes) {
    const hole = new Path();
    hole.moveTo(h.minX, h.minY);
    hole.lineTo(h.minX, h.maxY);
    hole.lineTo(h.maxX, h.maxY);
    hole.lineTo(h.maxX, h.minY);
    hole.closePath();
    shape.holes.push(hole);
  }
  return new ShapeGeometry(shape);
}

const WIN = {
  minX: WINDOW.centre[0] - WINDOW.width / 2,
  maxX: WINDOW.centre[0] + WINDOW.width / 2,
  minY: WINDOW.centre[1] - WINDOW.height / 2,
  maxY: WINDOW.centre[1] + WINDOW.height / 2,
} as const;
/** How deep the window opening is (the wall's thickness). */
const REVEAL_DEPTH = 0.16;
const SKIRTING = { height: 0.13, depth: 0.025 } as const;
const CORNICE = { height: 0.08, depth: 0.05 } as const;

function BedroomShell() {
  const hw = ROOM.halfWidth;
  const depth = ROOM.frontZ - ROOM.backZ;
  const midZ = (ROOM.frontZ + ROOM.backZ) / 2;
  const h = ROOM.height;

  const floor = usePbrMaterial("old_wood_floor", tileRepeat("old_wood_floor", hw * 2, depth, 0.6), {
    color: TINT.floor,
    roughness: 0.85,
  });
  // Per metre: the wall ShapeGeometries have UVs in metres.
  const wallpaper = usePbrMaterial("decrepit_wallpaper", tileRepeat("decrepit_wallpaper", 1, 1, 0.8), {
    color: TINT.wallpaper,
    roughness: 1,
  });
  const ceiling = usePbrMaterial("damaged_plaster", tileRepeat("damaged_plaster", hw * 2, depth), {
    color: TINT.ceiling,
    roughness: 1,
  });
  const reveal = usePbrMaterial("damaged_plaster", [0.35, 0.6], { color: TINT.reveal, roughness: 1 });
  const trim = usePbrMaterial("dark_wooden_planks", [2.4, 0.08], { color: TINT.trim, roughness: 0.85 });
  const doorWood = usePbrMaterial("dark_wooden_planks", [0.45, 1.0], { color: TINT.door, roughness: 0.8 });
  const rug = usePbrMaterial("dirty_carpet", tileRepeat("dirty_carpet", RUG.size[0], RUG.size[1], 1.4), {
    color: TINT.rug,
    roughness: 1,
  });

  const walls = useMemo(
    () => ({
      back: wallGeometry(hw * 2, h, [WIN]),
      side: wallGeometry(depth, h),
      front: wallGeometry(hw * 2, h),
    }),
    [hw, h, depth],
  );
  useEffect(
    () => () => {
      walls.back.dispose();
      walls.side.dispose();
      walls.front.dispose();
    },
    [walls],
  );

  const winW = WIN.maxX - WIN.minX;
  const winH = WIN.maxY - WIN.minY;
  const doorLeft = DOOR.centreX - DOOR.width / 2;
  const doorRight = DOOR.centreX + DOOR.width / 2;

  return (
    <group name="bedroom-shell">
      <mesh name="bedroom-floor" rotation={[-HALF_PI, 0, 0]} position={[0, 0, midZ]} material={floor} receiveShadow>
        <planeGeometry args={[hw * 2, depth]} />
      </mesh>
      <mesh rotation={[HALF_PI, 0, 0]} position={[0, h, midZ]} material={ceiling}>
        <planeGeometry args={[hw * 2, depth]} />
      </mesh>

      {/* Walls: wallpaper, the back one with the window opening */}
      <mesh name="bedroom-back-wall" geometry={walls.back} material={wallpaper} position={[0, 0, ROOM.backZ]} />
      <mesh geometry={walls.side} material={wallpaper} position={[-hw, 0, midZ]} rotation={[0, HALF_PI, 0]} />
      <mesh geometry={walls.side} material={wallpaper} position={[hw, 0, midZ]} rotation={[0, -HALF_PI, 0]} />
      <mesh geometry={walls.front} material={wallpaper} position={[0, 0, ROOM.frontZ]} rotation={[0, Math.PI, 0]} />

      {/* Window reveals: the plaster inside the opening, through the wall's thickness */}
      <group name="window-reveals" position={[0, 0, ROOM.backZ - REVEAL_DEPTH / 2]}>
        <mesh material={reveal} position={[WIN.minX, WINDOW.centre[1], 0]} rotation={[0, HALF_PI, 0]}>
          <planeGeometry args={[REVEAL_DEPTH, winH]} />
        </mesh>
        <mesh material={reveal} position={[WIN.maxX, WINDOW.centre[1], 0]} rotation={[0, -HALF_PI, 0]}>
          <planeGeometry args={[REVEAL_DEPTH, winH]} />
        </mesh>
        <mesh material={reveal} position={[WINDOW.centre[0], WIN.maxY, 0]} rotation={[HALF_PI, 0, 0]}>
          <planeGeometry args={[winW, REVEAL_DEPTH]} />
        </mesh>
        {/* (The sill, in WindowAndOutside, lines the bottom of the opening.) */}
      </group>

      {/* Skirting and cornice in dark planks */}
      <group name="bedroom-trim">
        <mesh material={trim} position={[0, SKIRTING.height / 2, ROOM.backZ + SKIRTING.depth / 2]}>
          <boxGeometry args={[hw * 2, SKIRTING.height, SKIRTING.depth]} />
        </mesh>
        <mesh material={trim} position={[0, SKIRTING.height / 2, ROOM.frontZ - SKIRTING.depth / 2]}>
          <boxGeometry args={[hw * 2, SKIRTING.height, SKIRTING.depth]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`s${side}`} material={trim} position={[side * (hw - SKIRTING.depth / 2), SKIRTING.height / 2, midZ]}>
            <boxGeometry args={[SKIRTING.depth, SKIRTING.height, depth]} />
          </mesh>
        ))}
        <mesh material={trim} position={[0, h - CORNICE.height / 2, ROOM.backZ + CORNICE.depth / 2]}>
          <boxGeometry args={[hw * 2, CORNICE.height, CORNICE.depth]} />
        </mesh>
        <mesh material={trim} position={[0, h - CORNICE.height / 2, ROOM.frontZ - CORNICE.depth / 2]}>
          <boxGeometry args={[hw * 2, CORNICE.height, CORNICE.depth]} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={`c${side}`} material={trim} position={[side * (hw - CORNICE.depth / 2), h - CORNICE.height / 2, midZ]}>
            <boxGeometry args={[CORNICE.depth, CORNICE.height, depth]} />
          </mesh>
        ))}
      </group>

      {/* The bedroom door in the front wall (behind the player on waking) */}
      <group name="bedroom-door" position={[0, 0, ROOM.frontZ]}>
        <mesh material={doorWood} position={[DOOR.centreX, DOOR.height / 2, -0.025]}>
          <boxGeometry args={[DOOR.width, DOOR.height, 0.04]} />
        </mesh>
        {/* Two sunk panels */}
        {[0.33, 0.75].map((k) => (
          <mesh key={k} material={trim} position={[DOOR.centreX, DOOR.height * k, -0.047]}>
            <boxGeometry args={[DOOR.width - 0.22, DOOR.height * 0.3, 0.006]} />
          </mesh>
        ))}
        {/* Frame */}
        {[doorLeft - 0.04, doorRight + 0.04].map((x) => (
          <mesh key={x} material={trim} position={[x, (DOOR.height + 0.06) / 2, -0.03]}>
            <boxGeometry args={[0.08, DOOR.height + 0.06, 0.05]} />
          </mesh>
        ))}
        <mesh material={trim} position={[DOOR.centreX, DOOR.height + 0.04, -0.03]}>
          <boxGeometry args={[DOOR.width + 0.16, 0.08, 0.05]} />
        </mesh>
        <mesh position={[doorLeft + 0.08, 1.0, -0.06]}>
          <sphereGeometry args={[0.028, 10, 8]} />
          <meshStandardMaterial color={BRASS} roughness={0.45} metalness={0.5} />
        </mesh>
      </group>

      {/* The worn rug where the sun lands */}
      <mesh name="bedroom-rug" material={rug} position={[RUG.centre[0], 0.005, RUG.centre[2]]} receiveShadow>
        <boxGeometry args={[RUG.size[0], 0.01, RUG.size[1]]} />
      </mesh>
    </group>
  );
}

// ── Window, glass and the world outside ────────────────────────────

const HILLS: readonly [x: number, radius: number][] = [
  [-2.2, 3.4],
  [1.6, 3.0],
  [4.6, 3.6],
];
/** Bare pines on the hill line, dark against the dawn: [x, y of the base, height]. */
const PINES: readonly [number, number, number][] = [
  [-1.4, 0.95, 0.75],
  [-0.9, 1.0, 0.55],
  [0.9, 0.72, 0.65],
  [1.35, 0.7, 0.9],
  [2.2, 0.66, 0.5],
];

function WindowAndOutside({ anim }: { anim: RefObject<Anim> }) {
  const trim = usePbrMaterial("dark_wooden_planks", [0.25, 1.2], { color: TINT.trim, roughness: 0.8 });

  const outsideRef = useRef<MeshBasicMaterial>(null);
  const horizonRef = useRef<MeshBasicMaterial>(null);
  const hillMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const sunDiscRef = useRef<Group>(null);
  const sunDiscMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);

  useFrame(() => {
    const level = anim.current.level;
    outsideRef.current?.color.lerpColors(OUTSIDE_DIM, OUTSIDE_LIT, level);
    horizonRef.current?.color.lerpColors(HORIZON_DIM, HORIZON_LIT, level);
    for (const m of hillMatRefs.current) m?.color.lerpColors(HILLS_DIM, HILLS_LIT, level);
    if (sunDiscRef.current) {
      sunDiscRef.current.visible = level > 0.001;
      sunDiscRef.current.position.y = lerp(SUN_DISC_Y.dim, SUN_DISC_Y.lit, level);
    }
    sunDiscMatRefs.current.forEach((m, i) => {
      if (m) m.opacity = level * (i === 0 ? 1 : 0.3);
    });
  });

  const frameZ = ROOM.backZ + 0.01;
  const glassZ = ROOM.backZ - REVEAL_DEPTH * 0.55;
  const winW = WIN.maxX - WIN.minX;
  const hillRef = (i: number) => (m: MeshBasicMaterial | null) => {
    hillMatRefs.current[i] = m;
  };

  return (
    <group name="window">
      {/* Frame: jambs, head, sill, and the cross bars in the glass plane */}
      {[WIN.minX - 0.03, WIN.maxX + 0.03].map((x) => (
        <mesh key={x} material={trim} position={[x, WINDOW.centre[1], frameZ]}>
          <boxGeometry args={[0.07, WINDOW.height + 0.14, 0.06]} />
        </mesh>
      ))}
      <mesh material={trim} position={[WINDOW.centre[0], WIN.maxY + 0.035, frameZ]}>
        <boxGeometry args={[winW + 0.14, 0.07, 0.06]} />
      </mesh>
      <mesh
        material={trim}
        position={[WINDOW.centre[0], WIN.minY - 0.02, (SILL_FRONT_Z + ROOM.backZ - REVEAL_DEPTH) / 2]}
      >
        <boxGeometry args={[winW + SILL_OVERHANG * 2, 0.04, SILL_FRONT_Z - (ROOM.backZ - REVEAL_DEPTH)]} />
      </mesh>
      <mesh material={trim} position={[WINDOW.centre[0], WINDOW.centre[1], glassZ]}>
        <boxGeometry args={[0.04, WINDOW.height, 0.04]} />
      </mesh>
      <mesh material={trim} position={[WINDOW.centre[0], WINDOW_TRANSOM_Y, glassZ]}>
        <boxGeometry args={[winW, 0.04, 0.04]} />
      </mesh>
      {/* Old glass: barely there, a little grimy */}
      <mesh position={[WINDOW.centre[0], WINDOW.centre[1], glassZ - 0.005]} raycast={() => undefined}>
        <planeGeometry args={[winW, WINDOW.height]} />
        <meshBasicMaterial color="#9aa4ad" transparent opacity={0.07} depthWrite={false} />
      </mesh>

      {/* Outside: sky, horizon, hills, pines and the rising sun (seen only through the window) */}
      <group name="outside">
        <mesh position={[0, 2.6, -7.5]} raycast={() => undefined}>
          <planeGeometry args={[16, 7]} />
          <meshBasicMaterial ref={outsideRef} color={OUTSIDE_DIM} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.6, -7.4]} raycast={() => undefined}>
          <planeGeometry args={[16, 1.6]} />
          <meshBasicMaterial ref={horizonRef} color={HORIZON_DIM} toneMapped={false} />
        </mesh>
        <group ref={sunDiscRef} position={[-0.4, SUN_DISC_Y.dim, -7.2]} visible={false}>
          <mesh raycast={() => undefined}>
            <circleGeometry args={[0.62, 28]} />
            <meshBasicMaterial
              ref={(m) => {
                sunDiscMatRefs.current[0] = m;
              }}
              color={SUN_DISC_HDR}
              transparent
              opacity={0}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0, -0.05]} raycast={() => undefined}>
            <circleGeometry args={[1.5, 28]} />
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
        {HILLS.map(([x, r], i) => (
          <mesh key={x} position={[x, -2.2, -6.8]} scale={[1.6, 1, 1]} raycast={() => undefined}>
            <circleGeometry args={[r, 24]} />
            <meshBasicMaterial ref={hillRef(i)} color={HILLS_DIM} toneMapped={false} />
          </mesh>
        ))}
        {PINES.map(([x, y, height], i) => (
          <mesh key={x} position={[x, y + height / 2, -6.7]} raycast={() => undefined}>
            <coneGeometry args={[height * 0.22, height, 5]} />
            <meshBasicMaterial ref={hillRef(HILLS.length + i)} color={HILLS_DIM} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** A plain iron rod with two ball finials, above the window. */
function CurtainRod() {
  const length = WINDOW.width + 1.0;
  const z = CURTAINS.z + RIGHT_CURTAIN_DZ / 2;
  const y = CURTAINS.top + 0.035;
  return (
    <group name="curtain-rod">
      <mesh position={[WINDOW.centre[0], y, z]} rotation={[0, 0, HALF_PI]} raycast={() => undefined}>
        <cylinderGeometry args={[0.013, 0.013, length, 8]} />
        <meshStandardMaterial color={IRON} roughness={0.55} metalness={0.5} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[WINDOW.centre[0] + (side * length) / 2, y, z]} raycast={() => undefined}>
          <sphereGeometry args={[0.03, 10, 8]} />
          <meshStandardMaterial color={IRON} roughness={0.55} metalness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/** A curtain: a plane with 36 × 6 segments, pushed into soft vertical folds and a wavy hem. */
function makeCurtainGeometry(width: number, height: number): PlaneGeometry {
  const g = new PlaneGeometry(width, height, 36, 6);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / width + 0.5;
    const v = pos.getY(i) / height + 0.5;
    pos.setZ(i, curtainFoldZ(u, v));
    if (v < 1e-3) pos.setY(i, pos.getY(i) + 0.015 * Math.sin(u * 6 * TWO_PI + 0.8));
  }
  g.computeVertexNormals();
  return g;
}

// ── Sunlight: the floor patch, the beams and the dust in them ──────

function SunPatch({ anim }: { anim: RefObject<Anim> }) {
  const geometry = useMemo(() => {
    const quads = sunPatchQuads();
    const positions = new Float32Array(quads.length * 4 * 3);
    const uvs = new Float32Array(quads.length * 4 * 2);
    const index: number[] = [];
    const corners: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    quads.forEach((quad, q) => {
      quad.forEach((p, c) => {
        positions.set(p, (q * 4 + c) * 3);
        uvs.set(corners[c], (q * 4 + c) * 2);
      });
      const b = q * 4;
      index.push(b, b + 2, b + 1, b, b + 3, b + 2);
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("uv", new BufferAttribute(uvs, 2));
    g.setIndex(index);
    return g;
  }, []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: PATCH_VERTEX,
        fragmentShader: PATCH_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: { uColour: { value: PATCH_COLOUR }, uOpacity: { value: 0 } },
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const meshRef = useRef<Mesh>(null);
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh || !(mesh.material instanceof ShaderMaterial)) return;
    const level = anim.current.level;
    mesh.visible = level > 0.001;
    mesh.material.uniforms.uOpacity.value = FLOOR_PATCH_OPACITY * level;
  });

  return (
    <mesh
      ref={meshRef}
      name="sun-patch"
      geometry={geometry}
      material={material}
      position={[0, 0.016, 0]}
      visible={false}
      raycast={() => undefined}
    />
  );
}

const BEAM_CARDS = sunbeamCards();
const BEAM_DUST_COUNT = 140;

function Sunbeams({ anim, high }: { anim: RefObject<Anim>; high: boolean }) {
  const materials = useMemo(
    () =>
      BEAM_CARDS.map(
        (_, i) =>
          new ShaderMaterial({
            vertexShader: BEAM_VERTEX,
            fragmentShader: BEAM_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            side: DoubleSide,
            uniforms: {
              uColour: { value: BEAM_COLOUR },
              uStrength: { value: 0 },
              uTime: { value: 0 },
              uSeed: { value: i * 2.37 },
            },
          }),
      ),
    [],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  const groupRef = useRef<Group>(null);
  const cardRefs = useRef<(Mesh | null)[]>([]);
  useFrame(() => {
    const { level, idleSec } = anim.current;
    if (groupRef.current) groupRef.current.visible = level > 0.001;
    const strength = sunbeamStrength(level);
    for (const card of cardRefs.current) {
      if (!card || !(card.material instanceof ShaderMaterial)) continue;
      card.material.uniforms.uStrength.value = strength;
      card.material.uniforms.uTime.value = idleSec;
    }
  });

  return (
    <group ref={groupRef} name="sunbeams" visible={false}>
      {BEAM_CARDS.map((card, i) => (
        <mesh
          key={i}
          ref={(m) => {
            cardRefs.current[i] = m;
          }}
          position={card.position}
          quaternion={card.quaternion}
          material={materials[i]}
          renderOrder={2}
          raycast={() => undefined}
        >
          <planeGeometry args={[card.width, card.length]} />
        </mesh>
      ))}
      {high && <BeamDust anim={anim} />}
    </group>
  );
}

/** Dust glinting in the beams (High only): frozen under reduced motion (idleSec stops). */
function BeamDust({ anim }: { anim: RefObject<Anim> }) {
  const geometry = useMemo(() => {
    const rand = seeded(0xd0d0);
    const phases = new Float32Array(BEAM_DUST_COUNT);
    for (let i = 0; i < BEAM_DUST_COUNT; i++) phases[i] = rand() * TWO_PI;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(beamDustPositions(BEAM_DUST_COUNT), 3));
    g.setAttribute("aPhase", new BufferAttribute(phases, 1));
    return g;
  }, []);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: DUST_VERTEX,
        fragmentShader: DUST_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uColour: { value: DUST_COLOUR },
          uStrength: { value: 0 },
          uTime: { value: 0 },
          uPixelRatio: { value: 1 },
        },
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const pointsRef = useRef<Points>(null);
  useFrame((s) => {
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    mat.uniforms.uStrength.value = sunbeamStrength(anim.current.level);
    mat.uniforms.uTime.value = anim.current.idleSec;
    mat.uniforms.uPixelRatio.value = s.gl.getPixelRatio();
  });

  return (
    <points
      ref={pointsRef}
      name="sunbeam-dust"
      geometry={geometry}
      material={material}
      frustumCulled={false}
      renderOrder={3}
      raycast={() => undefined}
    />
  );
}

// ── Furniture (CC0 models) ─────────────────────────────────────────

const DIAL_AXIS = new Vector3(0, 0, 1);
/** Scratch quaternion for the second hand's tick (module level: never held across frames). */
const TICK = new Quaternion();

/** Turns one of the clock's hand nodes about the dial axis, in the model's frame. */
function turnHand(hand: Object3D | undefined, baseDeg: number, wantDeg: number): void {
  if (!hand) return;
  hand.quaternion.premultiply(new Quaternion().setFromAxisAngle(DIAL_AXIS, clockHandTurnRad(baseDeg, wantDeg)));
}

/** This clock's copy: ignores raycasts and shows CLOCK_TIME (the second hand is ticked every frame). */
function prepareAlarmClock(root: Object3D): void {
  ignoreRaycasts(root);
  // The model's glass takes its colour from an opaque JPEG, so with alpha
  // blending it still hid the dial: this copy's glass is nearly clear.
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    if (!o.material.name.endsWith("_Glass")) return;
    const glass = o.material.clone();
    glass.map = null;
    glass.color.set("#dfe6ea");
    glass.transparent = true;
    glass.opacity = 0.12;
    glass.roughness = 0.05;
    glass.metalness = 0;
    glass.depthWrite = false;
    o.material = glass;
  });
  const want = clockHandDeg(CLOCK_TIME.hours, CLOCK_TIME.minutes, CLOCK_TIME.seconds);
  turnHand(root.getObjectByName("houd_hand"), CLOCK_HAND_BASE_DEG.hour, want.hour);
  turnHand(root.getObjectByName("minute_hand"), CLOCK_HAND_BASE_DEG.minute, want.minute);
}

function Furniture({ anim }: { anim: RefObject<Anim> }) {
  const bed = useManorModel("GothicBed_01", { prepare: ignoreRaycasts });
  const nightstand = useManorModel("ClassicNightstand_01", { prepare: ignoreRaycasts });
  const armchair = useManorModel("ArmChair_01", { prepare: ignoreRaycasts });
  const picture = useManorModel("fancy_picture_frame_01", { prepare: ignoreRaycasts });
  return (
    <group name="bedroom-furniture">
      <primitive object={bed} name="bed" position={BED_PLACEMENT.position} rotation={[0, BED_PLACEMENT.yaw, 0]} />
      <primitive
        object={nightstand}
        name="nightstand"
        position={NIGHTSTAND_PLACEMENT.position}
        rotation={[0, NIGHTSTAND_PLACEMENT.yaw, 0]}
      />
      <AlarmClock anim={anim} />
      <primitive
        object={armchair}
        name="armchair"
        position={ARMCHAIR_PLACEMENT.position}
        rotation={[0, ARMCHAIR_PLACEMENT.yaw, 0]}
      />
      <primitive object={picture} name="picture" position={PICTURE} />
      <Plant />
    </group>
  );
}

function AlarmClock({ anim }: { anim: RefObject<Anim> }) {
  const clock = useManorModel("alarm_clock_01", { prepare: prepareAlarmClock });
  const secondHand = useRef<Object3D | null>(null);
  const secondBase = useRef<Quaternion | null>(null);
  useEffect(() => {
    const hand = clock.getObjectByName("second_hand") ?? null;
    secondHand.current = hand;
    secondBase.current = hand ? hand.quaternion.clone() : null;
  }, [clock]);

  // The second hand ticks once a second (anim.clockSec stops under reduced motion).
  useFrame(() => {
    const hand = secondHand.current;
    const base = secondBase.current;
    if (!hand || !base) return;
    const turn = clockHandTurnRad(CLOCK_HAND_BASE_DEG.second, secondHandDeg(anim.current.clockSec));
    hand.quaternion.copy(base).premultiply(TICK.setFromAxisAngle(DIAL_AXIS, turn));
  });

  return (
    <primitive object={clock} name="alarm-clock" position={CLOCK_PLACEMENT.position} rotation={[0, CLOCK_PLACEMENT.yaw, 0]} />
  );
}

const POT_PROFILE = [
  [0, 0],
  [0.11, 0],
  [0.115, 0.02],
  [PLANT_POT_RADIUS - 0.01, 0.27],
  [PLANT_POT_RADIUS, 0.29],
  [PLANT_POT_RADIUS - 0.015, 0.3],
].map(([x, y]) => new Vector2(x, y));
/** Leaves: [x, y, z, tilt about z, tilt about x, length]. */
const LEAVES: readonly [number, number, number, number, number, number][] = [
  [0, 0.52, 0, 0, 0, 0.46],
  [0.08, 0.47, 0.02, -0.5, 0.2, 0.42],
  [-0.08, 0.46, 0.03, 0.5, -0.1, 0.4],
  [0.02, 0.44, -0.08, 0.1, 0.5, 0.38],
  [-0.03, 0.42, 0.09, -0.2, -0.5, 0.36],
  [0.06, 0.4, -0.06, -0.6, 0.45, 0.32],
];

/** A potted plant in the front-right corner. */
function Plant() {
  return (
    <group name="plant" position={PLANT}>
      <mesh raycast={() => undefined}>
        <latheGeometry args={[POT_PROFILE, 16]} />
        <meshStandardMaterial color={POT} roughness={0.95} metalness={0} />
      </mesh>
      <mesh position={[0, 0.275, 0]} rotation={[-HALF_PI, 0, 0]} raycast={() => undefined}>
        <circleGeometry args={[PLANT_POT_RADIUS - 0.02, 16]} />
        <meshStandardMaterial color={SOIL} roughness={1} metalness={0} />
      </mesh>
      {LEAVES.map(([x, y, z, rz, rx, length], i) => (
        <mesh key={i} position={[x, y, z]} rotation={[rx, 0, rz]} raycast={() => undefined}>
          <coneGeometry args={[0.05, length, 6]} />
          <meshStandardMaterial color={LEAF} roughness={0.9} metalness={0} />
        </mesh>
      ))}
    </group>
  );
}

// ── Desk ───────────────────────────────────────────────────────────

const DESK_TOP_T = 0.04;
const DESK_LEG = 0.05;

/** A plain dark plank desk with an apron, a drawer and a few papers on it. */
function Desk() {
  const wood = usePbrMaterial("dark_wooden_planks", [0.55, 0.35], { color: TINT.desk, roughness: 0.75 });
  const [w, h, d] = DESK.size;
  const legH = h - DESK_TOP_T;
  return (
    <group name="desk" position={DESK.centre}>
      <mesh material={wood} position={[0, h - DESK_TOP_T / 2, 0]} raycast={() => undefined}>
        <boxGeometry args={[w, DESK_TOP_T, d]} />
      </mesh>
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([sx, sz]) => (
        <mesh
          key={`${sx}${sz}`}
          material={wood}
          position={[sx * (w / 2 - 0.04), legH / 2, sz * (d / 2 - 0.04)]}
          raycast={() => undefined}
        >
          <boxGeometry args={[DESK_LEG, legH, DESK_LEG]} />
        </mesh>
      ))}
      {/* Apron under the top, and a drawer on the right with a brass pull */}
      <mesh material={wood} position={[0, h - DESK_TOP_T - 0.05, d / 2 - 0.045]} raycast={() => undefined}>
        <boxGeometry args={[w - 0.1, 0.1, 0.02]} />
      </mesh>
      <mesh material={wood} position={[w / 2 - 0.3, h - DESK_TOP_T - 0.05, d / 2 - 0.03]} raycast={() => undefined}>
        <boxGeometry args={[0.38, 0.085, 0.015]} />
      </mesh>
      <mesh position={[w / 2 - 0.3, h - DESK_TOP_T - 0.05, d / 2 - 0.018]} raycast={() => undefined}>
        <boxGeometry args={[0.09, 0.012, 0.012]} />
        <meshStandardMaterial color={BRASS} roughness={0.45} metalness={0.5} />
      </mesh>
      {/* A few loose papers, back right */}
      {[0, 1, 2].map((k) => (
        <mesh
          key={k}
          position={[2.31 - DESK.centre[0], h + 0.002 + k * 0.002, -2.1 - DESK.centre[2]]}
          rotation={[0, 0.12 - k * 0.09, 0]}
          raycast={() => undefined}
        >
          <boxGeometry args={[0.21, 0.0015, 0.297]} />
          <meshStandardMaterial color={PAPER} roughness={0.95} metalness={0} />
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
  const bodyZ = sz - 0.017;
  const deskTop = DESK.size[1];
  const glow = hovered ? 0.35 : 0;
  const neckH = sy - SCREEN.height / 2 - deskTop;

  const screen = useMemo(() => createPaintedTexture(SCREEN_PX.w, SCREEN_PX.h), []);
  useEffect(() => () => screen.texture.dispose(), [screen]);
  usePaint(screen, approve ? paintApprove : paintStandby);

  return (
    <>
      {/* Base, neck, body and the bulge at the back */}
      <mesh position={[sx, deskTop + 0.008, sz - 0.06]}>
        <boxGeometry args={[0.22, 0.016, 0.16]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh position={[sx, deskTop + neckH / 2 + 0.01, sz - 0.065]}>
        <boxGeometry args={[0.045, neckH, 0.03]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh position={[sx, sy, bodyZ]}>
        <boxGeometry args={[SCREEN.width + 0.045, SCREEN.height + 0.045, 0.03]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[sx, sy, bodyZ - 0.035]}>
        <boxGeometry args={[SCREEN.width * 0.55, SCREEN.height * 0.6, 0.045]} />
        <meshStandardMaterial color={MONITOR} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.55} metalness={0.2} />
      </mesh>
      {/* Screen: unlit, kept out of the bloom so its text stays crisp */}
      <NoBloom>
        <mesh name="computer-screen" position={[sx, sy, sz + 0.002]}>
          <planeGeometry args={[SCREEN.width, SCREEN.height]} />
          <meshBasicMaterial map={screen.texture} toneMapped={false} />
        </mesh>
      </NoBloom>
      {/* Keyboard (with key rows) and mouse */}
      <mesh position={[KEYBOARD[0], deskTop + 0.011, KEYBOARD[2]]}>
        <boxGeometry args={[0.42, 0.02, 0.14]} />
        <meshStandardMaterial color={KEYBOARD_GREY} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.7} metalness={0} />
      </mesh>
      {[-0.042, -0.014, 0.014, 0.042].map((dz) => (
        <mesh key={dz} position={[KEYBOARD[0], deskTop + 0.023, KEYBOARD[2] + dz]}>
          <boxGeometry args={[0.38, 0.006, 0.022]} />
          <meshStandardMaterial color={KEYCAP} roughness={0.75} metalness={0} />
        </mesh>
      ))}
      <mesh position={[KEYBOARD[0] + 0.3, deskTop + 0.012, KEYBOARD[2] + 0.02]}>
        <boxGeometry args={[0.06, 0.022, 0.1]} />
        <meshStandardMaterial color={KEYBOARD_GREY} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.6} metalness={0} />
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
  position: Vec3;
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

// ── Coffee mug and steam ───────────────────────────────────────────

const MUG_PROFILE = [
  [0, 0],
  [0.04, 0],
  [0.045, 0.006],
  [0.047, 0.02],
  [0.049, 0.1],
  [0.051, 0.106],
  [0.046, 0.106],
  [0.044, 0.096],
  [0.042, 0.014],
  [0, 0.014],
].map(([x, y]) => new Vector2(x, y));
const STEAM_COUNT = 8;

function Mug({ hovered, coffeeDrunk, anim }: { hovered: boolean; coffeeDrunk: boolean; anim: RefObject<Anim> }) {
  const glow = hovered ? 0.45 : 0;
  return (
    <>
      <mesh>
        <latheGeometry args={[MUG_PROFILE, 24]} />
        <meshStandardMaterial color={MUG_GLAZE} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.35} metalness={0} />
      </mesh>
      <mesh position={[0.05, 0.056, 0]} rotation={[0, 0, -HALF_PI]}>
        <torusGeometry args={[0.027, 0.007, 8, 16, Math.PI]} />
        <meshStandardMaterial color={MUG_GLAZE} emissive={HOVER_WARM} emissiveIntensity={glow} roughness={0.35} metalness={0} />
      </mesh>
      <mesh rotation={[-HALF_PI, 0, 0]} position={[0, coffeeDrunk ? 0.02 : 0.088, 0]}>
        <circleGeometry args={[coffeeDrunk ? 0.042 : 0.045, 20]} />
        <meshStandardMaterial color={coffeeDrunk ? COFFEE_DREGS : COFFEE} roughness={0.25} metalness={0} />
      </mesh>
      {!coffeeDrunk && <Steam anim={anim} />}
      {/* A larger invisible hit box, so the small mug is easy to click. */}
      <mesh position={[0, 0.08, 0]}>
        <boxGeometry args={[0.26, 0.24, 0.26]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>
    </>
  );
}

/** Soft puffs rising from the coffee; static under reduced motion (idleSec stops). */
function Steam({ anim }: { anim: RefObject<Anim> }) {
  const geometry = useMemo(() => {
    const positions = new Float32Array(STEAM_COUNT * 3);
    const phases = new Float32Array(STEAM_COUNT);
    const sizes = new Float32Array(STEAM_COUNT);
    for (let i = 0; i < STEAM_COUNT; i++) {
      positions[i * 3] = Math.sin(i * 2.4) * 0.012;
      positions[i * 3 + 1] = 0.11;
      positions[i * 3 + 2] = Math.cos(i * 2.4) * 0.012;
      phases[i] = (i / STEAM_COUNT) * TWO_PI;
      sizes[i] = 0.05;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("aPhase", new BufferAttribute(phases, 1));
    g.setAttribute("aSize", new BufferAttribute(sizes, 1));
    return g;
  }, []);
  const material = useMemo(() => makeSmokeMaterial(STEAM_COLOUR, 0.22, 0, 0.16), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const pointsRef = useRef<Points>(null);
  useFrame((s) => {
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    mat.uniforms.uTime.value = anim.current.idleSec;
    mat.uniforms.uScale.value = pixelsPerMetre(s.size.height, s.gl.getPixelRatio(), fovOf(s.camera));
  });

  return (
    <points
      ref={pointsRef}
      name="coffee-steam"
      geometry={geometry}
      material={material}
      frustumCulled={false}
      raycast={() => undefined}
    />
  );
}

/** A points object as R3F's <points> ref hands it over. */
type SmokePoints = Points<BufferGeometry<NormalOrGLBufferAttributes>>;

function makeSmokeMaterial(colour: Color, opacity: number, drift: number, rise: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: SMOKE_VERTEX,
    fragmentShader: SMOKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColour: { value: colour },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uScale: { value: 600 },
      uDrift: { value: drift },
      uRise: { value: rise },
    },
  });
}

// ── The presences: faint smoke that dissolves in the light ─────────

/** Smoke points per wisp. */
const WISP_POINTS = { High: 30, Low: 16 } as const;
/** Per-puff opacity relative to silhouetteOpacity (many soft puffs overlap). */
const WISP_PUFF_OPACITY = 0.22;
/** How far (metres, per metre of wisp height) the smoke swirls. */
const WISP_DRIFT = 0.05;

/**
 * Faint presences (decoration only, no Finding data): soft blue-grey smoke at
 * SILHOUETTE_SPOTS. They fade with silhouetteOpacity and drift up with
 * silhouetteRise as the light comes in; they swirl slowly unless
 * presencesStill (reduced motion or reduced scares).
 */
function Presences({
  anim,
  reducedMotion,
  reducedScares,
  high,
}: {
  anim: RefObject<Anim>;
  reducedMotion: boolean;
  reducedScares: boolean;
  high: boolean;
}) {
  const count = high ? WISP_POINTS.High : WISP_POINTS.Low;
  const geometries = useMemo(
    () =>
      SILHOUETTE_SPOTS.map((_, i) => {
        const cloud = wispCloud(SILHOUETTE_HEIGHTS[i] ?? 0.7, count, 0x3157 + i * 977);
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(cloud.positions, 3));
        g.setAttribute("aPhase", new BufferAttribute(cloud.phases, 1));
        g.setAttribute("aSize", new BufferAttribute(cloud.sizes, 1));
        return g;
      }),
    [count],
  );
  const materials = useMemo(
    () => SILHOUETTE_SPOTS.map((_, i) => makeSmokeMaterial(WISP_COLOUR, 0, WISP_DRIFT * (SILHOUETTE_HEIGHTS[i] ?? 0.7), 0)),
    [],
  );
  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  const wispRefs = useRef<(SmokePoints | null)[]>([]);
  /** The smoke's own clock: it stops while the presences hold still. */
  const swirlSec = useRef(0);

  useFrame((s, delta) => {
    const still = presencesStill(reducedMotion, reducedScares);
    if (!still) swirlSec.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const level = anim.current.level;
    const opacity = silhouetteOpacity(level, reducedScares);
    const rise = silhouetteRise(level, reducedMotion);
    const scale = pixelsPerMetre(s.size.height, s.gl.getPixelRatio(), fovOf(s.camera));
    SILHOUETTE_SPOTS.forEach((spot, i) => {
      const wisp = wispRefs.current[i];
      if (!wisp) return;
      wisp.visible = opacity > 0.001;
      wisp.position.y = spot[1] + rise;
      if (!(wisp.material instanceof ShaderMaterial)) return;
      const u = wisp.material.uniforms;
      u.uOpacity.value = opacity * WISP_PUFF_OPACITY;
      u.uTime.value = swirlSec.current;
      u.uScale.value = scale;
    });
  });

  return (
    <group name="sunrise-presences">
      {SILHOUETTE_SPOTS.map((spot, i) => (
        <points
          key={i}
          ref={(p) => {
            wispRefs.current[i] = p;
          }}
          name={`sunrise-silhouette-${i}`}
          position={spot}
          geometry={geometries[i]}
          material={materials[i]}
          frustumCulled={false}
          renderOrder={1}
          raycast={() => undefined}
        />
      ))}
    </group>
  );
}
