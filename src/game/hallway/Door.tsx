"use client";

// Door: one room's door in the Hallway (Requirements 8.1, 8.3, 8.4, 13.3,
// 13.4, 20.5, 20.6, 22.4), built as a heavy, dark, real door.
//
// Local frame: origin on the floor at the bottom centre of the doorway, on the
// wall surface; +y up; +z points out of the wall into the corridor. The
// Hallway places and turns each door (hallwayPlaces.ts).
//
// Look (no emojis, no neon outline, no glowing panel):
// - A heavy frame and a four-panel leaf in dark oak (the CC0 dark_wooden_planks
//   PBR set), iron hinges and a tarnished brass knob.
// - An engraved, tarnished brass nameplate above the frame: VAMPIRE WING,
//   ZOMBIE CELLAR, … (DOOR_NAMEPLATES). It is lit metal, so it reads under
//   the flashlight; the name is a text cue besides the colour (Requirement 20.6).
// - Behind the leaf: a pitch-dark void.
//
// Two states:
// - Open (room not visited): the leaf stands ajar on the void. Faint,
//   low-intensity light in the Monster_Colour (pulled towards grey, eerieTint)
//   leaks out: a thin sliver in the gap, low floor mist and a weak spill
//   light. Their strength follows the boss's Severity_Glow; a Killer pulses
//   gently at KILLER_PULSE_HZ unless reduced motion is on (the mist's drift
//   stops then too). Hovering stirs the mist a little and shows a pointer
//   cursor; clicking sends { type: "enter-room", roomIndex } through the
//   shared dispatcher, the same action as the HUD's "Enter the … room" button
//   (Requirement 6.2). The crosshair prompt is "Enter the … room" (E).
// - Closed (room finished or skipped): the leaf is shut, nothing leaks, there
//   is no light and no pointer handlers, so it cannot be clicked.
//
// GPU objects: the PBR materials come from usePbrMaterial (disposed with the
// door), the mist materials and the nameplate's CanvasTexture are made here
// and disposed in effect cleanups. Geometry is declarative JSX, so R3F
// disposes it when the Hallway unmounts.

import { useEffect, useLayoutEffect, useMemo, useRef, type Dispatch } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, LinearFilter, SRGBColorSpace, ShaderMaterial, type Mesh, type PointLight } from "three";
import { monsterDisplay } from "@/lib/monsters";
import { DARK_THEME } from "@/lib/theme";
import type { RoomMonsterType, Severity } from "@/lib/types";
import { interactionUserData } from "@/game/camera/aim";
import { usePbrMaterial } from "@/game/effects/manorAssets";
import NoBloom from "@/game/effects/NoBloom";
import { isPulsing, KILLER_PULSE_HZ, severityGlow } from "@/game/logic/severityGlow";
import type { GameAction } from "@/game/state/actions";
import { createDoorCrack, createDoorMist, eerieTint } from "@/game/hallway/doorMist";
import {
  DOOR_FRAME_THICKNESS,
  DOOR_LEAF_HEIGHT,
  DOOR_LEAF_WIDTH,
  DOOR_NAMEPLATES,
  DOOR_PLAQUE_HEIGHT,
  DOOR_PLAQUE_WIDTH,
  DOOR_PLAQUE_Y,
  NAMEPLATE_BRASS_DARK,
  NAMEPLATE_BRASS_LIGHT,
  NAMEPLATE_INK,
} from "@/game/hallway/hallwayPlaces";

export interface DoorProps {
  roomIndex: number;
  monsterType: RoomMonsterType;
  /** Severity of the room's boss finding: sets how strongly the light leaks. */
  severity: Severity;
  /** True while the room is not visited (ajar, leaking light, clickable); false once finished or skipped. */
  open: boolean;
  /** Which local x edge carries the hinge (+1 = local +x). */
  hingeSide: 1 | -1;
  position: [number, number, number];
  rotation: [number, number, number];
  /** prefers-reduced-motion: the Killer pulse and the mist drift stay still. */
  reducedMotion: boolean;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
}

