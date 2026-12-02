"use client";

// Encounter: one room's Boss_Ghost encounter in the 3D scene (Requirements
// 14.1, 14.4–14.7, 20.5, 22.1, 22.2, 22.5). Rendered by the Scene inside the
// RoomShell's ghost-slot group (origin = ROOM_LAYOUT.ghostSpot, floor level).
//
// - "rising": a local point light near the ghost runs the flickerSchedule
//   (empty under reduced scares, so no flicker), and the Ghost rises / fades in.
// - "choosing": clickable plaques in front of the ghost offer the same choices
//   as the HUD (encounterMenu). Picking one calls `dispatch` with the same
//   action the HUD sends; GameRoot plays the outro before the reducer sees it.
// - "dissolving" / "attaching": no plaques; the light fades with the ghost.
//
// The "Banish it" → rewrites sub-menu state lives in ChoiceMenu, which is only
// mounted while choosing, so it resets whenever the phase leaves "choosing".
//
// Disposal: geometry and materials are JSX (R3F disposes them). Each plaque's
// CanvasTexture is made in useMemo and disposed in an effect cleanup.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type FC } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, LinearFilter, SRGBColorSpace, type PointLight } from "three";
import type { Finding } from "@/lib/types";
import { DARK_THEME } from "@/lib/theme";
import { flickerSchedule } from "@/game/logic/flicker";
import type { RoomCostumeContext } from "@/game/rooms/costume";
import type { GameAction } from "@/game/state/actions";
import {
  encounterMenu,
  lightOnAt,
  type EncounterMenuEffect,
  type EncounterPhase,
} from "@/game/state/encounter";
import { interactionUserData } from "@/game/camera/aim";
import NoBloom from "@/game/effects/NoBloom";
import { resolveBodyFontStack } from "@/game/text/drawClause";
import { Ghost } from "@/game/ghost/Ghost";

export interface EncounterProps {
  boss: Finding;
  ctx: RoomCostumeContext;
  Feature: FC<RoomCostumeContext>;
  phase: EncounterPhase;
  phaseDurationSec: number;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
}

/** Ghost light, relative to the ghost slot: above and a little in front of the ghost. */
const LIGHT_POSITION: [number, number, number] = [0, 2.7, 1];
const LIGHT_DISTANCE = 7;
/** Light intensity: a base plus a share per unit of severityGlow. */
const LIGHT_BASE = 3;
const LIGHT_PER_GLOW = 3;
/** Share of the light left during a flicker "off" step (a dip, not a blackout). */
const FLICKER_DIM = 0.05;
const MAX_DELTA_SEC = 0.1;

/** Choice plaques, relative to the ghost slot: in front of the ghost, facing the entrance (+z). */
const MENU_Y = 0.8;
const MENU_Z = 1.3;
const PLAQUE_WIDTH = 0.8;
const PLAQUE_HEIGHT = 0.3;
const PLAQUE_SPACING = 0.9;
const PLAQUE_PX_PER_METRE = 640;
const PLAQUE_HOVER_SCALE = 1.08;
const PLAQUE_EMISSIVE = 0.75;
const PLAQUE_EMISSIVE_HOVER = 1;

