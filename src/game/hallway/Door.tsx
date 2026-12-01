"use client";

// Door: one room's door in the Hallway (Requirements 8.1, 8.3, 8.4, 13.3,
// 13.4, 20.5, 20.6, 22.4).
//
// Local frame: origin on the floor at the bottom centre of the doorway, on the
// wall surface; +y up; +z points out of the wall into the corridor. The
// Hallway places and turns each door (hallwayPlaces.ts).
//
// Two states:
// - Open (room not visited): the leaf stands ajar, and a panel in the
//   Monster_Colour behind it glows through the gap and around the leaf's edges
//   like light leaking from the room. A small point light in the same colour
//   spills onto the floor and walls in front of it. Glow strength is the boss's
//   Severity_Glow; a Killer pulses at KILLER_PULSE_HZ unless reduced motion is
//   on. Hovering brightens the glow and shows a pointer cursor; clicking sends
//   { type: "enter-room", roomIndex } through the shared dispatcher, the same
//   action as the HUD's "Enter the … room" button (Requirement 6.2).
// - Closed (room finished or skipped): the leaf is shut, nothing glows, there
//   is no light and no pointer handlers, so it cannot be clicked.
//
// The plaque above the door shows the monster icon and name as text, so the
// colour is never the only cue (Requirement 20.6). It is a CanvasTexture drawn
// with the page font and the system emoji font (no font downloads), made in
// useMemo and disposed in an effect cleanup. Everything else is declarative
// JSX, so R3F disposes it when the Hallway unmounts.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, LinearFilter, SRGBColorSpace, type MeshStandardMaterial, type PointLight } from "three";
import { monsterDisplay } from "@/lib/monsters";
import { DARK_THEME, type HexColour } from "@/lib/theme";
import type { RoomMonsterType, Severity } from "@/lib/types";
import NoBloom from "@/game/effects/NoBloom";
import { isPulsing, KILLER_PULSE_HZ, severityGlow } from "@/game/logic/severityGlow";
import type { GameAction } from "@/game/state/actions";
import { EMOJI_FONT_STACK, resolveBodyFontStack } from "@/game/text/drawClause";
import {
  DOOR_FRAME_THICKNESS,
  DOOR_LEAF_HEIGHT,
  DOOR_LEAF_WIDTH,
  DOOR_PLAQUE_HEIGHT,
  DOOR_PLAQUE_WIDTH,
  DOOR_PLAQUE_Y,
} from "@/game/hallway/hallwayPlaces";

export interface DoorProps {
  roomIndex: number;
  monsterType: RoomMonsterType;
  /** Severity of the room's boss finding: sets the glow. */
  severity: Severity;
  /** True while the room is not visited (glowing, ajar, clickable); false once finished or skipped. */
  open: boolean;
  /** Which local x edge carries the hinge (+1 = local +x). */
  hingeSide: 1 | -1;
  position: [number, number, number];
  rotation: [number, number, number];
  /** prefers-reduced-motion: the Killer glow stays steady. */
  reducedMotion: boolean;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
}

const LEAF_THICKNESS = 0.05;
/** The leaf hangs just in front of the glow panel. */
const LEAF_Z = 0.04;
/** How far an unvisited door stands ajar, in radians (about 13°). */
const AJAR_ANGLE = 0.22;
const FRAME_DEPTH = 0.12;
/** The glow panel is a little larger than the leaf, so its edges glow around it. */
const PANEL_MARGIN = 0.05;
const PANEL_Z = 0.006;

/** Emissive strength per unit of severityGlow. */
const PANEL_EMISSIVE_PER_GLOW = 1.6;
const LEAF_EMISSIVE_PER_GLOW = 0.06;
/** Hover: the leaf itself lights up in the monster colour, per unit of severityGlow. */
const LEAF_EMISSIVE_HOVER_PER_GLOW = 0.3;
/** Spill light: candela per unit of severityGlow, plus a base. */
const LIGHT_BASE = 1.2;
const LIGHT_PER_GLOW = 1.8;
const LIGHT_DISTANCE = 4.5;
const LIGHT_POSITION: [number, number, number] = [0, 1.0, 0.8];
/** Killer pulse depth: the glow swings ±35 % (same as the Boss_Ghost). */
const PULSE_DEPTH = 0.35;
/** Hover: the glow brightens by this factor. */
const HOVER_BOOST = 1.6;
const MAX_DELTA_SEC = 0.1;

/** Lighter than the walls' shadows, so a shut, unlit door still shows its outline in the dark. */
const WOOD_COLOUR = "#4e3226";
const FRAME_COLOUR = "#35261e";
const BRASS = "#8a6d34";
const PLAQUE_BACKGROUND = "#120e18";
const UNLIT_INK = "#5a5363";

const PLAQUE_PX_PER_METRE = 600;
const PLAQUE_EMISSIVE_LIT = 0.9;
const PLAQUE_EMISSIVE_UNLIT = 0.35;

