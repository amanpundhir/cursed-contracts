"use client";

// FrontDoor: the front of Fine Print Manor at night, with a hinged door that
// swings open (Requirements 7.1, 10.5). Mounted by the Scene for the Arrival;
// the Exit (task 13) reuses it with `variant="exit"`.
//
// Frame ("entrance" space, see camera/viewpoints.ts): origin on the ground at
// the foot of the façade, +y up, the façade's front face in the plane z = 0
// facing +z (towards the camera), the house interior at z < 0. The door is
// centred at x = 0. The Arrival camera stands at (0, 1.6, 6) looking at
// (0, 1.5, 0), fov 60; the Exit camera backs out from (0, 1.6, 1.4) to
// (0, 1.65, 5.2) (see EXIT_VIEWPOINT and hallway/ExitScene.tsx). Everything that
// matters sits inside that view: the façade is 8.4 m wide, its gable peaks at
// 4.5 m (just under the top of the Arrival view), the moon and stars hang in
// the sky above the left eave.
//
// Low-poly, built in code only (boxes, planes, cylinders, spheres, one
// extruded triangle): no model files. Geometry and materials are declarative
// JSX, so R3F disposes them when the FrontDoor unmounts. The module-level
// Shape and star positions are plain data (no GPU resources).
//
// Animation (useFrame, on refs, no React state per frame):
// - The door swings about its left hinge, into the house, eased out over
//   DOOR_SWING_SEC (logic/doorSwing.ts). `open="auto"` starts the swing
//   DOOR_AUTO_OPEN_DELAY_SEC after mount.
// - Reduced motion: no swing. The door is shown at its target (open), a cut.
// - The warm light from inside grows with how far the door is open.
// - The porch lanterns flicker gently (never a flash). Off under reduced
//   scares or reduced motion. Comfort flags are read on every frame, so a
//   toggle applies at once.
// Sound: the door creaks once at the start of each swing (open or shut),
// through the optional `sound` prop (GameRoot's sound host).

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Shape, type Group, type MeshStandardMaterial, type PointLight } from "three";
import {
  DOOR_OPEN_ANGLE,
  openFraction,
  startSwing,
  swingAngleAt,
  wantsOpen,
  type DoorSwing,
} from "@/game/logic/doorSwing";
import { SILENT_SOUND, type GameSound } from "@/game/sound/GameSound";

export interface FrontDoorProps {
  /**
   * Whether the door should be open. `true` / `false` swing it open / shut;
   * `"auto"` keeps it shut for a moment after mount, then opens it.
   */
  open: boolean | "auto";
  /** Reduced_Motion: no swing (the door is cut to its target) and no flicker. */
  reducedMotion: boolean;
  /** Reduced_Scares: no lantern flicker. */
  reducedScares: boolean;
  /** Called once each time the door finishes opening (at once if it starts open). */
  onOpened?: () => void;
  /**
   * "arrival" (default): the door starts shut. "exit": the door starts fully
   * open, so the Following_Ghosts can drift out; `open={false}` swings it shut.
   */
  variant?: "arrival" | "exit";
  /** Plays the creak at the start of each swing. Default: silent. */
  sound?: GameSound;
}

// ── Layout, in metres ──────────────────────────────────────────────

const FACADE_W = 8.4;
const HALF_W = FACADE_W / 2;
/** Height of the eave line where the gable starts. */
const WALL_H = 3.4;
const GABLE_APEX = 4.5;
const WALL_T = 0.3;

/** Threshold height: the house floor sits on a low plinth, reached by the porch. */
const FLOOR_Y = 0.3;
const DOOR_W = 1.15;
const DOOR_H = 2.2;
const DOOR_TOP = FLOOR_Y + DOOR_H;
/** The doorway opening includes the transom window above the door. */
const OPENING_TOP = 3.0;
const TRANSOM_BAR = 0.1;
/** The door hangs this far back in the wall thickness (z), hinged at its left edge. */
const DOOR_Z = -0.2;
const DOOR_LEAF_T = 0.06;

