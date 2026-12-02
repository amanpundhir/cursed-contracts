"use client";

// Encounter: one room's Boss_Ghost encounter in the 3D scene (Requirements
// 14.1, 14.4–14.7, 20.5, 22.1, 22.2, 22.5). Rendered by the Scene inside the
// RoomShell's ghost-slot group (origin = ROOM_LAYOUT.ghostSpot, floor level).
//
// - "rising": a dim local light near the wraith runs the flickerSchedule
//   (empty under reduced scares, so no flicker), and the wraith forms.
// - "choosing": clickable plaques offer the same choices as the HUD
//   (encounterMenu). Picking one calls `dispatch` with the same action the
//   HUD sends; GameRoot plays the outro before the reducer sees it.
// - "dissolving" / "attaching": no plaques; the light fades with the wraith.
//
// The plaques are dark weathered slate tablets with tarnished brass edges,
// hung in a column left of the wraith at eye level (ghost/encounterLayout.ts),
// so the bottom HUD band never hides them. Their labels stay readable in the
// dark (a faint self-light) and are kept out of the bloom (NoBloom,
// toneMapped={false} on the label). The column reflows for the rewrite list.
//
// The "Banish it" → rewrites sub-menu state is owned by GameRoot and shared
// with the HUD (`rewritesOpen` / `onRewritesOpenChange`), so opening or
// closing the rewrites in 3D or in the HUD changes both at once. GameRoot
// closes it whenever the room or the phase changes. Without those props
// (unit tests) ChoiceMenu keeps its own state; it is only mounted while
// choosing, so that state resets when the phase leaves "choosing".
//
// While the rewrites are open, each "Rewrite n" plaque is a larger slate
// (encounterLayout.ts, rewriteMenuSlots) with its title and a wrapped
// 2–3 line preview of boss.rewrites[n - 1]; "Back" stays small.
//
// Disposal: geometry and materials are JSX (R3F disposes them). Each plaque's
// CanvasTexture is made in useMemo and disposed in an effect cleanup.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type FC } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, LinearFilter, SRGBColorSpace, type PointLight } from "three";
import type { Finding } from "@/lib/types";
import { flickerSchedule } from "@/game/logic/flicker";
import type { RoomCostumeContext, Vec3 } from "@/game/rooms/costume";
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
import {
  PLAQUE_HEIGHT,
  PLAQUE_HOVER_SCALE,
  PLAQUE_INK,
  PLAQUE_SLATE_DARK,
  PLAQUE_SLATE_LIGHT,
  PLAQUE_WIDTH,
  plaqueCentre,
  rewriteMenuSlots,
} from "@/game/ghost/encounterLayout";
import { mutedColour } from "@/game/ghost/wraithMaterial";

export interface EncounterProps {
  boss: Finding;
  ctx: RoomCostumeContext;
  Feature: FC<RoomCostumeContext>;
  phase: EncounterPhase;
  phaseDurationSec: number;
  /** The same (GameRoot-wrapped) dispatcher the HUD uses. */
  dispatch: Dispatch<GameAction>;
  /** Shared "Banish it" sub-menu state from GameRoot (the HUD shows the same). Omitted: local state. */
  rewritesOpen?: boolean;
  /** Opens (true) or closes (false) the shared rewrites sub-menu. */
  onRewritesOpenChange?: (open: boolean) => void;
}

/** Wraith light, relative to the ghost slot: high and a little in front, so the veil and the chains catch it. */
const LIGHT_POSITION: [number, number, number] = [0.4, 3.0, 1.4];
const LIGHT_DISTANCE = 6;
/** Light intensity: a base plus a share per unit of severityGlow (dim: the wraith lives in the dark). */
const LIGHT_BASE = 0.8;
const LIGHT_PER_GLOW = 0.9;
/** Share of the light left during a flicker "off" step (a dip, not a blackout). */
const FLICKER_DIM = 0.05;
const MAX_DELTA_SEC = 0.1;

const PLAQUE_PX_PER_METRE = 760;
const PLAQUE_DEPTH = 0.035;
const BRASS_EDGE = 0.022;
const BRASS = "#7a6238";
/** The label's faint self-light, so it reads in the dark; a little more while hovered. */
const LABEL_LIGHT = 0.8;
const LABEL_LIGHT_HOVER = 1;

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

export function Encounter({
  boss,
  ctx,
  Feature,
  phase,
  phaseDurationSec,
  dispatch,
  rewritesOpen,
  onRewritesOpenChange,
}: EncounterProps) {
  const lightRef = useRef<PointLight>(null);
  const anim = useRef({ phase, t: 0 });
  const lightColour = useMemo(() => mutedColour(ctx.colour, 0.5), [ctx.colour]);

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
        color={lightColour}
        intensity={0}
        distance={LIGHT_DISTANCE}
        decay={2}
        position={LIGHT_POSITION}
      />
      <Ghost ctx={ctx} Feature={Feature} phase={phase} phaseDurationSec={phaseDurationSec} />
      {phase === "choosing" && (
        <ChoiceMenu
          boss={boss}
          ghostSpot={ctx.layout.ghostSpot}
          dispatch={dispatch}
          rewritesOpen={rewritesOpen}
          onRewritesOpenChange={onRewritesOpenChange}
        />
      )}
    </group>
  );
}