/** x of plaque `i` of `n`: the two main choices sit at ±0.9; longer lists are centred rows. */
function plaqueX(i: number, n: number): number {
  if (n === 2) return i === 0 ? -0.9 : 0.9;
  return (i - (n - 1) / 2) * PLAQUE_SPACING;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

export function Encounter({ boss, ctx, Feature, phase, phaseDurationSec, dispatch }: EncounterProps) {
  const lightRef = useRef<PointLight>(null);
  const anim = useRef({ phase, t: 0 });

  useFrame((_, delta) => {
    const light = lightRef.current;
    if (!light) return;
    const a = anim.current;
    if (a.phase !== phase) {
      a.phase = phase;
      a.t = 0;
    } else {
      a.t += Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    }

    let intensity = LIGHT_BASE + LIGHT_PER_GLOW * ctx.glow;
    if (phase === "rising") {
      // Read reducedScares every frame: turning it on mid-flicker stops the flicker at once.
      if (!lightOnAt(flickerSchedule({ reducedScares: ctx.reducedScares }), a.t)) intensity *= FLICKER_DIM;
    } else if (phase === "dissolving" || phase === "attaching") {
      intensity *= 1 - clamp01(phaseDurationSec > 0 ? a.t / phaseDurationSec : 1);
    }
    light.intensity = intensity;
  });

  return (
    <group name="encounter">
      <pointLight
        ref={lightRef}
        color={ctx.colour}
        intensity={0}
        distance={LIGHT_DISTANCE}
        decay={2}
        position={LIGHT_POSITION}
      />
      <Ghost ctx={ctx} Feature={Feature} phase={phase} phaseDurationSec={phaseDurationSec} />
      {phase === "choosing" && <ChoiceMenu boss={boss} colour={ctx.colour} dispatch={dispatch} />}
    </group>
  );
}

function ChoiceMenu({
  boss,
  colour,
  dispatch,
}: {
  boss: Finding;
  colour: string;
  dispatch: Dispatch<GameAction>;
}) {
  const [rewritesOpen, setRewritesOpen] = useState(false);
  const items = encounterMenu(boss.rewrites.length, rewritesOpen);

  const select = (effect: EncounterMenuEffect) => {
    if (effect.kind === "open-rewrites") setRewritesOpen(true);
    else if (effect.kind === "back") setRewritesOpen(false);
    else dispatch(effect.action);
  };

  return (
    <group name="encounter-choices" position={[0, MENU_Y, MENU_Z]}>
      {items.map((item, i) => (
        <ChoicePlaque
          key={`${rewritesOpen ? "rewrites" : "main"}-${item.label}`}
          label={item.label}
          colour={colour}
          position={[plaqueX(i, items.length), 0, 0]}
          onSelect={() => select(item.effect)}
        />
      ))}
    </group>
  );
}

interface LabelTexture {
  texture: CanvasTexture;
  paint(label: string, colour: string): void;
  dispose(): void;
}

function createLabelTexture(pxW: number, pxH: number): LabelTexture {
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
    paint(label, colour) {
      if (!g) return; // No 2D context: blank plaque; the HUD still has the button.
      const border = Math.max(3, Math.round(pxH * 0.05));
      g.clearRect(0, 0, pxW, pxH);
      g.fillStyle = DARK_THEME.surface;
      g.fillRect(0, 0, pxW, pxH);
      g.strokeStyle = colour;
      g.lineWidth = border;
      g.strokeRect(border, border, pxW - border * 2, pxH - border * 2);
      const size = Math.round(pxH * 0.42);
      g.font = `600 ${size}px ${resolveBodyFontStack()}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = DARK_THEME.text;
      g.shadowColor = colour;
      g.shadowBlur = size * 0.35;
      g.fillText(label, pxW / 2, pxH / 2, pxW - border * 6);
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}

function ChoicePlaque({
  label,
  colour,
  position,
  onSelect,
}: {
  label: string;
  colour: string;
  position: [number, number, number];
  onSelect: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const cursorSetRef = useRef(false);
  const invalidate = useThree((s) => s.invalidate);

  const pxW = Math.round(PLAQUE_WIDTH * PLAQUE_PX_PER_METRE);
  const pxH = Math.round(PLAQUE_HEIGHT * PLAQUE_PX_PER_METRE);
  const label3d = useMemo(() => createLabelTexture(pxW, pxH), [pxW, pxH]);

  // Dispose the texture when it is replaced or the plaque unmounts.
  useEffect(() => () => label3d.dispose(), [label3d]);

  // Paint now, then again once the page fonts have loaded.
  useLayoutEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      label3d.paint(label, colour);
      invalidate();
    };
    paint();
    document.fonts?.ready.then(paint, () => undefined);
    return () => {
      alive = false;
    };
  }, [label3d, label, colour, invalidate]);

  // Restore the cursor if the plaque disappears while hovered (e.g. after a click).
  useEffect(() => {
    const cursorSet = cursorSetRef;
    return () => {
      if (cursorSet.current) document.body.style.cursor = "";
    };
  }, []);

  const setPointer = (on: boolean) => {
    cursorSetRef.current = on;
    document.body.style.cursor = on ? "pointer" : "";
  };

  // Kept out of the bloom, so the glowing label stays crisp (see NoBloom).
  return (
    <NoBloom>
      <mesh
        name={`encounter-choice-${label}`}
        // The crosshair prompt and the E key (Requirement 31.6), same as the click.
        userData={interactionUserData({ prompt: label, activate: onSelect })}
        position={position}
        scale={hovered ? PLAQUE_HOVER_SCALE : 1}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(true);
          setPointer(true);
        }}
        onPointerOut={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(false);
          setPointer(false);
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <planeGeometry args={[PLAQUE_WIDTH, PLAQUE_HEIGHT]} />
        <meshStandardMaterial
          color="#000000"
          map={label3d.texture}
          emissiveMap={label3d.texture}
          emissive="#ffffff"
          emissiveIntensity={hovered ? PLAQUE_EMISSIVE_HOVER : PLAQUE_EMISSIVE}
          toneMapped={false}
          roughness={1}
          metalness={0}
        />
      </mesh>
    </NoBloom>
  );
}

export default Encounter;