const WINDOW_X = 2.5;
const WINDOW_Y = 1.75;
const WINDOW_W = 1.0;
const WINDOW_H = 1.4;

/** Centre of the round attic window in the gable. */
const ATTIC_Y = 3.88;

const LANTERN_X = 0.98;
const LANTERN_Y = 2.25;

/** Interior behind the doorway: a short warm entrance hall. */
const HALL_W = 2.4;
const HALL_D = 3.2;
const HALL_H = 3.6;

/** Clapboard lines across the façade. */
const BOARD_ROWS = [0.75, 1.2, 1.65, 2.1, 2.55, 3.0] as const;

// ── Colours ────────────────────────────────────────────────────────

const WALL_COLOUR = "#4a4152";
const BOARD_COLOUR = "#2f2834";
const TRIM_COLOUR = "#2a222c";
const PLINTH_COLOUR = "#3a3540";
const ROOF_COLOUR = "#1f1b24";
const DOOR_COLOUR = "#5c2c22";
const DOOR_PANEL_COLOUR = "#4a221b";
const BRASS = "#b08a3e";
const GLASS_COLOUR = "#0d1020";
const GROUND_COLOUR = "#1b1720";
const PATH_COLOUR = "#2e2a34";
const STEP_COLOUR = "#3e3944";
const TREE_COLOUR = "#221d27";
const MOON_COLOUR = "#ece6d2";
const MOON_HALO = "#9fb0d8";
const STAR_COLOUR = "#cfd6ee";
const WARM_LIGHT = "#ffb060";
const LANTERN_GLASS = "#ffcf8a";
const HALL_COLOUR = "#3a2418";
const HALL_GLOW = "#d9822b";
const ATTIC_GLOW = "#c9772a";

// ── Lights ─────────────────────────────────────────────────────────

const AMBIENT_COLOUR = "#8a86a8";
const AMBIENT_INTENSITY = 0.35;
const SKY_COLOUR = "#5a6a9a";
const GROUND_BOUNCE = "#1a1410";
const HEMI_INTENSITY = 0.7;
const MOON_LIGHT_COLOUR = "#a8b8e0";
const MOON_LIGHT_INTENSITY = 1.1;
const LANTERN_INTENSITY = 3;
const LANTERN_GLASS_EMISSIVE = 2.2;
/** The light from inside at a fully open door. */
const HALL_LIGHT_INTENSITY = 7;

/** A long pause (tab switch) must not make the door jump. */
const MAX_DELTA_SEC = 0.1;
const HALF_PI = Math.PI / 2;

/** The gable triangle above the eave line, extruded through the wall thickness. */
const GABLE_SHAPE = new Shape();
GABLE_SHAPE.moveTo(-HALF_W, WALL_H);
GABLE_SHAPE.lineTo(HALF_W, WALL_H);
GABLE_SHAPE.lineTo(0, GABLE_APEX);
GABLE_SHAPE.closePath();
const GABLE_EXTRUDE = { depth: WALL_T, bevelEnabled: false } as const;

const BARGE_ANGLE = Math.atan2(GABLE_APEX - WALL_H, HALF_W);
const BARGE_LENGTH = Math.hypot(HALF_W, GABLE_APEX - WALL_H) + 0.5;

/** Star positions on a far shell behind the house. Fixed seed: the sky is the same every visit. */
const STAR_POSITIONS: Float32Array = (() => {
  const count = 170;
  const out = new Float32Array(count * 3);
  let seed = 0x5eed;
  const rand = () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    out[i * 3] = (rand() * 2 - 1) * 70;
    out[i * 3 + 1] = 9 + rand() * 32;
    out[i * 3 + 2] = -45 - rand() * 8;
  }
  return out;
})();

/** Gentle lantern flicker multiplier, 0.76 … 1.0. Never a flash. */
function lanternFlicker(t: number, phase: number): number {
  return 0.88 + 0.07 * Math.sin(t * 7.3 + phase) + 0.05 * Math.sin(t * 13.1 + phase * 2.1);
}