const LEAF_THICKNESS = 0.055;
/** The closed leaf sits just in front of the void. */
const LEAF_Z = 0.045;
/** How far an unvisited door stands ajar, in radians (about 13°). */
const AJAR_ANGLE = 0.22;
const FRAME_DEPTH = 0.16;
const HEADER_HEIGHT = 0.2;
/** The void and the light sliver, just in front of the wall's wainscot and chair rail. */
const VOID_Z = 0.03;
const CRACK_Z = 0.034;
/** Width of the light sliver plane, from the opening edge inwards. */
const CRACK_WIDTH = 0.42;
/** Floor mist plane in front of the door. */
const MIST_WIDTH = 1.7;
const MIST_DEPTH = 1.3;

/** Leak strength per unit of severityGlow (Haunting 0.4, Curse 0.8, Killer 1.4). */
const CRACK_PER_GLOW = 0.38;
const MIST_PER_GLOW = 0.14;
/** Spill light: candela per unit of severityGlow, plus a base. */
const LIGHT_BASE = 0.1;
const LIGHT_PER_GLOW = 0.2;
const LIGHT_DISTANCE = 3.2;
/** Killer pulse depth: the leak swings ±30 %. */
const PULSE_DEPTH = 0.3;
/** Hover: the leak stirs a little brighter. */
const HOVER_BOOST = 1.35;
const MAX_DELTA_SEC = 0.1;

const OAK = "#8a7058";
const OAK_FRAME = "#705a48";
const IRON = "#2a2521";
const BRASS = "#7d6438";

const PLAQUE_PX_PER_METRE = 1100;
/** The plate is screwed to the wall (the wall surface is HALLWAY_WALL_INSET behind the door's origin). */
const PLAQUE_Z = -0.02;
const PLAQUE_CATCHLIGHT = 0.05;
/** Serif system fonts only: no font download, and they read as engraving. */
const ENGRAVING_FONT = 'Georgia, "Times New Roman", "Liberation Serif", serif';

/** Hit area in front of the door (also covers the ajar leaf), so the whole doorway is one target. */
const HIT_Z = 0.32;

const noRaycast = () => undefined;

