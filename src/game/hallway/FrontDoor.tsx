"use client";

// FrontDoor: the front of Fine Print Manor at night, with a heavy double door
// that swings open (Requirements 7.1, 10.5). Mounted by the Scene for the
// Arrival; the Exit reuses it with `variant="exit"`.
//
// Frame ("entrance" space, see camera/viewpoints.ts): origin on the ground at
// the foot of the façade, +y up, the façade's front face in the plane z = 0
// facing +z (towards the camera), the house interior at z < 0. The doorway is
// centred at x = 0. The Arrival camera stands at (0, 1.6, 6) looking at
// (0, 1.5, 0), fov 60; the Exit camera backs out from (0, 1.6, 1.4) to
// (0, 1.65, 5.2) (EXIT_VIEWPOINT and hallway/ExitScene.tsx).
//
// Built from real CC0 assets (effects/manorAssets.ts):
// - Façade and gable in old_stone_wall, a dark_brick_wall plinth, a
//   flagstone path and porch, dark oak window frames on black glass.
// - The door is the large_castle_door glTF model: its frame stays put and its
//   two leaves swing inwards about their outer hinges.
// - Two industrial_wall_sconce models beside the door, dim and warm.
// - Behind the door, a short entrance hall in old_wood_floor and
//   decrepit_wallpaper, lit by a warm light that grows as the door opens.
// - Bare trees, a few dim stars, and the moon behind the house: a soft core,
//   a wide halo and drifting cloud haze (MoonHaze), so the manor stands as a
//   dark silhouette against the glow and no hard moon disc is ever cut off.
//
// Animation (useFrame, on refs, no React state per frame):
// - The leaves swing over DOOR_SWING_SEC, eased (logic/doorSwing.ts).
//   `open="auto"` starts the swing DOOR_AUTO_OPEN_DELAY_SEC after mount.
// - Reduced motion: no swing. The door is shown at its target (open), a cut.
// - The sconces flicker gently (dimming only, never a flash). Off under
//   reduced scares or reduced motion. Comfort flags are read on every frame.
// Sound: the door creaks once at the start of each swing (open or shut),
// through the optional `sound` prop (GameRoot's sound host).
//
// The textures and models suspend while loading (the Scene's <Suspense>).

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Color, Mesh, MeshStandardMaterial, ShaderMaterial, Shape, Vector2, type Object3D, type PointLight } from "three";
import { tileRepeat, useManorModel, usePbrMaterial } from "@/game/effects/manorAssets";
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
  /** Reduced_Scares: no sconce flicker. */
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
const WALL_H = 3.9;
const GABLE_APEX = 4.95;
const WALL_T = 0.32;
/** Threshold height: the house floor sits on a low plinth, reached by the porch. */
const FLOOR_Y = 0.3;

/** The castle door model's frame spans x -1.050 … 0.962 and y 0 … 2.935 (from the glTF). */
const DOOR_MODEL_SHIFT_X = 0.044;
const OPENING_W = 2.04;
const OPENING_TOP = FLOOR_Y + 2.95;
/** The model sits this far back in the wall thickness. */
const DOOR_Z = -0.07;

const WINDOW_X = 2.75;
const WINDOW_Y = 2.0;
const WINDOW_W = 1.0;
const WINDOW_H = 1.5;

const SCONCE_X = 1.5;
const SCONCE_Y = 2.25;

/** Interior behind the doorway: a short, dim entrance hall. */
const HALL_W = 2.8;
const HALL_D = 3.6;
const HALL_H = 3.6;

// ── Colours and lights ─────────────────────────────────────────────

const GROUND_COLOUR = "#0b0a0c";
const TREE_COLOUR = "#0c0a0d";
const MOON_COLOUR = "#b9bfc9";
const STAR_COLOUR = "#7d859c";
const WARM_LIGHT = "#ffa85a";

const AMBIENT_COLOUR = "#6f7898";
const AMBIENT_INTENSITY = 0.06;
const SKY_COLOUR = "#3a4664";
const GROUND_BOUNCE = "#0c0a08";
const HEMI_INTENSITY = 0.22;
const MOON_LIGHT_COLOUR = "#9fb0d8";
const MOON_LIGHT_INTENSITY = 0.35;
const SCONCE_INTENSITY = 2.2;
const BULB_EMISSIVE = 4;
/** The light from inside at a fully open door. */
const HALL_LIGHT_INTENSITY = 3.5;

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
  const count = 90;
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