function ChoiceMenu({
  boss,
  ghostSpot,
  dispatch,
  rewritesOpen,
  onRewritesOpenChange,
}: {
  boss: Finding;
  ghostSpot: Vec3;
  dispatch: Dispatch<GameAction>;
  rewritesOpen?: boolean;
  onRewritesOpenChange?: (open: boolean) => void;
}) {
  // Controlled by GameRoot when it passes the shared state; local otherwise.
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = rewritesOpen !== undefined;
  const open = controlled ? rewritesOpen : localOpen;
  const setOpen = (next: boolean) => {
    if (!controlled) setLocalOpen(next);
    onRewritesOpenChange?.(next);
  };
  const items = encounterMenu(boss.rewrites.length, open);
  const slots = open ? rewriteMenuSlots(items.length - 1) : null;

  const select = (effect: EncounterMenuEffect) => {
    if (effect.kind === "open-rewrites") setOpen(true);
    else if (effect.kind === "back") setOpen(false);
    else dispatch(effect.action);
  };

  return (
    <group name="encounter-choices">
      {items.map((item, i) => {
        // The columns are in the room frame; this group sits at the ghost spot.
        const slot = slots?.[i];
        const [x, y, z] = slot ? slot.centre : plaqueCentre(i, items.length);
        const action = item.effect.kind === "action" ? item.effect.action : null;
        const preview = action?.type === "banish" ? boss.rewrites[action.rewriteNumber - 1] : undefined;
        return (
          <ChoicePlaque
            key={`${open ? "rewrites" : "main"}-${item.label}`}
            label={item.label}
            preview={preview}
            width={slot?.width ?? PLAQUE_WIDTH}
            height={slot?.height ?? PLAQUE_HEIGHT}
            position={[x - ghostSpot[0], y - ghostSpot[1], z - ghostSpot[2]]}
            onSelect={() => select(item.effect)}
          />
        );
      })}
    </group>
  );
}

interface LabelTexture {
  texture: CanvasTexture;
  paint(label: string, preview?: string): void;
  dispose(): void;
}

/** Most preview lines on a rewrite plaque; the last one ends in "…" when the text is longer. */
const PREVIEW_MAX_LINES = 3;