interface DoorAnim {
  sinceMountSec: number;
  flickerSec: number;
  angle: number;
  target: number;
  swing: DoorSwing;
  swingElapsedSec: number;
  reportedOpen: boolean;
}

export default function FrontDoor({
  open,
  reducedMotion,
  reducedScares,
  onOpened,
  variant = "arrival",
  sound = SILENT_SOUND,
}: FrontDoorProps) {
  const hingeRef = useRef<Group>(null);
  const hallLightRef = useRef<PointLight>(null);
  const lanternLightRefs = useRef<(PointLight | null)[]>([]);
  const lanternGlassRefs = useRef<(MeshStandardMaterial | null)[]>([]);

  const startAngle = variant === "exit" ? DOOR_OPEN_ANGLE : 0;
  const animRef = useRef<DoorAnim>({
    sinceMountSec: 0,
    flickerSec: 0,
    angle: startAngle,
    target: startAngle,
    swing: { fromAngle: startAngle, toAngle: startAngle, durationSec: 0 },
    swingElapsedSec: 0,
    reportedOpen: false,
  });

  useFrame((_, delta) => {
    const a = animRef.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    a.sinceMountSec += dt;

    // Door swing.
    const target = wantsOpen(open, a.sinceMountSec, reducedMotion) ? DOOR_OPEN_ANGLE : 0;
    if (target !== a.target) {
      a.target = target;
      a.swing = startSwing(a.angle, target, reducedMotion);
      a.swingElapsedSec = 0;
      sound.play("creak"); // once per swing
    } else {
      a.swingElapsedSec += dt;
    }
    // Reduced motion switched on mid-swing: finish it as a cut.
    if (reducedMotion) a.swingElapsedSec = a.swing.durationSec;
    a.angle = swingAngleAt(a.swing, a.swingElapsedSec);
    if (hingeRef.current) hingeRef.current.rotation.y = a.angle;

    const fullyOpen = a.angle >= DOOR_OPEN_ANGLE - 1e-4;
    if (fullyOpen && !a.reportedOpen) {
      a.reportedOpen = true;
      onOpened?.();
    } else if (!fullyOpen && a.target === 0) {
      a.reportedOpen = false;
    }

    // Warm light from inside, growing as the door opens.
    if (hallLightRef.current) hallLightRef.current.intensity = HALL_LIGHT_INTENSITY * openFraction(a.angle);

    // Lantern flicker (steady under reduced scares / reduced motion).
    const steady = reducedScares || reducedMotion;
    if (!steady) a.flickerSec += dt;
    for (let i = 0; i < 2; i++) {
      const k = steady ? 1 : lanternFlicker(a.flickerSec, i * 2.3);
      const light = lanternLightRefs.current[i];
      if (light) light.intensity = LANTERN_INTENSITY * k;
      const glass = lanternGlassRefs.current[i];
      if (glass) glass.emissiveIntensity = LANTERN_GLASS_EMISSIVE * k;
    }
  });

  const sidePanelW = HALF_W - DOOR_W / 2;
  const sidePanelX = DOOR_W / 2 + sidePanelW / 2;
  const wallZ = -WALL_T / 2;

  return (
    <group name={`front-door-${variant}`}>
      {/* Night light: a little ambient, a cold sky / dark ground, and the moon. */}
      <ambientLight color={AMBIENT_COLOUR} intensity={AMBIENT_INTENSITY} />
      <hemisphereLight args={[SKY_COLOUR, GROUND_BOUNCE, HEMI_INTENSITY]} />
      <directionalLight color={MOON_LIGHT_COLOUR} intensity={MOON_LIGHT_INTENSITY} position={[-8, 10, 8]} />

      {/* Sky: moon with a faint halo, and stars. Unfogged, so they read at any distance. */}
      {/* Flat discs facing the camera: a sphere this far off-axis would stretch into an ellipse. */}
      <mesh name="moon" position={[-19, 12.5, -20]}>
        <circleGeometry args={[1.5, 24]} />
        <meshBasicMaterial color={MOON_COLOUR} fog={false} toneMapped={false} />
      </mesh>
      <mesh position={[-19, 12.5, -20.1]}>
        <circleGeometry args={[2.6, 24]} />
        <meshBasicMaterial
          color={MOON_HALO}
          transparent
          opacity={0.08}
          depthWrite={false}
          blending={AdditiveBlending}
          fog={false}
        />
      </mesh>
      <points name="stars">
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[STAR_POSITIONS, 3]} />
        </bufferGeometry>
        <pointsMaterial color={STAR_COLOUR} size={1.6} sizeAttenuation={false} fog={false} />
      </points>

      {/* Ground and the path up to the porch */}
      <mesh name="ground" rotation={[-HALF_PI, 0, 0]} position={[0, 0, 10]}>
        <planeGeometry args={[80, 60]} />
        <meshStandardMaterial color={GROUND_COLOUR} roughness={1} metalness={0} />
      </mesh>
      <mesh name="path" rotation={[-HALF_PI, 0, 0]} position={[0, 0.005, 5]}>
        <planeGeometry args={[1.3, 7]} />
        <meshStandardMaterial color={PATH_COLOUR} roughness={1} metalness={0} />
      </mesh>

      {/* Bare trees either side, low-poly silhouettes */}
      <DeadTree position={[-6.2, 0, -1.6]} scale={1} />
      <DeadTree position={[6.7, 0, -2.6]} scale={1.15} mirrored />

      {/* ── Façade (front face at z = 0) ── */}
      <group name="facade">
        {/* Plinth */}
        <mesh position={[0, 0.175, wallZ + 0.03]}>
          <boxGeometry args={[FACADE_W + 0.12, 0.35, WALL_T + 0.08]} />
          <meshStandardMaterial color={PLINTH_COLOUR} roughness={0.95} metalness={0} />
        </mesh>
        {/* Wall either side of the doorway, and the lintel above it */}
        <mesh position={[-sidePanelX, WALL_H / 2, wallZ]}>
          <boxGeometry args={[sidePanelW, WALL_H, WALL_T]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        <mesh position={[sidePanelX, WALL_H / 2, wallZ]}>
          <boxGeometry args={[sidePanelW, WALL_H, WALL_T]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        <mesh position={[0, (OPENING_TOP + WALL_H) / 2, wallZ]}>
          <boxGeometry args={[DOOR_W, WALL_H - OPENING_TOP, WALL_T]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        {/* Gable */}
        <mesh position={[0, 0, -WALL_T]}>
          <extrudeGeometry args={[GABLE_SHAPE, GABLE_EXTRUDE]} />
          <meshStandardMaterial color={WALL_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        {/* Barge boards along the roof edges */}
        <mesh
          position={[-HALF_W / 2 - 0.12, (WALL_H + GABLE_APEX) / 2 + 0.1, 0.06]}
          rotation={[0, 0, BARGE_ANGLE]}
        >
          <boxGeometry args={[BARGE_LENGTH, 0.24, 0.16]} />
          <meshStandardMaterial color={ROOF_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        <mesh
          position={[HALF_W / 2 + 0.12, (WALL_H + GABLE_APEX) / 2 + 0.1, 0.06]}
          rotation={[0, 0, -BARGE_ANGLE]}
        >
          <boxGeometry args={[BARGE_LENGTH, 0.24, 0.16]} />
          <meshStandardMaterial color={ROOF_COLOUR} roughness={0.9} metalness={0} />
        </mesh>
        {/* Corner boards */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (HALF_W - 0.09), WALL_H / 2, wallZ + 0.03]}>
            <boxGeometry args={[0.18, WALL_H, WALL_T + 0.06]} />
            <meshStandardMaterial color={TRIM_COLOUR} roughness={0.9} metalness={0} />
          </mesh>
        ))}
        {/* Clapboard lines */}
        {BOARD_ROWS.map((y) =>
          [-1, 1].map((side) => (
            <mesh key={`${y}-${side}`} position={[side * sidePanelX, y, 0.01]}>
              <boxGeometry args={[sidePanelW - 0.2, 0.035, 0.02]} />
              <meshStandardMaterial color={BOARD_COLOUR} roughness={1} metalness={0} />
            </mesh>
          )),
        )}

        {/* Ground-floor windows, dark */}
        <FacadeWindow x={-WINDOW_X} />
        <FacadeWindow x={WINDOW_X} />
        {/* Round attic window in the gable, faintly lit from within */}
        <mesh position={[0, ATTIC_Y, 0.02]}>
          <circleGeometry args={[0.26, 16]} />
          <meshStandardMaterial
            color={GLASS_COLOUR}
            emissive={ATTIC_GLOW}
            emissiveIntensity={0.35}
            roughness={0.3}
            metalness={0.2}
          />
        </mesh>
        <mesh position={[0, ATTIC_Y, 0.04]}>
          <torusGeometry args={[0.28, 0.045, 6, 20]} />
          <meshStandardMaterial color={TRIM_COLOUR} roughness={0.8} metalness={0} />
        </mesh>
      </group>

      {/* ── Doorway ── */}
      <group name="doorway">
        {/* Casing: two jambs and a header with a little cornice */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (DOOR_W / 2 + 0.08), (FLOOR_Y + OPENING_TOP) / 2, 0.04]}>
            <boxGeometry args={[0.16, OPENING_TOP - FLOOR_Y, 0.1]} />
            <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
          </mesh>
        ))}
        <mesh position={[0, OPENING_TOP + 0.1, 0.05]}>
          <boxGeometry args={[DOOR_W + 0.5, 0.2, 0.14]} />
          <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
        </mesh>
        {/* Transom bar and the transom window, glowing from the hall */}
        <mesh position={[0, DOOR_TOP + TRANSOM_BAR / 2, DOOR_Z]}>
          <boxGeometry args={[DOOR_W, TRANSOM_BAR, 0.1]} />
          <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
        </mesh>
        <mesh position={[0, (DOOR_TOP + TRANSOM_BAR + OPENING_TOP) / 2, DOOR_Z]}>
          <planeGeometry args={[DOOR_W, OPENING_TOP - DOOR_TOP - TRANSOM_BAR]} />
          <meshStandardMaterial
            color={GLASS_COLOUR}
            emissive={HALL_GLOW}
            emissiveIntensity={0.45}
            roughness={0.3}
            metalness={0.2}
          />
        </mesh>

        {/* The door, hinged at its left edge; swings into the house (+rotation.y) */}
        <group ref={hingeRef} name="front-door-hinge" position={[-DOOR_W / 2, FLOOR_Y, DOOR_Z]} rotation={[0, startAngle, 0]}>
          <mesh name="front-door-leaf" position={[DOOR_W / 2, DOOR_H / 2, 0]}>
            <boxGeometry args={[DOOR_W - 0.02, DOOR_H - 0.02, DOOR_LEAF_T]} />
            <meshStandardMaterial color={DOOR_COLOUR} roughness={0.75} metalness={0} />
          </mesh>
          {/* Four raised panels */}
          {[0.62, 1.6].map((y) =>
            [-1, 1].map((side) => (
              <mesh key={`${y}-${side}`} position={[DOOR_W / 2 + side * 0.24, y, DOOR_LEAF_T / 2 + 0.012]}>
                <boxGeometry args={[0.38, y < 1 ? 0.72 : 0.78, 0.024]} />
                <meshStandardMaterial color={DOOR_PANEL_COLOUR} roughness={0.8} metalness={0} />
              </mesh>
            )),
          )}
          {/* Knob and knocker */}
          <mesh position={[DOOR_W - 0.12, 1.02, DOOR_LEAF_T / 2 + 0.04]}>
            <sphereGeometry args={[0.045, 10, 8]} />
            <meshStandardMaterial color={BRASS} roughness={0.4} metalness={0.7} />
          </mesh>
          <mesh position={[DOOR_W / 2, 1.12, DOOR_LEAF_T / 2 + 0.03]}>
            <torusGeometry args={[0.08, 0.014, 6, 14]} />
            <meshStandardMaterial color={BRASS} roughness={0.4} metalness={0.7} />
          </mesh>
        </group>

        {/* The hall behind the door: warm, dim, seen only once the door opens */}
        <group name="entrance-hall" position={[0, 0, -WALL_T]}>
          <pointLight
            ref={hallLightRef}
            color={WARM_LIGHT}
            intensity={HALL_LIGHT_INTENSITY * openFraction(startAngle)}
            distance={9}
            decay={2}
            position={[0, 2.0, -1.2]}
          />
          <mesh rotation={[-HALF_PI, 0, 0]} position={[0, FLOOR_Y, -HALL_D / 2]}>
            <planeGeometry args={[HALL_W, HALL_D]} />
            <meshStandardMaterial color={HALL_COLOUR} emissive={HALL_GLOW} emissiveIntensity={0.12} roughness={1} metalness={0} />
          </mesh>
          <mesh position={[0, HALL_H / 2, -HALL_D]}>
            <planeGeometry args={[HALL_W, HALL_H]} />
            <meshStandardMaterial color={HALL_COLOUR} emissive={HALL_GLOW} emissiveIntensity={0.3} roughness={1} metalness={0} />
          </mesh>
          <mesh rotation={[0, HALF_PI, 0]} position={[-HALL_W / 2, HALL_H / 2, -HALL_D / 2]}>
            <planeGeometry args={[HALL_D, HALL_H]} />
            <meshStandardMaterial color={HALL_COLOUR} emissive={HALL_GLOW} emissiveIntensity={0.2} roughness={1} metalness={0} />
          </mesh>
          <mesh rotation={[0, -HALF_PI, 0]} position={[HALL_W / 2, HALL_H / 2, -HALL_D / 2]}>
            <planeGeometry args={[HALL_D, HALL_H]} />
            <meshStandardMaterial color={HALL_COLOUR} emissive={HALL_GLOW} emissiveIntensity={0.2} roughness={1} metalness={0} />
          </mesh>
          <mesh rotation={[HALF_PI, 0, 0]} position={[0, HALL_H, -HALL_D / 2]}>
            <planeGeometry args={[HALL_W, HALL_D]} />
            <meshStandardMaterial color={HALL_COLOUR} emissive={HALL_GLOW} emissiveIntensity={0.08} roughness={1} metalness={0} />
          </mesh>
        </group>

        {/* Lanterns either side of the door */}
        {[-1, 1].map((side, i) => (
          <group key={side} position={[side * LANTERN_X, LANTERN_Y, 0]}>
            {/* Wall bracket */}
            <mesh position={[0, 0.2, 0.06]}>
              <boxGeometry args={[0.04, 0.04, 0.12]} />
              <meshStandardMaterial color={TRIM_COLOUR} roughness={0.6} metalness={0.4} />
            </mesh>
            {/* Cap, glass, base */}
            <mesh position={[0, 0.2, 0.16]} rotation={[0, Math.PI / 4, 0]}>
              <coneGeometry args={[0.12, 0.12, 4]} />
              <meshStandardMaterial color={TRIM_COLOUR} roughness={0.6} metalness={0.4} />
            </mesh>
            <mesh position={[0, 0.04, 0.16]}>
              <boxGeometry args={[0.13, 0.2, 0.13]} />
              <meshStandardMaterial
                ref={(m) => {
                  lanternGlassRefs.current[i] = m;
                }}
                color={LANTERN_GLASS}
                emissive={WARM_LIGHT}
                emissiveIntensity={LANTERN_GLASS_EMISSIVE}
                roughness={0.4}
                metalness={0}
              />
            </mesh>
            <mesh position={[0, -0.08, 0.16]}>
              <boxGeometry args={[0.16, 0.04, 0.16]} />
              <meshStandardMaterial color={TRIM_COLOUR} roughness={0.6} metalness={0.4} />
            </mesh>
            <pointLight
              ref={(l) => {
                lanternLightRefs.current[i] = l;
              }}
              color={WARM_LIGHT}
              intensity={LANTERN_INTENSITY}
              distance={7}
              decay={2}
              position={[0, 0.04, 0.35]}
            />
          </group>
        ))}
      </group>

      {/* ── Porch: a slab at threshold height and one step down ── */}
      <mesh name="porch" position={[0, FLOOR_Y / 2, 0.55]}>
        <boxGeometry args={[2.6, FLOOR_Y, 1.1]} />
        <meshStandardMaterial color={STEP_COLOUR} roughness={0.95} metalness={0} />
      </mesh>
      <mesh name="porch-step" position={[0, 0.075, 1.3]}>
        <boxGeometry args={[2.0, 0.15, 0.4]} />
        <meshStandardMaterial color={STEP_COLOUR} roughness={0.95} metalness={0} />
      </mesh>
    </group>
  );
}