/** Gentle sconce flicker multiplier, 0.8 … 1.0. Never a flash. */
function sconceFlicker(t: number, phase: number): number {
  return Math.min(1, 0.92 + 0.05 * Math.sin(t * 2.7 + phase) + 0.03 * Math.sin(t * 6.3 + phase * 2.1));
}

/** Each sconce gets its own emissive copy of the bulb material. */
function lightBulb(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    if (!o.material.name.endsWith("_bulb")) return;
    const bulb = o.material.clone();
    bulb.emissive.set(WARM_LIGHT);
    bulb.emissiveIntensity = BULB_EMISSIVE;
    bulb.name = "front-sconce-bulb";
    o.material = bulb;
  });
}

function bulbOf(root: Object3D): MeshStandardMaterial | null {
  let found: MeshStandardMaterial | null = null;
  root.traverse((o) => {
    if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.name === "front-sconce-bulb") {
      found = o.material;
    }
  });
  return found;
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
  const door = useManorModel("large_castle_door", { castShadow: true });
  const sconceLeft = useManorModel("industrial_wall_sconce", { prepare: lightBulb });
  const sconceRight = useManorModel("industrial_wall_sconce", { prepare: lightBulb });
  // The parts the frame loop moves: both leaves and the two bulbs (found once per clone).
  const partsRef = useRef<{ left: Object3D | null; right: Object3D | null; bulbs: (MeshStandardMaterial | null)[] }>({
    left: null,
    right: null,
    bulbs: [],
  });
  useEffect(() => {
    partsRef.current = {
      left: door.getObjectByName("large_castle_door_left") ?? null,
      right: door.getObjectByName("large_castle_door_right") ?? null,
      bulbs: [bulbOf(sconceLeft), bulbOf(sconceRight)],
    };
  }, [door, sconceLeft, sconceRight]);

  const sidePanelW = HALF_W - OPENING_W / 2;
  const stone = usePbrMaterial("old_stone_wall", tileRepeat("old_stone_wall", sidePanelW, WALL_H, 0.9), {
    color: "#8c8680",
    roughness: 1,
  });
  const stoneLintel = usePbrMaterial("old_stone_wall", tileRepeat("old_stone_wall", OPENING_W, WALL_H - OPENING_TOP, 0.9), {
    color: "#8c8680",
    roughness: 1,
  });
  // Extruded shapes take their UVs from x / y in metres, so one tile per 1.8 m.
  const stoneGable = usePbrMaterial("old_stone_wall", [1 / 1.8, 1 / 1.8], { color: "#8c8680", roughness: 1 });
  const brick = usePbrMaterial("dark_brick_wall", tileRepeat("dark_brick_wall", FACADE_W, 0.35), { color: "#6e6460" });
  const flagstones = usePbrMaterial("old_stone_wall", tileRepeat("old_stone_wall", 1.6, 7, 0.6), { color: "#6a6560" });
  const porchStone = usePbrMaterial("old_stone_wall", tileRepeat("old_stone_wall", 3.4, 1.3, 0.6), { color: "#6a6560" });
  const trim = usePbrMaterial("dark_wooden_planks", [1, 1], { color: "#3a2e26", roughness: 0.9 });
  const roofEdge = usePbrMaterial("dark_wooden_planks", [4, 0.2], { color: "#2a221d", roughness: 0.9 });
  const hallFloor = usePbrMaterial("old_wood_floor", tileRepeat("old_wood_floor", HALL_W, HALL_D, 0.6), { color: "#7d6e60" });
  const hallWall = usePbrMaterial("decrepit_wallpaper", tileRepeat("decrepit_wallpaper", HALL_D, HALL_H, 0.8), {
    color: "#9a8c7c",
  });
  const hallBack = usePbrMaterial("decrepit_wallpaper", tileRepeat("decrepit_wallpaper", HALL_W, HALL_H, 0.8), {
    color: "#9a8c7c",
  });
  const plaster = usePbrMaterial("damaged_plaster", tileRepeat("damaged_plaster", HALL_W, HALL_D), { color: "#4d4740" });

  const hallLightRef = useRef<PointLight>(null);
  const sconceLightRefs = useRef<(PointLight | null)[]>([]);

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
    // Both leaves swing inwards (-z): the left one about its left hinge, the right one about its right hinge.
    const parts = partsRef.current;
    if (parts.left) parts.left.rotation.set(0, a.angle, 0);
    if (parts.right) parts.right.rotation.set(0, -a.angle, 0);

    const fullyOpen = a.angle >= DOOR_OPEN_ANGLE - 1e-4;
    if (fullyOpen && !a.reportedOpen) {
      a.reportedOpen = true;
      onOpened?.();
    } else if (!fullyOpen && a.target === 0) {
      a.reportedOpen = false;
    }

    // Warm light from inside, growing as the door opens.
    if (hallLightRef.current) hallLightRef.current.intensity = HALL_LIGHT_INTENSITY * openFraction(a.angle);

    // Sconce flicker (steady under reduced scares / reduced motion).
    const steady = reducedScares || reducedMotion;
    if (!steady) a.flickerSec += dt;
    for (let i = 0; i < 2; i++) {
      const k = steady ? 1 : sconceFlicker(a.flickerSec, i * 2.3);
      const light = sconceLightRefs.current[i];
      if (light) light.intensity = SCONCE_INTENSITY * k;
      const bulb = parts.bulbs[i];
      if (bulb) bulb.emissiveIntensity = BULB_EMISSIVE * k;
    }
  });

  const sidePanelX = OPENING_W / 2 + sidePanelW / 2;
  const wallZ = -WALL_T / 2;

  return (
    <group name={`front-door-${variant}`}>
      {/* Night light: a little cold ambient, a dark sky / ground, and a weak moon. */}
      <ambientLight color={AMBIENT_COLOUR} intensity={AMBIENT_INTENSITY} />
      <hemisphereLight args={[SKY_COLOUR, GROUND_BOUNCE, HEMI_INTENSITY]} />
      <directionalLight color={MOON_LIGHT_COLOUR} intensity={MOON_LIGHT_INTENSITY} position={[-8, 10, 8]} />

      {/* Sky: the moon behind the house in soft haze, and dim stars. Unfogged, so they read at any distance. */}
      <MoonHaze reducedMotion={reducedMotion} />
      <points name="stars">
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[STAR_POSITIONS, 3]} />
        </bufferGeometry>
        <pointsMaterial color={STAR_COLOUR} size={1.2} sizeAttenuation={false} fog={false} />
      </points>

      {/* Ground and the flagstone path up to the porch */}
      <mesh name="ground" rotation={[-HALF_PI, 0, 0]} position={[0, 0, 10]} receiveShadow>
        <planeGeometry args={[80, 60]} />
        <meshStandardMaterial color={GROUND_COLOUR} roughness={1} metalness={0} />
      </mesh>
      <mesh name="path" rotation={[-HALF_PI, 0, 0]} position={[0, 0.006, 5]} material={flagstones} receiveShadow>
        <planeGeometry args={[1.6, 7]} />
      </mesh>

      {/* Bare trees either side, dark silhouettes */}
      <DeadTree position={[-6.4, 0, -1.6]} scale={1.1} />
      <DeadTree position={[6.9, 0, -2.6]} scale={1.25} mirrored />

      {/* ── Façade (front face at z = 0) ── */}
      <group name="facade">
        <mesh position={[0, 0.175, wallZ + 0.04]} material={brick} receiveShadow>
          <boxGeometry args={[FACADE_W + 0.14, 0.35, WALL_T + 0.08]} />
        </mesh>
        {/* Stone wall either side of the doorway, and above it */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * sidePanelX, WALL_H / 2, wallZ]} material={stone} receiveShadow castShadow>
            <boxGeometry args={[sidePanelW, WALL_H, WALL_T]} />
          </mesh>
        ))}
        <mesh position={[0, (OPENING_TOP + WALL_H) / 2, wallZ]} material={stoneLintel} receiveShadow>
          <boxGeometry args={[OPENING_W, WALL_H - OPENING_TOP, WALL_T]} />
        </mesh>
        <mesh position={[0, 0, -WALL_T]} material={stoneGable} receiveShadow>
          <extrudeGeometry args={[GABLE_SHAPE, GABLE_EXTRUDE]} />
        </mesh>
        {/* Barge boards along the roof edges */}
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[side * (HALF_W / 2 + 0.12), (WALL_H + GABLE_APEX) / 2 + 0.1, 0.06]}
            rotation={[0, 0, -side * BARGE_ANGLE]}
            material={roofEdge}
          >
            <boxGeometry args={[BARGE_LENGTH, 0.26, 0.18]} />
          </mesh>
        ))}
        {/* Corner quoins */}
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (HALF_W - 0.11), WALL_H / 2, wallZ + 0.03]} material={brick}>
            <boxGeometry args={[0.22, WALL_H, WALL_T + 0.06]} />
          </mesh>
        ))}
        <FacadeWindow x={-WINDOW_X} trim={trim} />
        <FacadeWindow x={WINDOW_X} trim={trim} />
      </group>

      {/* ── Doorway: the castle door, its two leaves hinged at the outer edges ── */}
      <primitive object={door} name="front-door-model" position={[DOOR_MODEL_SHIFT_X, FLOOR_Y, DOOR_Z]} />
      {/* A deep stone lintel and step over the threshold */}
      <mesh position={[0, OPENING_TOP + 0.1, 0.07]} material={brick} castShadow>
        <boxGeometry args={[OPENING_W + 0.5, 0.2, 0.16]} />
      </mesh>

      {/* Sconces either side of the door */}
      {[sconceLeft, sconceRight].map((model, i) => {
        const x = (i === 0 ? -1 : 1) * SCONCE_X;
        return (
          <group key={i} position={[x, SCONCE_Y, 0]}>
            <primitive object={model} />
            <pointLight
              ref={(l) => {
                sconceLightRefs.current[i] = l;
              }}
              color={WARM_LIGHT}
              intensity={SCONCE_INTENSITY}
              distance={6}
              decay={2}
              position={[0, 0.2, 0.32]}
            />
          </group>
        );
      })}

      {/* The hall behind the door: dim and warm, seen only once the door opens */}
      <group name="entrance-hall" position={[0, 0, -WALL_T]}>
        <pointLight
          ref={hallLightRef}
          color={WARM_LIGHT}
          intensity={HALL_LIGHT_INTENSITY * openFraction(startAngle)}
          distance={8}
          decay={2}
          position={[0.3, 2.4, -2.2]}
        />
        <mesh rotation={[-HALF_PI, 0, 0]} position={[0, FLOOR_Y, -HALL_D / 2]} material={hallFloor} receiveShadow>
          <planeGeometry args={[HALL_W, HALL_D]} />
        </mesh>
        <mesh position={[0, HALL_H / 2, -HALL_D]} material={hallBack} receiveShadow>
          <planeGeometry args={[HALL_W, HALL_H]} />
        </mesh>
        <mesh rotation={[0, HALF_PI, 0]} position={[-HALL_W / 2, HALL_H / 2, -HALL_D / 2]} material={hallWall} receiveShadow>
          <planeGeometry args={[HALL_D, HALL_H]} />
        </mesh>
        <mesh rotation={[0, -HALF_PI, 0]} position={[HALL_W / 2, HALL_H / 2, -HALL_D / 2]} material={hallWall} receiveShadow>
          <planeGeometry args={[HALL_D, HALL_H]} />
        </mesh>
        <mesh rotation={[HALF_PI, 0, 0]} position={[0, HALL_H, -HALL_D / 2]} material={plaster}>
          <planeGeometry args={[HALL_W, HALL_D]} />
        </mesh>
      </group>

      {/* ── Porch: a flagstone slab at threshold height and one step down ── */}
      <mesh name="porch" position={[0, FLOOR_Y / 2, 0.6]} material={porchStone} receiveShadow castShadow>
        <boxGeometry args={[3.4, FLOOR_Y, 1.2]} />
      </mesh>
      <mesh name="porch-step" position={[0, 0.075, 1.4]} material={porchStone} receiveShadow castShadow>
        <boxGeometry args={[2.6, 0.15, 0.4]} />
      </mesh>
    </group>
  );
}

