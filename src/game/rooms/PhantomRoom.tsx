// Phantom costume: a portrait gallery lit in the cold blue Phantom
// Monster_Colour, where the painted eyes of every portrait turn to follow the
// camera; the ghost's feature is a scatter of extra watching eyes over its
// body (Requirements 12.3, 12.6, 13.2, 13.6).
//
// Room frame (see RoomLayout): origin at the floor centre, +y up, entrance at
// z = +depth/2, the player looks towards -z. The shell owns the ghost spot
// (0, 0, -3), the parchment (1.6, 1.5, -2.0), the encounter's choice plaques
// (about x ±0.5…±1.75, y 0.6–1.0, z -1.7) and the wall-clause planes on both
// side walls (z 3.2 … -4.2, y 1.05–2.55). Props here keep clear of all of them:
//
// - The back wall (z -5) carries a "salon hang" of five portraits. From the
//   encounter viewpoint the ghost hides the back wall at about x -1.1…0.7
//   and the parchment hides x 1.5…4, y 0.1…2.3, so the big portrait sits on
//   the left (x -2.5) and the others hang above the ghost and the parchment.
// - The side walls carry six small portraits above the wall-text band
//   (frame bottom ≥ y 2.9), one over each clause plane.
// - Two rope barriers stand in front of the back-wall portraits (z -4.25,
//   rope at y 0.85) and a low gallery bench (top y 0.45) sits at z 1.6. The
//   camera's glide corridor (|x| ≤ 0.6, y 1.5–2.0) stays empty.
//
// Eyes: each portrait's eyes are a pale sphere (the white) with a dark pupil
// sphere poking out of it. Every frame the pupil moves to the side of the
// white that faces the camera, turned at most PORTRAIT_EYE_MAX_ANGLE from
// straight ahead, so it always stays inside the white. Under reduced motion
// the pupils look straight ahead and never move.
//
// Performance: every repeated part is one InstancedMesh (about 16 draw calls,
// about 7.5k triangles with the ghost's eyes). No shadows.
//
// Disposal: geometry and materials are declared in JSX, so React Three Fiber
// disposes them when the room unmounts. Nothing is created by hand.

import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Euler, Matrix4, Quaternion, Vector3, type InstancedMesh, type MeshStandardMaterial } from "three";
import { blend, type HexColour } from "@/lib/theme";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import type { Quality, RoomCostume, RoomCostumeContext, RoomLayout, Vec3 } from "@/game/rooms/costume";

// ── Pure placement data (unit tested) ────────────────────────────────

/** Where one instance of a repeated part goes, in the room frame (or the ghost frame). */
export interface Placement {
  readonly position: Vec3;
  /** Euler rotation in radians (XYZ). Default: none. */
  readonly rotation?: Vec3;
  /** Per-axis scale. Default: 1. */
  readonly scale?: Vec3;
}

export type PortraitWall = "back" | "left" | "right";
/** What the painted sitter wears on their head. */
export type Sitter = "hat" | "bun" | "plain";

export interface PhantomPortrait {
  wall: PortraitWall;
  /** Centre of the frame box, in the room frame. */
  position: Vec3;
  /** Painted canvas size (the frame adds PORTRAIT_FRAME_BORDER on every side). */
  width: number;
  height: number;
  sitter: Sitter;
  /** True when a picture light hangs over it (on "High" quality). */
  lit: boolean;
}

export const PORTRAIT_FRAME_BORDER = 0.09;
export const PORTRAIT_FRAME_DEPTH = 0.06;

/** Yaw that turns a part's +z (its front) into the room from the given wall. */
export function portraitYaw(wall: PortraitWall): number {
  if (wall === "left") return Math.PI / 2;
  if (wall === "right") return -Math.PI / 2;
  return 0;
}

/** Side-wall portrait z positions: one over each wall-clause plane. */
const SIDE_PORTRAIT_ZS = [2.1, -0.5, -3.1] as const;
const SIDE_PORTRAIT_SIZE = { width: 0.9, height: 0.6 } as const;