/** A dark ground-floor window: frame, cross bars, sill and glass that catches a little moonlight. */
function FacadeWindow({ x }: { x: number }) {
  const frame = 0.09;
  return (
    <group position={[x, WINDOW_Y, 0]}>
      <mesh position={[0, 0, 0.015]}>
        <planeGeometry args={[WINDOW_W, WINDOW_H]} />
        <meshStandardMaterial color={GLASS_COLOUR} emissive="#141a30" emissiveIntensity={0.4} roughness={0.2} metalness={0.4} />
      </mesh>
      {/* Frame */}
      {[-1, 1].map((side) => (
        <mesh key={`v${side}`} position={[side * (WINDOW_W / 2 + frame / 2), 0, 0.05]}>
          <boxGeometry args={[frame, WINDOW_H + frame * 2, 0.1]} />
          <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={`h${side}`} position={[0, side * (WINDOW_H / 2 + frame / 2), 0.05]}>
          <boxGeometry args={[WINDOW_W, frame, 0.1]} />
          <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
        </mesh>
      ))}
      {/* Cross bars */}
      <mesh position={[0, 0, 0.04]}>
        <boxGeometry args={[0.045, WINDOW_H, 0.04]} />
        <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
      </mesh>
      <mesh position={[0, 0.1, 0.04]}>
        <boxGeometry args={[WINDOW_W, 0.045, 0.04]} />
        <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
      </mesh>
      {/* Sill */}
      <mesh position={[0, -WINDOW_H / 2 - frame - 0.03, 0.09]}>
        <boxGeometry args={[WINDOW_W + 0.3, 0.06, 0.18]} />
        <meshStandardMaterial color={TRIM_COLOUR} roughness={0.85} metalness={0} />
      </mesh>
    </group>
  );
}

