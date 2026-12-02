"use client";

// PbrMaterial: a meshStandardMaterial dressed in one of the local CC0 Poly
// Haven texture sets (manorAssets.ts): diffuse, OpenGL normal and roughness
// maps, tiled `repeat` times. Put it inside a <mesh> like any material.
//
// Suspends while the texture set loads (the Scene's <Suspense> catches it).
// R3F disposes the material on unmount; the tiled texture clones are disposed
// by usePbrTextures.

import type { Side } from "three";
import { usePbrTextures, type ManorTextureId } from "@/game/effects/manorAssets";

export interface PbrMaterialProps {
  id: ManorTextureId;
  /** Tiles along u and v (see tileRepeat in manorAssets.ts). */
  repeat?: readonly [number, number];
  /** Multiplies the diffuse map: darker or tinted wood, aged paper, and so on. */
  color?: string;
  /** Strength of the normal map. */
  normalScale?: number;
  /** Multiplies the roughness map. */
  roughness?: number;
  metalness?: number;
  /** How much the dim environment reflects in this surface. */
  envMapIntensity?: number;
  side?: Side;
}

export default function PbrMaterial({
  id,
  repeat = [1, 1],
  color = "#ffffff",
  normalScale = 1,
  roughness = 1,
  metalness = 0,
  envMapIntensity = 1,
  side,
}: PbrMaterialProps) {
  const maps = usePbrTextures(id, repeat);
  return (
    <meshStandardMaterial
      map={maps.map}
      normalMap={maps.normalMap}
      roughnessMap={maps.roughnessMap}
      normalScale={[normalScale, normalScale]}
      color={color}
      roughness={roughness}
      metalness={metalness}
      envMapIntensity={envMapIntensity}
      side={side}
    />
  );
}