/** Every portrait in the gallery. Pure; depends only on the layout. */
export function phantomPortraits(layout: RoomLayout): PhantomPortrait[] {
  const backZ = -layout.depth / 2 + PORTRAIT_FRAME_DEPTH / 2;
  const sideX = layout.width / 2 - PORTRAIT_FRAME_DEPTH / 2;
  // Centred between the top of the wall-text band and the ceiling.
  const sideY = (layout.wallTextMaxY + layout.height) / 2;
  const back = (x: number, y: number, width: number, height: number, sitter: Sitter, lit: boolean): PhantomPortrait => ({
    wall: "back",
    position: [x, y, backZ],
    width,
    height,
    sitter,
    lit,
  });
  const sitters: readonly Sitter[] = ["bun", "plain", "hat"];
  const side = (["left", "right"] as const).flatMap((wall) =>
    SIDE_PORTRAIT_ZS.map(
      (z, i): PhantomPortrait => ({
        wall,
        position: [wall === "left" ? -sideX : sideX, sideY, z],
        ...SIDE_PORTRAIT_SIZE,
        sitter: sitters[(i + (wall === "left" ? 0 : 1)) % sitters.length],
        lit: false,
      }),
    ),
  );
  return [
    back(-2.5, 1.85, 1.2, 1.5, "hat", true),
    back(-2.5, 3.15, 0.7, 0.5, "bun", false),
    back(-0.15, 3.35, 0.9, 0.7, "plain", true),
    back(2.55, 3.3, 0.9, 0.7, "bun", false),
    back(2.55, 1.6, 1.0, 1.3, "hat", true),
    ...side,
  ];
}

/** Rotates a vector about +y by `a` radians (Three.js convention). */
function rotY(v: Vec3, a: number): Vec3 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

/** The painted bust on a canvas, in the canvas's local frame (centre of the canvas, +z out). */
interface Bust {
  headRadius: number;
  headY: number;
  shouldersRadius: number;
}

function bustOf(p: PhantomPortrait): Bust {
  const headRadius = 0.22 * Math.min(p.width, p.height);
  const shouldersRadius = 1.9 * headRadius;
  const headY = -p.height / 2 + shouldersRadius + 0.75 * headRadius;
  return { headRadius, headY, shouldersRadius };
}

/** Eye white radius, as a fraction of the head radius (big, cartoonish eyes). */
const EYE_RADIUS_PER_HEAD = 0.24;
const EYE_SPACING_PER_HEAD = 0.45;
const EYE_HEIGHT_PER_HEAD = 0.12;

/** One painted eye: its centre, the yaw of the wall it is on, and its radius. */
export interface EyeSpot {
  readonly centre: Vec3;
  readonly yaw: number;
  readonly radius: number;
}

/** Distance of the pupil's centre from the eye's centre, in eye radii. */
export const PUPIL_DISTANCE = 0.62;
/** Pupil radius, in eye radii. PUPIL_DISTANCE + PUPIL_RADIUS > 1, so the pupil pokes out of the white. */
export const PUPIL_RADIUS = 0.45;
/** Furthest a portrait's eyes turn from straight ahead, in each of yaw and pitch. */
export const PORTRAIT_EYE_MAX_ANGLE = (30 * Math.PI) / 180;

/** Canvas depth offsets in front of the frame centre (canvas, paint, eyes). */
const CANVAS_Z = PORTRAIT_FRAME_DEPTH / 2 + 0.003;
const PAINT_Z = CANVAS_Z + 0.003;
const ACCESSORY_Z = PAINT_Z + 0.002;