/** Where the moon hangs: behind the gable, a little left, so the house stands dark against its glow. */
const MOON_SKY_POSITION: [number, number, number] = [-4, 7.5, -34];
const MOON_SKY_SIZE: [number, number] = [90, 46];

const MOON_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The moon as light in the sky, not a flat disc: a small soft core (most of
 * it behind the roof), a wide halo and drifting cloud haze that thins and
 * thickens over it. All soft gradients, so nothing ever ends in a hard edge
 * where the roof, the screen edge or the HUD band crosses it.
 */
const MOON_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uTime;
  uniform vec2 uSize;
  varying vec2 vUv;
  float mHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float mNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), u.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float mFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * mNoise(p); p *= 2.1; a *= 0.5; }
    return v;
  }
  void main() {
    // Metres from the moon's centre on the sky plane.
    vec2 p = (vUv - 0.5) * uSize;
    float d = length(p);
    float core = smoothstep(2.6, 1.9, d);
    float halo = exp(-d * d / 60.0) * 0.55 + exp(-d * d / 600.0) * 0.18;
    float clouds = mFbm(p * 0.09 + vec2(uTime * 0.01, 0.0));
    float veil = mix(0.45, 1.0, smoothstep(0.35, 0.75, clouds));
    // Fade the whole plane out towards its edges, so it never shows a border.
    vec2 e = abs(vUv - 0.5) * 2.0;
    float edge = (1.0 - smoothstep(0.6, 1.0, e.x)) * (1.0 - smoothstep(0.5, 1.0, e.y));
    vec3 c = uColour * (core * 1.6 * mix(0.6, 1.0, veil) + halo * veil) * edge;
    gl_FragColor = vec4(c, 1.0);
  }