/** A bare, crooked tree: a tapered trunk and three branches. */
function DeadTree({
  position,
  scale,
  mirrored = false,
}: {
  position: [number, number, number];
  scale: number;
  mirrored?: boolean;
}) {
  const m = mirrored ? -1 : 1;
  return (
    <group position={position} scale={[scale * m, scale, scale]}>
      <mesh position={[0, 2.1, 0]} rotation={[0, 0, 0.06]}>
        <cylinderGeometry args={[0.09, 0.2, 4.2, 6]} />
        <meshStandardMaterial color={TREE_COLOUR} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[0.45, 3.2, 0]} rotation={[0, 0, -0.9]}>
        <cylinderGeometry args={[0.03, 0.07, 1.4, 5]} />
        <meshStandardMaterial color={TREE_COLOUR} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[-0.4, 3.6, 0.1]} rotation={[0.1, 0, 0.75]}>
        <cylinderGeometry args={[0.025, 0.06, 1.2, 5]} />
        <meshStandardMaterial color={TREE_COLOUR} roughness={1} metalness={0} />
      </mesh>
      <mesh position={[0.25, 4.3, 0]} rotation={[0, 0, -0.45]}>
        <cylinderGeometry args={[0.02, 0.045, 0.9, 5]} />
        <meshStandardMaterial color={TREE_COLOUR} roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}