/** Every painted eye in the gallery, two per portrait. Pure. */
export function portraitEyes(layout: RoomLayout): EyeSpot[] {
  return phantomPortraits(layout).flatMap((p) => {
    const yaw = portraitYaw(p.wall);
    const b = bustOf(p);
    const radius = EYE_RADIUS_PER_HEAD * b.headRadius;
    // The white bulges a little out of the paint.
    const z = PAINT_Z + 0.35 * radius;
    return [-1, 1].map(
      (side): EyeSpot => ({
        centre: add(p.position, rotY([side * EYE_SPACING_PER_HEAD * b.headRadius, b.headY + EYE_HEIGHT_PER_HEAD * b.headRadius, z], yaw)),
        yaw,
        radius,
      }),
    );
  });
}

const clampAngle = (a: number, max: number) => Math.min(max, Math.max(-max, a));

/**
 * The unit direction (in the eye's own frame: +z straight out of the wall)
 * an eye looks in to watch `target`, turned at most `maxAngle` in yaw and in
 * pitch. `glance` (radians) is added to the yaw before clamping. A null
 * target (reduced motion) gives straight ahead, (0, 0, 1). Pure.
 */
export function eyeLookDirection(
  centre: Vec3,
  yaw: number,
  target: Vec3 | null,
  maxAngle: number,
  glance = 0,
): Vec3 {
  if (target === null) return [0, 0, 1];
  const d = rotY([target[0] - centre[0], target[1] - centre[1], target[2] - centre[2]], -yaw);
  const lookYaw = clampAngle(Math.atan2(d[0], d[2]) + glance, maxAngle);
  const pitch = clampAngle(Math.atan2(d[1], Math.hypot(d[0], d[2])), maxAngle);
  return [Math.sin(lookYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(lookYaw) * Math.cos(pitch)];
}

/** Where the pupil's centre goes for an eye looking in `dir` (eye frame), in the eye's parent frame. */
export function pupilCentre(eye: EyeSpot, dir: Vec3, openness = 1): Vec3 {
  const k = PUPIL_DISTANCE * eye.radius;
  return add(eye.centre, rotY([dir[0] * k, dir[1] * k * openness, dir[2] * k], eye.yaw));
}

/** Every static repeated prop part, by name. Each name is drawn as one InstancedMesh. */
export interface PhantomPlacements {
  frames: Placement[];
  canvases: Placement[];
  /** Heads and hair buns (the same flat disc). */
  heads: Placement[];
  shoulders: Placement[];
  /** Top-hat crowns and brims. */
  hats: Placement[];
  eyeWhites: Placement[];
  lightBars: Placement[];
  lightStrips: Placement[];
  postBases: Placement[];
  posts: Placement[];
  ropes: Placement[];
  benchTop: Placement[];
  benchLegs: Placement[];
}

const POST_HEIGHT = 0.9;
const ROPE_Y = 0.85;
const BARRIER_Z = -4.25;
/** Rope barrier post x positions: in front of the big left and lower right portraits. */
const BARRIERS = [
  [-3.2, -2.5, -1.8],
  [1.85, 2.55, 3.25],
] as const;
export const PHANTOM_BENCH = { z: 1.6, length: 1.6, depth: 0.45, topY: 0.45, thickness: 0.06 } as const;

/** All static prop placements for the gallery. Pure; depends only on the layout. */
export function phantomPlacements(layout: RoomLayout): PhantomPlacements {
  const out: PhantomPlacements = {
    frames: [],
    canvases: [],
    heads: [],
    shoulders: [],
    hats: [],
    eyeWhites: [],
    lightBars: [],
    lightStrips: [],
    postBases: [],
    posts: [],
    ropes: [],
    benchTop: [],
    benchLegs: [],
  };
  for (const p of phantomPortraits(layout)) {
    const yaw = portraitYaw(p.wall);
    const rot: Vec3 = [0, yaw, 0];
    const local = (x: number, y: number, z: number) => add(p.position, rotY([x, y, z], yaw));
    const b = bustOf(p);
    const hr = b.headRadius;
    const border = 2 * PORTRAIT_FRAME_BORDER;
    out.frames.push({ position: p.position, rotation: rot, scale: [p.width + border, p.height + border, PORTRAIT_FRAME_DEPTH] });
    out.canvases.push({ position: local(0, 0, CANVAS_Z), rotation: rot, scale: [p.width, p.height, 1] });
    out.shoulders.push({ position: local(0, -p.height / 2, PAINT_Z), rotation: rot, scale: [b.shouldersRadius, b.shouldersRadius, 1] });
    out.heads.push({ position: local(0, b.headY, PAINT_Z), rotation: rot, scale: [hr, hr, 1] });
    const headTop = b.headY + hr;
    if (p.sitter === "bun") {
      out.heads.push({ position: local(0, headTop, ACCESSORY_Z), rotation: rot, scale: [0.45 * hr, 0.45 * hr, 1] });
    } else if (p.sitter === "hat") {
      const brim = 0.14 * hr;
      const crown = 0.85 * hr;
      out.hats.push({ position: local(0, headTop - 0.15 * hr, ACCESSORY_Z), rotation: rot, scale: [2.1 * hr, brim, 0.002] });
      out.hats.push({ position: local(0, headTop - 0.15 * hr + crown / 2, ACCESSORY_Z), rotation: rot, scale: [1.3 * hr, crown, 0.002] });
    }
    if (p.lit) {
      const barY = p.height / 2 + PORTRAIT_FRAME_BORDER + 0.06;
      out.lightBars.push({ position: local(0, barY, PORTRAIT_FRAME_DEPTH / 2 + 0.07), rotation: rot, scale: [0.55 * p.width, 0.035, 0.05] });
      out.lightStrips.push({ position: local(0, barY - 0.02, PORTRAIT_FRAME_DEPTH / 2 + 0.08), rotation: rot, scale: [0.5 * p.width, 0.01, 0.03] });
    }
  }
  for (const eye of portraitEyes(layout)) {
    out.eyeWhites.push({ position: eye.centre, rotation: [0, eye.yaw, 0], scale: [eye.radius, eye.radius, eye.radius] });
  }
  for (const xs of BARRIERS) {
    xs.forEach((x, i) => {
      out.postBases.push({ position: [x, 0.02, BARRIER_Z] });
      out.posts.push({ position: [x, POST_HEIGHT / 2, BARRIER_Z] });
      const next = xs[i + 1];
      if (next !== undefined) {
        // A cylinder runs along y; a quarter turn about z lays it along x.
        out.ropes.push({ position: [(x + next) / 2, ROPE_Y, BARRIER_Z], rotation: [0, 0, Math.PI / 2], scale: [1, next - x, 1] });
      }
    });
  }
  const bench = PHANTOM_BENCH;
  out.benchTop.push({ position: [0, bench.topY - bench.thickness / 2, bench.z], scale: [bench.length, bench.thickness, bench.depth] });
  for (const sx of [-1, 1]) {
    out.benchLegs.push({
      position: [sx * (bench.length / 2 - 0.12), (bench.topY - bench.thickness) / 2, bench.z],
      scale: [0.08, bench.topY - bench.thickness, bench.depth - 0.06],
    });
  }
  return out;
}

/** One room light: where it sits, how bright it is and how far it reaches. */
export interface GalleryLightSpot {
  readonly position: Vec3;
  readonly intensity: number;
  readonly distance: number;
}

/** The ceiling fill light, over the middle of the room. */
const FILL_LIGHT: GalleryLightSpot = { position: [0, 3.5, -1.5], intensity: 9, distance: 12 };

/**
 * The room's point lights. "High": the ceiling fill plus one picture light
 * over each lit portrait (4 lights). "Low": the fill only, a little brighter.
 * Intensities are physical (candela, decay 2); tune here after screenshots.
 * Steady: the gallery never flickers.
 */
export function phantomLightSpots(quality: Quality, layout: RoomLayout): readonly GalleryLightSpot[] {
  if (quality === "Low") return [{ ...FILL_LIGHT, intensity: 13 }];
  const pictureLights = phantomPortraits(layout)
    .filter((p) => p.lit)
    .map((p): GalleryLightSpot => {
      const top = p.height / 2 + PORTRAIT_FRAME_BORDER;
      return {
        position: add(p.position, rotY([0, top + 0.05, 0.45], portraitYaw(p.wall))),
        intensity: 2.6,
        distance: 3.2,
      };
    });
  return [FILL_LIGHT, ...pictureLights];
}

/** Dim blue fill so the gallery reads even outside the lights' reach. */
export const PHANTOM_FILL_INTENSITY = 0.85;

// ── The ghost's watching eyes ────────────────────────────────────────

/** The ghost body's silhouette (radius at height), matching Ghost.tsx's lathe profile. */
const GHOST_PROFILE: readonly (readonly [number, number])[] = [
  [0.55, 0],
  [0.5, 0.35],
  [0.43, 0.8],
  [0.38, 1.2],
  [0.36, 1.38],
  [0.38, 1.66],
  [0.33, 1.88],
  [0.2, 2.03],
  [0, 2.1],
];

/** The ghost body's radius at height `y` (linear between profile points). Pure. */
export function ghostRadiusAt(y: number): number {
  for (let i = 1; i < GHOST_PROFILE.length; i += 1) {
    const [r1, y1] = GHOST_PROFILE[i];
    const [r0, y0] = GHOST_PROFILE[i - 1];
    if (y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0);
  }
  return 0;
}

/**
 * The ghost's extra eyes: [height, angle round the body from the front (+z,
 * radians, +x is positive), radius]. Fixed, no randomness. None sits on the
 * face's own eye holes (y 1.76, x ±0.14) or its mouth (y 1.52, x 0).
 */
const GHOST_EYE_SPECS: readonly (readonly [number, number, number])[] = [
  [1.97, -0.55, 0.036],
  [1.95, 0.62, 0.032],
  [1.5, -0.88, 0.042],
  [1.48, 0.86, 0.04],
  [1.22, -0.72, 0.046],
  [1.18, 0.7, 0.044],
  [0.95, -0.22, 0.052],
  [0.85, 0.45, 0.042],
  [0.6, 0.98, 0.036],
  [0.52, 0.12, 0.048],
  [0.42, -0.72, 0.04],
];

/** The ghost's extra eyes, in the ghost's local frame (see GHOST_SHAPE). Pure. */
export function ghostEyes(): EyeSpot[] {
  return GHOST_EYE_SPECS.map(([y, angle, radius]) => {
    // Set slightly into the body so the white sits on the veil, not floating off it.
    const r = ghostRadiusAt(y) + 0.3 * radius;
    return { centre: [Math.sin(angle) * r, y, Math.cos(angle) * r], yaw: angle, radius };
  });
}

/** Seconds between one eye's blinks, and how long a blink takes. */
export const GHOST_BLINK_PERIOD_SEC = 5.2;
export const GHOST_BLINK_SEC = 0.45;
/** How far the eye closes at the middle of a blink (fraction of its height). */
const BLINK_DEPTH = 0.92;

/**
 * How open one of the ghost's eyes is at `timeSec` (1 = open). A slow blink
 * once every GHOST_BLINK_PERIOD_SEC, offset per eye by `phase` seconds.
 * Always 1 when `still` (reduced motion). Pure.
 */
export function ghostEyeOpenness(timeSec: number, phase: number, still: boolean): number {
  if (still) return 1;
  const u = (((timeSec + phase) % GHOST_BLINK_PERIOD_SEC) + GHOST_BLINK_PERIOD_SEC) % GHOST_BLINK_PERIOD_SEC;
  if (u >= GHOST_BLINK_SEC) return 1;
  return 1 - BLINK_DEPTH * Math.sin((Math.PI * u) / GHOST_BLINK_SEC);
}

/** A slow sideways glance added to an eye's gaze (radians). 0 when still. Pure. */
export function ghostEyeGlance(timeSec: number, phase: number, still: boolean): number {
  return still ? 0 : 0.35 * Math.sin(timeSec * 0.45 + phase * 1.7);
}

/**
 * Emissive intensity of the ghost's eye whites. Steady at `0.25 + 0.35 * glow`;
 * when `pulsing` (a Killer with reduced motion off) it swells at
 * KILLER_PULSE_HZ between 75 % and 100 % of the glow part, with the body.
 */
export function ghostEyeEmissive(glow: number, pulsing: boolean, timeSec: number): number {
  const g = pulsing ? glow * (0.875 + 0.125 * Math.sin(2 * Math.PI * KILLER_PULSE_HZ * timeSec)) : glow;
  return 0.25 + 0.35 * g;
}

// ── Materials (colours only; each mesh declares its own material) ────

const GILT: HexColour = "#6B5A34";
const CANVAS: HexColour = "#3A4256";
const SILHOUETTE: HexColour = "#0E1119";
const EYE_WHITE: HexColour = "#EEF4FF";
const PUPIL: HexColour = "#05070D";
const BRASS: HexColour = "#5C4B2A";
const VELVET: HexColour = "#1B2A5A";
const DARK_WOOD: HexColour = "#1F1A1C";
const WHITE: HexColour = "#FFFFFF";

// ── Components ───────────────────────────────────────────────────────

/** Keeps the latest value in a ref, so useFrame reads live settings every frame. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

const NO_ROTATION: Vec3 = [0, 0, 0];
const UNIT_SCALE: Vec3 = [1, 1, 1];

/** Writes one placement into instance `i` of `mesh`, reusing the scratch objects. */
function writeInstance(mesh: InstancedMesh, i: number, p: Placement, s: Scratch) {
  const [rx, ry, rz] = p.rotation ?? NO_ROTATION;
  const [sx, sy, sz] = p.scale ?? UNIT_SCALE;
  s.position.set(p.position[0], p.position[1], p.position[2]);
  s.rotation.setFromEuler(s.euler.set(rx, ry, rz));
  s.scale.set(sx, sy, sz);
  mesh.setMatrixAt(i, s.matrix.compose(s.position, s.rotation, s.scale));
}

interface Scratch {
  matrix: Matrix4;
  position: Vector3;
  rotation: Quaternion;
  euler: Euler;
  scale: Vector3;
}

function makeScratch(): Scratch {
  return { matrix: new Matrix4(), position: new Vector3(), rotation: new Quaternion(), euler: new Euler(), scale: new Vector3() };
}

/** One InstancedMesh: the child geometry and material, drawn once per placement. */
function Instanced({
  placements,
  children,
  meshRef,
  renderOrder,
}: {
  placements: readonly Placement[];
  children: ReactNode;
  meshRef?: RefObject<InstancedMesh | null>;
  renderOrder?: number;
}) {
  const ownRef = useRef<InstancedMesh>(null);
  const ref = meshRef ?? ownRef;
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const s = makeScratch();
    placements.forEach((p, i) => writeInstance(mesh, i, p, s));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [placements, ref]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, placements.length]} renderOrder={renderOrder}>
      {children}
    </instancedMesh>
  );
}