/** Word-wraps `text` to at most `maxLines` lines of `maxW` px, ending in "…" when cut. */
function wrapPreview(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";
  let i = 0;
  for (; i < words.length; i++) {
    const next = line === "" ? words[i] : `${line} ${words[i]}`;
    if (g.measureText(next).width <= maxW || line === "") {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line !== "") {
    lines.push(line);
    line = "";
    i = words.length;
  }
  if (i < words.length || line !== "") {
    // Cut: trim the last line until it fits with the ellipsis.
    let last = lines[lines.length - 1] ?? "";
    while (last.length > 0 && g.measureText(`${last}…`).width > maxW) last = last.slice(0, -1).trimEnd();
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

/** Mulberry32, so each slate's scratches are the same every visit. */
function seeded(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
    paint(label, preview) {
      if (!g) return; // No 2D context: blank plaque; the HUD still has the button.
      const rand = seeded(label.length * 131 + label.charCodeAt(0));
      g.clearRect(0, 0, pxW, pxH);
      // Weathered slate: a dark gradient, faint mottling and scratches.
      const slate = g.createLinearGradient(0, 0, pxW, pxH);
      slate.addColorStop(0, PLAQUE_SLATE_LIGHT);
      slate.addColorStop(1, PLAQUE_SLATE_DARK);
      g.fillStyle = slate;
      g.fillRect(0, 0, pxW, pxH);
      for (let i = 0; i < 26; i++) {
        const r = pxH * (0.1 + rand() * 0.4);
        const x = rand() * pxW;
        const y = rand() * pxH;
        const spot = g.createRadialGradient(x, y, 0, x, y, r);
        spot.addColorStop(0, rand() < 0.5 ? "rgba(0, 0, 0, 0.16)" : "rgba(255, 255, 255, 0.035)");
        spot.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = spot;
        g.fillRect(0, 0, pxW, pxH);
      }
      g.lineWidth = 1;
      for (let i = 0; i < 18; i++) {
        g.strokeStyle = "rgba(220, 215, 205, 0.06)";
        g.beginPath();
        const x = rand() * pxW;
        const y = rand() * pxH;
        g.moveTo(x, y);
        g.lineTo(x + (rand() - 0.5) * pxW * 0.3, y + (rand() - 0.5) * pxH * 0.4);
        g.stroke();
      }
      const fonts = resolveBodyFontStack();
      if (preview !== undefined) {
        // Rewrite plaque: the title top-left, a thin brass rule, then the
        // wrapped preview, all in the same pale bone ink (4.5:1 on the slate).
        const pad = pxH * 0.09;
        const titleSize = Math.round(pxH * 0.17);
        const bodySize = Math.round(pxH * 0.13);
        const maxW = pxW - pad * 2;
        g.textAlign = "left";
        g.textBaseline = "top";
        g.font = `600 ${titleSize}px ${fonts}`;
        g.fillStyle = "rgba(0, 0, 0, 0.6)";
        g.fillText(label, pad + 1, pad + 2, maxW);
        g.fillStyle = PLAQUE_INK;
        g.fillText(label, pad, pad, maxW);
        const ruleY = pad + titleSize * 1.25;
        g.strokeStyle = "rgba(160, 128, 72, 0.7)";
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(pad, ruleY);
        g.lineTo(pxW - pad, ruleY);
        g.stroke();
        g.font = `400 ${bodySize}px ${fonts}`;
        const lineH = bodySize * 1.28;
        wrapPreview(g, preview, maxW, PREVIEW_MAX_LINES).forEach((line, n) => {
          const y = ruleY + bodySize * 0.45 + n * lineH;
          g.fillStyle = "rgba(0, 0, 0, 0.55)";
          g.fillText(line, pad + 1, y + 1);
          g.fillStyle = PLAQUE_INK;
          g.fillText(line, pad, y);
        });
        texture.needsUpdate = true;
        return;
      }
      // The label, cut into the slate: a dark lower lip, then the pale bone fill.
      const size = Math.round(pxH * 0.44);
      g.font = `600 ${size}px ${fonts}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const maxW = pxW * 0.88;
      g.fillStyle = "rgba(0, 0, 0, 0.6)";
      g.fillText(label, pxW / 2 + 1, pxH / 2 + 2, maxW);
      g.fillStyle = PLAQUE_INK;
      g.fillText(label, pxW / 2, pxH / 2, maxW);
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}

function ChoicePlaque({
  label,
  preview,
  width,
  height,
  position,
  onSelect,
}: {
  label: string;
  /** Rewrite text shown under the title (rewrite plaques only). */
  preview?: string;
  width: number;
  height: number;
  position: [number, number, number];
  onSelect: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const cursorSetRef = useRef(false);
  const invalidate = useThree((s) => s.invalidate);

  const pxW = Math.round(width * PLAQUE_PX_PER_METRE);
  const pxH = Math.round(height * PLAQUE_PX_PER_METRE);
  const label3d = useMemo(() => createLabelTexture(pxW, pxH), [pxW, pxH]);

  // Dispose the texture when it is replaced or the plaque unmounts.
  useEffect(() => () => label3d.dispose(), [label3d]);

  // Paint now, then again once the page fonts have loaded.
  useLayoutEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      label3d.paint(label, preview);
      invalidate();
    };
    paint();
    document.fonts?.ready.then(paint, () => undefined);
    return () => {
      alive = false;
    };
  }, [label3d, label, preview, invalidate]);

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

  return (
    <group position={position} scale={hovered ? PLAQUE_HOVER_SCALE : 1}>
      {/* Tarnished brass edge behind the slate: lit metal, it gleams under the flashlight. */}
      <mesh position={[0, 0, -PLAQUE_DEPTH / 2 - 0.004]} raycast={() => undefined}>
        <boxGeometry args={[width + BRASS_EDGE * 2, height + BRASS_EDGE * 2, PLAQUE_DEPTH * 0.6]} />
        <meshStandardMaterial
          color={BRASS}
          emissive="#3a2a10"
          emissiveIntensity={hovered ? 1.2 : 0.35}
          roughness={0.4}
          metalness={0.9}
        />
      </mesh>
      {/* The slate with its cut label. Kept out of the bloom and the tone mapping so it stays crisp. */}
      <NoBloom>
        <mesh
          name={`encounter-choice-${label}`}
          // The crosshair prompt and the E key (Requirement 31.6), same as the click.
          userData={interactionUserData({ prompt: label, activate: onSelect })}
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
          <boxGeometry args={[width, height, PLAQUE_DEPTH]} />
          <meshStandardMaterial
            color="#000000"
            map={label3d.texture}
            emissiveMap={label3d.texture}
            emissive="#ffffff"
            emissiveIntensity={hovered ? LABEL_LIGHT_HOVER : LABEL_LIGHT}
            toneMapped={false}
            roughness={0.85}
            metalness={0}
          />
        </mesh>
      </NoBloom>
    </group>
  );
}

export default Encounter;