/** Hit area in front of the door (also covers the ajar leaf), so the whole doorway is one target. */
const HIT_Z = 0.32;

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
  const colour = DARK_THEME.monsters[monsterType];
  const glow = severityGlow(severity);
  const pulsing = isPulsing(severity) && !reducedMotion;

  const panelRef = useRef<MeshStandardMaterial>(null);
  const leafRef = useRef<MeshStandardMaterial>(null);
  const lightRef = useRef<PointLight>(null);
  const hoveredRef = useRef(false);
  const timeRef = useRef(0);
  const [hovered, setHovered] = useState(false);
  const cursorSetRef = useRef(false);

  useFrame((_, delta) => {
    timeRef.current += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    const pulse = pulsing ? 1 + PULSE_DEPTH * Math.sin(timeRef.current * Math.PI * 2 * KILLER_PULSE_HZ) : 1;
    const boost = open && hoveredRef.current ? HOVER_BOOST : 1;
    const k = open ? glow * pulse * boost : 0;
    if (panelRef.current) panelRef.current.emissiveIntensity = PANEL_EMISSIVE_PER_GLOW * k;
    if (leafRef.current) {
      leafRef.current.emissiveIntensity = (boost > 1 ? LEAF_EMISSIVE_HOVER_PER_GLOW : LEAF_EMISSIVE_PER_GLOW) * k;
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
  const jambX = DOOR_LEAF_WIDTH / 2 + DOOR_FRAME_THICKNESS / 2;

  const handlers = open
    ? {
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          hoveredRef.current = true;
          setHovered(true);
          setPointer(true);
        },
        onPointerOut: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          hoveredRef.current = false;
          setHovered(false);
          setPointer(false);
        },
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          dispatch({ type: "enter-room", roomIndex });
        },
      }
    : {};

  return (
    <group
      name={`hallway-door-${monsterType}`}
      userData={{ roomIndex, open }}
      position={position}
      rotation={rotation}
    >
      {/* Frame: two jambs and a header */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * jambX, outerHeight / 2, FRAME_DEPTH / 2]}>
          <boxGeometry args={[DOOR_FRAME_THICKNESS, outerHeight, FRAME_DEPTH]} />
          <meshStandardMaterial color={FRAME_COLOUR} roughness={0.85} metalness={0} />
        </mesh>
      ))}
      <mesh position={[0, DOOR_LEAF_HEIGHT + DOOR_FRAME_THICKNESS / 2, FRAME_DEPTH / 2]}>
        <boxGeometry args={[DOOR_LEAF_WIDTH + DOOR_FRAME_THICKNESS * 2, DOOR_FRAME_THICKNESS, FRAME_DEPTH]} />
        <meshStandardMaterial color={FRAME_COLOUR} roughness={0.85} metalness={0} />
      </mesh>

      {/* The room's light behind the leaf, seen through the gap and around the edges */}
      <mesh name="door-glow" position={[0, DOOR_LEAF_HEIGHT / 2, PANEL_Z]} visible={open}>
        <planeGeometry args={[DOOR_LEAF_WIDTH + PANEL_MARGIN, DOOR_LEAF_HEIGHT + PANEL_MARGIN / 2]} />
        <meshStandardMaterial
          ref={panelRef}
          color="#000000"
          emissive={colour}
          emissiveIntensity={0}
          toneMapped={false}
          roughness={1}
          metalness={0}
        />
      </mesh>

      {/* The leaf, hinged on its far edge; ajar towards the corridor while the room waits */}
      <group position={[hingeSide * (DOOR_LEAF_WIDTH / 2), 0, LEAF_Z]} rotation={[0, leafAngle, 0]}>
        <group position={[-hingeSide * (DOOR_LEAF_WIDTH / 2), 0, 0]}>
          <mesh name="door-leaf" position={[0, DOOR_LEAF_HEIGHT / 2, 0]}>
            <boxGeometry args={[DOOR_LEAF_WIDTH - 0.02, DOOR_LEAF_HEIGHT - 0.02, LEAF_THICKNESS]} />
            <meshStandardMaterial
              ref={leafRef}
              color={WOOD_COLOUR}
              emissive={colour}
              emissiveIntensity={0}
              roughness={0.8}
              metalness={0}
            />
          </mesh>
          {/* Two sunken panels on the face */}
          {[0.6, 1.55].map((y) => (
            <mesh key={y} position={[0, y, LEAF_THICKNESS / 2 + 0.008]}>
              <boxGeometry args={[DOOR_LEAF_WIDTH * 0.62, y < 1 ? 0.7 : 0.85, 0.016]} />
              <meshStandardMaterial color={FRAME_COLOUR} roughness={0.85} metalness={0} />
            </mesh>
          ))}
          {/* Handle, on the opening edge */}
          <mesh position={[-hingeSide * (DOOR_LEAF_WIDTH / 2 - 0.12), 1.0, LEAF_THICKNESS / 2 + 0.035]}>
            <sphereGeometry args={[0.04, 10, 8]} />
            <meshStandardMaterial color={BRASS} roughness={0.45} metalness={0.7} />
          </mesh>
        </group>
      </group>

      {/* Name plaque: icon + monster name, so colour is never the only cue */}
      <DoorPlaque icon={display.icon} name={display.name} colour={colour} lit={open} hovered={hovered} />

      {open && (
        <pointLight
          ref={lightRef}
          color={colour}
          intensity={0}
          distance={LIGHT_DISTANCE}
          decay={2}
          position={LIGHT_POSITION}
        />
      )}

      {/* One invisible click target over the whole doorway (only while the room waits) */}
      {open && (
        <mesh name="door-hit" position={[0, outerHeight / 2, HIT_Z]} {...handlers}>
          <planeGeometry args={[DOOR_LEAF_WIDTH + DOOR_FRAME_THICKNESS * 2, outerHeight]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

interface PlaqueTexture {
  texture: CanvasTexture;
  paint(icon: string, name: string, colour: HexColour, lit: boolean): void;
  dispose(): void;
}

function createPlaqueTexture(pxW: number, pxH: number): PlaqueTexture {
  const canvas = document.createElement("canvas");
  canvas.width = pxW;
  canvas.height = pxH;
  const g = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  return {
    texture,
    paint(icon, name, colour, lit) {
      if (!g) return; // No 2D context: a blank plaque; the HUD button still names the room.
      const border = Math.max(3, Math.round(pxH * 0.06));
      const ink = lit ? DARK_THEME.text : UNLIT_INK;
      const edge = lit ? colour : UNLIT_INK;
      g.clearRect(0, 0, pxW, pxH);
      g.fillStyle = PLAQUE_BACKGROUND;
      g.fillRect(0, 0, pxW, pxH);
      g.strokeStyle = edge;
      g.lineWidth = border;
      g.strokeRect(border, border, pxW - border * 2, pxH - border * 2);

      const size = Math.round(pxH * 0.52);
      const body = resolveBodyFontStack();
      g.textBaseline = "middle";
      g.textAlign = "left";
      g.font = `600 ${size}px ${body}`;
      const nameW = g.measureText(name).width;
      g.font = `${size}px ${EMOJI_FONT_STACK}`;
      const iconW = g.measureText(icon).width;
      const gap = size * 0.35;
      const start = Math.max(border * 2, (pxW - (iconW + gap + nameW)) / 2);
      const y = pxH / 2 + size * 0.04;

      // The emoji keeps its own colours; dim it on an unlit door.
      g.globalAlpha = lit ? 1 : 0.35;
      g.fillText(icon, start, y);
      g.globalAlpha = 1;

      g.font = `600 ${size}px ${body}`;
      g.fillStyle = ink;
      g.shadowColor = lit ? colour : "transparent";
      g.shadowBlur = lit ? size * 0.35 : 0;
      g.fillText(name, start + iconW + gap, y, pxW - (start + iconW + gap) - border * 2);
      g.shadowBlur = 0;
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}

function DoorPlaque({
  icon,
  name,
  colour,
  lit,
  hovered,
}: {
  icon: string;
  name: string;
  colour: HexColour;
  lit: boolean;
  hovered: boolean;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const pxW = Math.round(DOOR_PLAQUE_WIDTH * PLAQUE_PX_PER_METRE);
  const pxH = Math.round(DOOR_PLAQUE_HEIGHT * PLAQUE_PX_PER_METRE);
  const plaque = useMemo(() => createPlaqueTexture(pxW, pxH), [pxW, pxH]);

  // Dispose the texture when it is replaced or the door unmounts.
  useEffect(() => () => plaque.dispose(), [plaque]);

  // Paint now, then again once the page fonts have loaded.
  useLayoutEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      plaque.paint(icon, name, colour, lit);
      invalidate();
    };
    paint();
    document.fonts?.ready.then(paint, () => undefined);
    return () => {
      alive = false;
    };
  }, [plaque, icon, name, colour, lit, invalidate]);

  const emissive = lit ? PLAQUE_EMISSIVE_LIT * (hovered ? 1.25 : 1) : PLAQUE_EMISSIVE_UNLIT;

  // Kept out of the bloom, so the room name stays crisp (see NoBloom). The
  // glow panel behind the leaf does bloom.
  return (
    <NoBloom>
      <mesh name="door-plaque" position={[0, DOOR_PLAQUE_Y, FRAME_DEPTH / 2]}>
        <planeGeometry args={[DOOR_PLAQUE_WIDTH, DOOR_PLAQUE_HEIGHT]} />
        <meshStandardMaterial
          color="#000000"
          map={plaque.texture}
          emissiveMap={plaque.texture}
          emissive="#ffffff"
          emissiveIntensity={emissive}
          toneMapped={false}
          roughness={1}
          metalness={0}
        />
      </mesh>
    </NoBloom>
  );
}