/** The portraits' pupils: moved every frame to watch the camera (still under reduced motion). */
function PortraitPupils({ layout, reducedMotion }: { layout: RoomLayout; reducedMotion: boolean }) {
  const eyes = useMemo(() => portraitEyes(layout), [layout]);
  const initial = useMemo(
    () => eyes.map((eye): Placement => ({ position: pupilCentre(eye, [0, 0, 1]), scale: [PUPIL_RADIUS * eye.radius, PUPIL_RADIUS * eye.radius, PUPIL_RADIUS * eye.radius] })),
    [eyes],
  );
  const ref = useRef<InstancedMesh>(null);
  const still = useLatest(reducedMotion);
  const scratch = useMemo(() => ({ ...makeScratch(), camera: new Vector3() }), []);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (mesh === null) return;
    // The camera in this mesh's frame, which is the room frame.
    const cam = mesh.worldToLocal(scratch.camera.copy(camera.position));
    const target: Vec3 | null = still.current ? null : [cam.x, cam.y, cam.z];
    eyes.forEach((eye, i) => {
      const dir = eyeLookDirection(eye.centre, eye.yaw, target, PORTRAIT_EYE_MAX_ANGLE);
      writeInstance(mesh, i, { position: pupilCentre(eye, dir), scale: initial[i].scale }, scratch);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <Instanced placements={initial} meshRef={ref}>
      <sphereGeometry args={[1, 8, 6]} />
      <meshStandardMaterial color={PUPIL} roughness={0.3} />
    </Instanced>
  );
}

function PhantomProps({ colour, layout, reducedMotion }: RoomCostumeContext) {
  const p = useMemo(() => phantomPlacements(layout), [layout]);
  const stripColour = blend(colour, WHITE, 0.45);
  return (
    <group name="phantom-props">
      {/* Gilt frames, dark canvases and the painted busts (flat discs and boxes). */}
      <Instanced placements={p.frames}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={GILT} metalness={0.55} roughness={0.5} />
      </Instanced>
      <Instanced placements={p.canvases}>
        <planeGeometry args={[1, 1]} />
        <meshStandardMaterial color={CANVAS} roughness={0.95} />
      </Instanced>
      <Instanced placements={p.shoulders}>
        <circleGeometry args={[1, 16, 0, Math.PI]} />
        <meshStandardMaterial color={SILHOUETTE} roughness={1} />
      </Instanced>
      <Instanced placements={p.heads}>
        <circleGeometry args={[1, 16]} />
        <meshStandardMaterial color={SILHOUETTE} roughness={1} />
      </Instanced>
      <Instanced placements={p.hats}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={SILHOUETTE} roughness={1} />
      </Instanced>

      {/* The painted eyes: pale whites with a faint cold glint, and the watching pupils. */}
      <Instanced placements={p.eyeWhites}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial color={EYE_WHITE} emissive={colour} emissiveIntensity={0.35} roughness={0.35} />
      </Instanced>
      <PortraitPupils layout={layout} reducedMotion={reducedMotion} />

      {/* Brass picture lights over the lit portraits; the strips glow (bloom picks them up). */}
      <Instanced placements={p.lightBars}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={BRASS} metalness={0.7} roughness={0.4} />
      </Instanced>
      <Instanced placements={p.lightStrips}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color={stripColour} toneMapped={false} />
      </Instanced>

      {/* Rope barriers in front of the back-wall portraits. */}
      <Instanced placements={p.postBases}>
        <cylinderGeometry args={[0.12, 0.14, 0.04, 8]} />
        <meshStandardMaterial color={BRASS} metalness={0.7} roughness={0.4} />
      </Instanced>
      <Instanced placements={p.posts}>
        <cylinderGeometry args={[0.025, 0.025, POST_HEIGHT, 6]} />
        <meshStandardMaterial color={BRASS} metalness={0.7} roughness={0.4} />
      </Instanced>
      <Instanced placements={p.ropes}>
        <cylinderGeometry args={[0.02, 0.02, 1, 6]} />
        <meshStandardMaterial color={VELVET} roughness={1} />
      </Instanced>

      {/* A low gallery bench near the entrance. */}
      <Instanced placements={p.benchTop}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>
      <Instanced placements={p.benchLegs}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color={DARK_WOOD} roughness={0.85} />
      </Instanced>
    </group>
  );
}

function PhantomLighting({ colour, quality, layout }: RoomCostumeContext) {
  const spots = phantomLightSpots(quality, layout);
  // Picture lights are a little whiter than the room's cold blue.
  const pictureColour = blend(colour, WHITE, 0.7);
  return (
    <group name="phantom-lighting">
      <ambientLight color={colour} intensity={PHANTOM_FILL_INTENSITY} />
      {spots.map((spot, i) => (
        <pointLight
          key={`${quality}-${spot.position.join(",")}`}
          color={i === 0 ? colour : pictureColour}
          intensity={spot.intensity}
          distance={spot.distance}
          decay={2}
          position={spot.position as [number, number, number]}
        />
      ))}
    </group>
  );
}

/**
 * Many watching eyes scattered over the ghost's body. They blink slowly and
 * turn to watch the camera, with a slow sideways glance; under reduced motion
 * they stay open and look straight ahead. Transparent, so the Ghost can fade them.
 */
function PhantomGhostFeature({ colour, glow, pulsing, reducedMotion }: RoomCostumeContext) {
  const eyes = useMemo(() => ghostEyes(), []);
  const whites = useMemo(
    () => eyes.map((eye): Placement => ({ position: eye.centre, rotation: [0, eye.yaw, 0], scale: [eye.radius, eye.radius, eye.radius] })),
    [eyes],
  );
  const pupils = useMemo(
    () =>
      eyes.map((eye): Placement => ({
        position: pupilCentre(eye, [0, 0, 1]),
        rotation: [0, eye.yaw, 0],
        scale: [PUPIL_RADIUS * eye.radius, PUPIL_RADIUS * eye.radius, PUPIL_RADIUS * eye.radius],
      })),
    [eyes],
  );
  const whiteRef = useRef<InstancedMesh>(null);
  const pupilRef = useRef<InstancedMesh>(null);
  const material = useRef<MeshStandardMaterial>(null);
  const live = useLatest({ glow, pulsing, reducedMotion });
  const scratch = useMemo(() => ({ ...makeScratch(), camera: new Vector3() }), []);

  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime;
    const { glow: g, pulsing: pulse, reducedMotion: still } = live.current;
    if (material.current !== null) material.current.emissiveIntensity = ghostEyeEmissive(g, pulse, t);
    const whiteMesh = whiteRef.current;
    const pupilMesh = pupilRef.current;
    if (whiteMesh === null || pupilMesh === null) return;
    // The camera in the ghost's frame (the ghost moves, so this is per frame).
    const cam = pupilMesh.worldToLocal(scratch.camera.copy(camera.position));
    const target: Vec3 | null = still ? null : [cam.x, cam.y, cam.z];
    eyes.forEach((eye, i) => {
      const phase = i * 1.37;
      const open = ghostEyeOpenness(t, phase, still);
      const dir = eyeLookDirection(eye.centre, eye.yaw, target, PORTRAIT_EYE_MAX_ANGLE, ghostEyeGlance(t, phase, still));
      const r = eye.radius;
      const pr = PUPIL_RADIUS * r;
      writeInstance(whiteMesh, i, { position: eye.centre, rotation: whites[i].rotation, scale: [r, r * open, r] }, scratch);
      writeInstance(pupilMesh, i, { position: pupilCentre(eye, dir, open), rotation: pupils[i].rotation, scale: [pr, pr * open, pr] }, scratch);
    });
    whiteMesh.instanceMatrix.needsUpdate = true;
    pupilMesh.instanceMatrix.needsUpdate = true;
  });

  const tint = blend(colour, WHITE, 0.35);
  return (
    <group name="phantom-eyes">
      {/* Drawn after the ghost's body (renderOrder 0) and its face holes (1). */}
      <Instanced placements={whites} meshRef={whiteRef} renderOrder={2}>
        <sphereGeometry args={[1, 10, 8]} />
        <meshStandardMaterial
          ref={material}
          color={EYE_WHITE}
          emissive={tint}
          emissiveIntensity={ghostEyeEmissive(glow, false, 0)}
          roughness={0.35}
          transparent
          opacity={0.95}
          depthWrite={false}
        />
      </Instanced>
      <Instanced placements={pupils} meshRef={pupilRef} renderOrder={3}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial color={PUPIL} transparent opacity={0.95} depthWrite={false} toneMapped={false} />
      </Instanced>
    </group>
  );
}

export const phantomCostume: RoomCostume = {
  monsterType: "Phantom",
  Props: PhantomProps,
  Lighting: PhantomLighting,
  GhostFeature: PhantomGhostFeature,
  ambientDrone: "phantom",
};