export default function Door({
  roomIndex,
  monsterType,
  severity,
  open,
  hingeSide,
  position,
  rotation,
  reducedMotion,
  dispatch,
}: DoorProps) {
  const tint = eerieTint(DARK_THEME.monsters[monsterType]);
  const glow = severityGlow(severity);
  const pulsing = isPulsing(severity) && !reducedMotion;

  const oak = usePbrMaterial("dark_wooden_planks", [0.6, 1.3], { color: OAK, roughness: 0.9, normalScale: 0.9 });
  const frameWood = usePbrMaterial("dark_wooden_planks", [0.15, 1.4], { color: OAK_FRAME, roughness: 0.95 });

  // The opening edge, across the mist plane and across the sliver plane (0 … 1).
  const openingX = -hingeSide * (DOOR_LEAF_WIDTH / 2);
  const mist = useMemo(() => createDoorMist(tint, 0.5 + openingX / MIST_WIDTH), [tint, openingX]);
  const crack = useMemo(() => createDoorCrack(tint, hingeSide > 0 ? 0 : 1), [tint, hingeSide]);
  useEffect(
    () => () => {
      mist.dispose();
      crack.dispose();
    },
    [mist, crack],
  );

  const lightRef = useRef<PointLight>(null);
  const mistMeshRef = useRef<Mesh>(null);
  const crackMeshRef = useRef<Mesh>(null);
  const hoveredRef = useRef(false);
  const timeRef = useRef(0);
  const cursorSetRef = useRef(false);

  useFrame((_, delta) => {
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (!reducedMotion) timeRef.current += dt;
    const t = timeRef.current;
    const pulse = pulsing ? 1 + PULSE_DEPTH * Math.sin(t * Math.PI * 2 * KILLER_PULSE_HZ) : 1;
    const boost = open && hoveredRef.current ? HOVER_BOOST : 1;
    const k = open ? glow * pulse * boost : 0;
    for (const [mesh, perGlow] of [
      [mistMeshRef.current, MIST_PER_GLOW],
      [crackMeshRef.current, CRACK_PER_GLOW],
    ] as const) {
      const m = mesh?.material;
      if (!(m instanceof ShaderMaterial)) continue;
      m.uniforms.uStrength.value = perGlow * k;
      m.uniforms.uTime.value = t;
    }
    if (lightRef.current) lightRef.current.intensity = open ? (LIGHT_BASE + LIGHT_PER_GLOW * glow) * pulse * boost : 0;
  });

  const setPointer = (on: boolean) => {
    cursorSetRef.current = on;
    document.body.style.cursor = on ? "pointer" : "";
  };

  // A door that closes (or unmounts) while hovered gives the cursor back.
  useEffect(() => {
    if (open) return;
    hoveredRef.current = false;
    if (cursorSetRef.current) setPointer(false);
  }, [open]);
  useEffect(() => {
    const cursorSet = cursorSetRef;
    return () => {
      if (cursorSet.current) document.body.style.cursor = "";
    };
  }, []);

  const display = monsterDisplay(monsterType);
  const leafAngle = open ? hingeSide * AJAR_ANGLE : 0;
  const outerHeight = DOOR_LEAF_HEIGHT + DOOR_FRAME_THICKNESS;
  const jambW = DOOR_FRAME_THICKNESS + 0.04;
  const jambX = DOOR_LEAF_WIDTH / 2 + jambW / 2;
  const frameW = DOOR_LEAF_WIDTH + jambW * 2;

  const enter = () => dispatch({ type: "enter-room", roomIndex });
  const handlers = open
    ? {
        // The crosshair prompt and the E key (Requirement 31.6), same action as the click.
        userData: interactionUserData({ prompt: `Enter the ${display.name} room`, activate: enter }),
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          hoveredRef.current = true;
          setPointer(true);
        },
        onPointerOut: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          hoveredRef.current = false;
          setPointer(false);
        },
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          enter();
        },
      }
    : {};

  return (
    <group name={`hallway-door-${monsterType}`} userData={{ roomIndex, open }} position={position} rotation={rotation}>
      {/* Heavy frame: two jambs, a deep header and a small cornice */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * jambX, outerHeight / 2, FRAME_DEPTH / 2]} material={frameWood} castShadow receiveShadow>
          <boxGeometry args={[jambW, outerHeight, FRAME_DEPTH]} />
        </mesh>
      ))}
      <mesh position={[0, DOOR_LEAF_HEIGHT + HEADER_HEIGHT / 2, FRAME_DEPTH / 2]} material={frameWood} castShadow receiveShadow>
        <boxGeometry args={[frameW, HEADER_HEIGHT, FRAME_DEPTH]} />
      </mesh>
      <mesh position={[0, DOOR_LEAF_HEIGHT + HEADER_HEIGHT + 0.03, FRAME_DEPTH / 2 + 0.02]} material={frameWood} castShadow receiveShadow>
        <boxGeometry args={[frameW + 0.1, 0.06, FRAME_DEPTH + 0.04]} />
      </mesh>

      {/* The dark beyond the door */}
      <mesh name="door-void" position={[0, DOOR_LEAF_HEIGHT / 2, VOID_Z]} raycast={noRaycast}>
        <planeGeometry args={[DOOR_LEAF_WIDTH, DOOR_LEAF_HEIGHT]} />
        <meshBasicMaterial color="#000000" />
      </mesh>

      {/* The leaf, hinged on its far edge; ajar towards the corridor while the room waits */}
      <group position={[hingeSide * (DOOR_LEAF_WIDTH / 2), 0, LEAF_Z]} rotation={[0, leafAngle, 0]}>
        <group position={[-hingeSide * (DOOR_LEAF_WIDTH / 2), 0, 0]}>
          <mesh name="door-leaf" position={[0, DOOR_LEAF_HEIGHT / 2, 0]} material={oak} castShadow receiveShadow>
            <boxGeometry args={[DOOR_LEAF_WIDTH - 0.02, DOOR_LEAF_HEIGHT - 0.02, LEAF_THICKNESS]} />
          </mesh>
          {/* Four raised panels on the corridor face */}
          {[0.55, 1.5].map((y) =>
            [-1, 1].map((col) => (
              <mesh
                key={`${y}-${col}`}
                position={[col * 0.22, y, LEAF_THICKNESS / 2 + 0.01]}
                material={oak}
                castShadow
                receiveShadow
              >
                <boxGeometry args={[0.34, y < 1 ? 0.68 : 0.92, 0.02]} />
              </mesh>
            )),
          )}
          {/* Iron hinges on the hinge edge */}
          {[0.3, 1.1, 1.9].map((y) => (
            <mesh key={y} position={[hingeSide * (DOOR_LEAF_WIDTH / 2 - 0.05), y, LEAF_THICKNESS / 2 + 0.006]}>
              <boxGeometry args={[0.1, 0.12, 0.01]} />
              <meshStandardMaterial color={IRON} roughness={0.55} metalness={0.8} />
            </mesh>
          ))}
          {/* Tarnished brass knob and back plate, on the opening edge */}
          <group position={[-hingeSide * (DOOR_LEAF_WIDTH / 2 - 0.11), 1.0, LEAF_THICKNESS / 2]}>
            <mesh position={[0, 0, 0.006]}>
              <boxGeometry args={[0.06, 0.18, 0.012]} />
              <meshStandardMaterial color={BRASS} roughness={0.45} metalness={0.9} />
            </mesh>
            <mesh position={[0, 0.02, 0.045]} castShadow>
              <sphereGeometry args={[0.032, 16, 12]} />
              <meshStandardMaterial color={BRASS} roughness={0.32} metalness={0.95} />
            </mesh>
          </group>
        </group>
      </group>

      {/* Engraved brass nameplate: the room's name */}
      <Nameplate text={DOOR_NAMEPLATES[monsterType]} />

      {open && (
        <>
          {/* A sliver of the room's light in the gap, and low mist creeping out under the door */}
          <mesh
            ref={crackMeshRef}
            name="door-crack"
            position={[openingX + hingeSide * (CRACK_WIDTH / 2), DOOR_LEAF_HEIGHT / 2, CRACK_Z]}
            material={crack}
            raycast={noRaycast}
          >
            <planeGeometry args={[CRACK_WIDTH, DOOR_LEAF_HEIGHT]} />
          </mesh>
          <mesh
            ref={mistMeshRef}
            name="door-mist"
            position={[0, 0.012, VOID_Z + MIST_DEPTH / 2]}
            rotation={[-Math.PI / 2, 0, 0]}
            material={mist}
            raycast={noRaycast}
          >
            <planeGeometry args={[MIST_WIDTH, MIST_DEPTH]} />
          </mesh>
          <pointLight
            ref={lightRef}
            color={tint}
            intensity={0}
            distance={LIGHT_DISTANCE}
            decay={2}
            position={[openingX * 0.8, 0.35, 0.3]}
          />
          {/* One invisible click target over the whole doorway (only while the room waits) */}
          <mesh name="door-hit" position={[0, outerHeight / 2, HIT_Z]} {...handlers}>
            <planeGeometry args={[DOOR_LEAF_WIDTH + DOOR_FRAME_THICKNESS * 2, outerHeight]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** Mulberry32: deterministic scratches and tarnish, the same on every visit. */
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

/** Paints a tarnished brass plate with the name engraved in it. */
function paintNameplate(g: CanvasRenderingContext2D, w: number, h: number, text: string): void {
  const rand = seeded(text.length * 7919 + text.charCodeAt(0));
  g.clearRect(0, 0, w, h);
  // Brushed brass: a vertical sheen between the two checked stops.
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, NAMEPLATE_BRASS_LIGHT);
  base.addColorStop(0.55, NAMEPLATE_BRASS_DARK);
  base.addColorStop(1, NAMEPLATE_BRASS_LIGHT);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  // Fine horizontal brushing and a few scratches.
  for (let i = 0; i < 90; i++) {
    const y = rand() * h;
    g.strokeStyle = rand() < 0.5 ? "rgba(255, 240, 200, 0.06)" : "rgba(40, 28, 10, 0.07)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(rand() * w * 0.3, y);
    g.lineTo(w * (0.6 + rand() * 0.4), y + (rand() - 0.5) * 2);
    g.stroke();
  }
  // Tarnish: dark green-brown blotches, kept to the rim so the letters stay clear.
  for (let i = 0; i < 9; i++) {
    const nearLeft = rand() < 0.5;
    const x = nearLeft ? rand() * w * 0.14 : w - rand() * w * 0.14;
    const y = rand() * h;
    const r = h * (0.25 + rand() * 0.45);
    const spot = g.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, "rgba(38, 44, 26, 0.45)");
    spot.addColorStop(1, "rgba(38, 44, 26, 0)");
    g.fillStyle = spot;
    g.fillRect(0, 0, w, h);
  }
  // Bevelled edge: light top-left, dark bottom-right.
  const bevel = Math.max(3, Math.round(h * 0.06));
  g.lineWidth = bevel;
  g.strokeStyle = "rgba(255, 236, 190, 0.35)";
  g.strokeRect(bevel / 2, bevel / 2, w - bevel, h - bevel);
  g.strokeStyle = "rgba(30, 20, 8, 0.55)";
  g.beginPath();
  g.moveTo(w - bevel / 2, bevel / 2);
  g.lineTo(w - bevel / 2, h - bevel / 2);
  g.lineTo(bevel / 2, h - bevel / 2);
  g.stroke();
  // Screw heads at both ends.
  for (const x of [h * 0.42, w - h * 0.42]) {
    g.fillStyle = NAMEPLATE_INK;
    g.beginPath();
    g.arc(x, h / 2, h * 0.1, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(255, 236, 190, 0.4)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x - h * 0.07, h / 2);
    g.lineTo(x + h * 0.07, h / 2);
    g.stroke();
  }
  // Engraved letters: a light lower lip, then the dark cut.
  const size = Math.round(h * 0.46);
  g.font = `600 ${size}px ${ENGRAVING_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const withSpacing = g as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in withSpacing) withSpacing.letterSpacing = `${Math.round(size * 0.16)}px`;
  const maxW = w - h * 1.4;
  g.fillStyle = "rgba(255, 238, 196, 0.45)";
  g.fillText(text, w / 2 + 1, h / 2 + 2, maxW);
  g.fillStyle = NAMEPLATE_INK;
  g.fillText(text, w / 2, h / 2, maxW);
}

function Nameplate({ text }: { text: string }) {
  const invalidate = useThree((s) => s.invalidate);
  const pxW = Math.round(DOOR_PLAQUE_WIDTH * PLAQUE_PX_PER_METRE);
  const pxH = Math.round(DOOR_PLAQUE_HEIGHT * PLAQUE_PX_PER_METRE);
  const plate = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = pxW;
    canvas.height = pxH;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.anisotropy = 4;
    return {
      texture,
      /** Paints the plate and flags the texture for upload; false without a 2D context. */
      paint(name: string): boolean {
        const g = canvas.getContext("2d");
        if (!g) return false;
        paintNameplate(g, pxW, pxH, name);
        texture.needsUpdate = true;
        return true;
      },
    };
  }, [pxW, pxH]);

  // Dispose the texture when it is replaced or the door unmounts.
  useEffect(() => () => plate.texture.dispose(), [plate]);

  useLayoutEffect(() => {
    // No 2D context: a plain plate; the HUD button still names the room.
    if (plate.paint(text)) invalidate();
  }, [plate, text, invalidate]);

  // Lit metal, so it shows only where light falls on it. Kept out of the
  // bloom so a flashlight highlight never smears the letters.
  return (
    <NoBloom>
      <mesh name="door-plaque" position={[0, DOOR_PLAQUE_Y, PLAQUE_Z]} receiveShadow>
        <boxGeometry args={[DOOR_PLAQUE_WIDTH, DOOR_PLAQUE_HEIGHT, 0.008]} />
        {/* A whisper of emissive: the brass catches the corridor's faint light, so the
            name is just legible in the dark and clear under the flashlight. No glow. */}
        <meshStandardMaterial
          map={plate.texture}
          emissiveMap={plate.texture}
          emissive="#ffffff"
          emissiveIntensity={PLAQUE_CATCHLIGHT}
          color="#ffffff"
          roughness={0.42}
          metalness={0.55}
          envMapIntensity={1.6}
        />
      </mesh>
    </NoBloom>
  );
}
