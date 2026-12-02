"use client";

// ClausePlane: one clause drawn on a flat plane (Requirements 15.2, 15.3,
// 15.6, 15.7, 26.2). The text is painted on a 2D <canvas> by drawClause and
// shown through a THREE.CanvasTexture. No drei <Text>, no <Text3D>, no troika,
// no font files: the canvas uses the body font the page already loaded.
//
// Lifetime of the GPU objects:
// - The canvas and CanvasTexture are made here, so this file disposes the
//   texture: in the effect cleanup on unmount, and when any drawing prop
//   changes (a new texture is made and the old one's cleanup runs first).
//   R3F never disposes it, because it is passed as a `map` prop, not created
//   as a JSX child.
// - <planeGeometry> and the material are declarative JSX children, so R3F
//   disposes them itself on unmount and when `args` change (it rebuilds the
//   object and disposes the old one). Material.dispose() does not touch its
//   map, which is why the texture is ours to dispose.
//
// Wall clauses with `onActivate` are interactive (Requirement 31.6): a click,
// or E with the crosshair on them, opens "Read the walls" at this clause. The
// mesh carries the ccInteraction tag (camera/aim.ts) that AimProbe reads.

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from "three";
import type { MonsterType, Severity } from "@/lib/types";
import { READ_WALL_PROMPT, interactionUserData } from "@/game/camera/aim";
import NoBloom from "@/game/effects/NoBloom";
import { severityGlow } from "@/game/logic/severityGlow";
import {
  drawClause,
  resolveBodyFontStack,
  type ClauseStyle,
  type DrawClauseOptions,
} from "@/game/text/drawClause";

export interface ClausePlaneProps {
  /** The Finding's `quote` (drawn word for word). May be "" for a note-only plane. */
  text: string;
  monsterType: MonsterType;
  severity: Severity;
  style: ClauseStyle;
  /** Draws the 😉 Wink_Marker. Defaults to `monsterType === "easter-egg"`. */
  isEasterEgg?: boolean;
  /** Plane size in world units (metres). */
  width: number;
  height: number;
  /** Small line under the clause, e.g. overflowNote(k). */
  note?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  /** Canvas resolution. Default 512 px per metre, capped at 2048 px per side. */
  pixelsPerMetre?: number;
  /** Mesh name, for debugging and tests. */
  name?: string;
  /** Wall style only: makes the clause interactive (opens "Read the walls" at it). */
  onActivate?: () => void;
}

const DEFAULT_PX_PER_METRE = 512;
const MAX_CANVAS_PX = 2048;
const MAX_ANISOTROPY = 8;
/** Notice emissive strength per unit of severityGlow: a faint shape in the dark, read by the flashlight. */
const WALL_EMISSIVE_PER_GLOW = 0.025;
/** Largest tilt of a pinned notice, in radians (about 1.4°). */
const MAX_NOTICE_TILT = 0.025;

/** A small fixed tilt per notice (from its text), so a row of notices looks pinned by hand. */
function noticeTilt(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return ((((h >>> 0) % 1000) / 1000) * 2 - 1) * MAX_NOTICE_TILT;
}

function canvasSide(metres: number, pxPerMetre: number): number {
  return Math.min(MAX_CANVAS_PX, Math.max(16, Math.round(metres * pxPerMetre)));
}

type PaintOptions = Omit<DrawClauseOptions, "width" | "height" | "fontFamily">;

interface ClauseTexture {
  texture: CanvasTexture;
  /** Repaints the canvas and flags the texture for re-upload. */
  paint(opts: PaintOptions): void;
  /** Frees the GPU copy of the texture. */
  dispose(): void;
}