`;

function MoonHaze({ reducedMotion }: { reducedMotion: boolean }) {
  const meshRef = useRef<Mesh>(null);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: MOON_VERTEX,
        fragmentShader: MOON_FRAGMENT,
        uniforms: {
          uColour: { value: new Color(MOON_COLOUR) },
          uTime: { value: 0 },
          uSize: { value: new Vector2(...MOON_SKY_SIZE) },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, delta) => {
    const m = meshRef.current?.material;
    if (!reducedMotion && m instanceof ShaderMaterial) m.uniforms.uTime.value += Math.min(0.1, Math.max(0, delta));
  });
  return (
    <mesh ref={meshRef} name="moon" position={MOON_SKY_POSITION} material={material} renderOrder={-1} raycast={() => undefined}>
      <planeGeometry args={MOON_SKY_SIZE} />
    </mesh>
  );
}

/** A dark ground-floor window: oak frame, cross bars, sill and black glass that catches a faint reflection. */
function FacadeWindow({ x, trim }: { x: number; trim: MeshStandardMaterial }) {
  const frame = 0.1;
  return (
    <group position={[x, WINDOW_Y, 0]}>
      <mesh position={[0, 0, 0.012]}>
        <planeGeometry args={[WINDOW_W, WINDOW_H]} />
        <meshStandardMaterial color="#05060a" roughness={0.12} metalness={0.9} envMapIntensity={2.5} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={`v${side}`} position={[side * (WINDOW_W / 2 + frame / 2), 0, 0.05]} material={trim} castShadow>
          <boxGeometry args={[frame, WINDOW_H + frame * 2, 0.1]} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh key={`h${side}`} position={[0, side * (WINDOW_H / 2 + frame / 2), 0.05]} material={trim} castShadow>
          <boxGeometry args={[WINDOW_W, frame, 0.1]} />
        </mesh>
      ))}
      <mesh position={[0, 0, 0.035]} material={trim}>
        <boxGeometry args={[0.05, WINDOW_H, 0.04]} />
      </mesh>
      <mesh position={[0, 0.12, 0.035]} material={trim}>
        <boxGeometry args={[WINDOW_W, 0.05, 0.04]} />
      </mesh>
      <mesh position={[0, -WINDOW_H / 2 - frame - 0.03, 0.09]} material={trim} castShadow>
        <boxGeometry args={[WINDOW_W + 0.3, 0.07, 0.2]} />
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
        <cylinderGeometry args={[0.09, 0.2, 4.2, 7]} />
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