/** A canvas of pxW × pxH wrapped in a CanvasTexture set up for crisp text. */
function createClauseTexture(pxW: number, pxH: number, maxAnisotropy: number): ClauseTexture {
  const canvas = document.createElement("canvas");
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = Math.min(MAX_ANISOTROPY, Math.max(1, maxAnisotropy));
  texture.minFilter = LinearMipmapLinearFilter; // mipmaps keep text clean at a distance
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  return {
    texture,
    paint(opts) {
      if (!ctx) return; // No 2D context: the plane stays blank; the HUD still lists the text.
      // The family name comes from the next/font CSS variable on <html>.
      drawClause(ctx, { ...opts, width: pxW, height: pxH, fontFamily: resolveBodyFontStack() });
      texture.needsUpdate = true;
    },
    dispose() {
      texture.dispose();
    },
  };
}

export default function ClausePlane({
  text,
  monsterType,
  severity,
  style,
  isEasterEgg,
  width,
  height,
  note,
  position,
  rotation,
  pixelsPerMetre = DEFAULT_PX_PER_METRE,
  name,
  onActivate,
}: ClausePlaneProps) {
  const wink = isEasterEgg ?? monsterType === "easter-egg";
  const pxW = canvasSide(width, pixelsPerMetre);
  const pxH = canvasSide(height, pixelsPerMetre);
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const invalidate = useThree((s) => s.invalidate);

  // One canvas + texture per set of drawing props. Painting happens in the
  // layout effect below, which also disposes this texture when it is replaced.
  const clause = useMemo(
    () => createClauseTexture(pxW, pxH, maxAnisotropy),
    // The drawing props are deps on purpose: a change makes a fresh texture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pxW, pxH, maxAnisotropy, text, monsterType, severity, style, wink, note],
  );

  useLayoutEffect(() => {
    let alive = true;
    const paint = () => {
      if (!alive) return;
      clause.paint({ text, monsterType, severity, style, isEasterEgg: wink, note });
      invalidate();
    };

    // Draw now so the plane is never blank, then again once the page fonts
    // have loaded (the first paint may have used the system fallback).
    paint();
    document.fonts?.ready.then(paint, () => undefined);

    return () => {
      alive = false; // A late fonts.ready must not paint a disposed texture.
      clause.dispose();
    };
  }, [clause, text, monsterType, severity, style, wink, note, invalidate]);

  const texture = clause.texture;

  const glow = severityGlow(severity);

  // The pointer cursor while hovered; given back on pointer out and on unmount.
  const cursorSetRef = useRef(false);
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

  if (style === "wall") {
    const interactive =
      onActivate === undefined
        ? {}
        : {
            userData: interactionUserData({ prompt: READ_WALL_PROMPT, activate: onActivate }),
            onPointerOver: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              setPointer(true);
            },
            onPointerOut: (e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              setPointer(false);
            },
            onClick: (e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              onActivate();
            },
          };
    // A weathered paper notice pinned to the wall: lit by the scene (it reads
    // under the flashlight), its torn edge cut out with alphaTest (opaque and
    // depth-writing, so it takes shadows and can be kept out of the bloom),
    // hung with a slight tilt. A faint emissive, growing with severity, keeps
    // a Killer notice just visible in the dark.
    return (
      <NoBloom>
        <group position={position} rotation={rotation}>
          <mesh name={name} rotation={[0, 0, noticeTilt(text)]} receiveShadow {...interactive}>
            <planeGeometry args={[width, height]} />
            <meshStandardMaterial
              map={texture}
              emissiveMap={texture}
              emissive="#ffffff"
              emissiveIntensity={WALL_EMISSIVE_PER_GLOW * glow}
              alphaTest={0.5}
              roughness={0.92}
              metalness={0}
              envMapIntensity={0.6}
            />
          </mesh>
        </group>
      </NoBloom>
    );
  }

  // The boss parchment must read in any light, so it ignores lighting and
  // tone mapping (its ink colours are checked for 4.5:1 contrast), and it is
  // kept out of the bloom so the glow never washes over the ink.
  return (
    <NoBloom>
      <mesh name={name} position={position} rotation={rotation}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} />
      </mesh>
    </NoBloom>
  );
}
