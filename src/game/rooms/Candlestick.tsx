"use client";

// Candlestick: a turned wooden candlestick with a wax candle and a small,
// gently flickering flame, for the rooms' candlelight.
//
// The CC0 `wooden_candlestick` glTF has 212,992 triangles for a 22 cm prop,
// far too many for a room (a dozen of them would be 2.5 million). This is a
// lathe that follows that model's measured outline (CANDLESTICK_PROFILE,
// traced from its vertices), about 400 triangles, dressed in the dark oak PBR
// set. The flame is a small emissive teardrop that blooms; it flickers by
// dimming only (never a flash) and stays steady when `steady` is set
// (reduced scares or reduced motion).
//
// Light is not added here: a room adds a few point lights for its candles
// (lights are expensive, candles are cheap).

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { LatheGeometry, Vector2, type MeshBasicMaterial } from "three";
import { usePbrMaterial } from "@/game/effects/manorAssets";

/** The candlestick's outline (radius, height) in metres, traced from the CC0 model. */
export const CANDLESTICK_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.0494, 0],
  [0.0451, 0.012],
  [0.0332, 0.016],
  [0.0239, 0.02],
  [0.0192, 0.024],
  [0.0145, 0.036],
  [0.0117, 0.04],
  [0.0099, 0.044],
  [0.009, 0.048],
  [0.0162, 0.072],
  [0.0196, 0.096],
  [0.0148, 0.112],
  [0.0123, 0.116],
  [0.0118, 0.12],
  [0.015, 0.124],
  [0.0175, 0.128],
  [0.0191, 0.144],
  [0.0199, 0.168],
  [0.0138, 0.172],
  [0.0136, 0.192],
  [0.0156, 0.2],
  [0.0117, 0.212],
  [0.0048, 0.216],
  [0, 0.216],
];
/** Height of the candlestick's socket. */
export const CANDLESTICK_HEIGHT = 0.216;
/** The wax candle on top. */
export const CANDLE = { radius: 0.011, height: 0.11 } as const;
/** Height of the flame's centre above the candlestick's foot. */
export const FLAME_Y = CANDLESTICK_HEIGHT + CANDLE.height + 0.018;
/** Triangles in one candlestick with its candle and flame (for the room budgets). */
export const CANDLESTICK_TRIANGLES = 520;

/** Flame flicker, 0.78 … 1.0: dims only. Exactly 1 when steady. */
export function flameFlicker(t: number, phase: number, steady: boolean): number {
  if (steady) return 1;
  const v = 0.92 + 0.05 * Math.sin(t * 9.1 + phase) + 0.03 * Math.sin(t * 17.3 + phase * 1.9);
  return Math.min(1, Math.max(0.78, v));
}

const FLAME_COLOUR: [number, number, number] = [1.0, 0.62, 0.28];
const FLAME_BRIGHTNESS = 5;

let sharedLathe: LatheGeometry | null = null;
function candlestickGeometry(): LatheGeometry {
  if (sharedLathe === null) sharedLathe = new LatheGeometry(CANDLESTICK_PROFILE.map(([r, y]) => new Vector2(r, y)), 14);
  return sharedLathe;
}

export interface CandlestickProps {
  position: readonly [number, number, number];
  /** Scale of the whole candlestick (1 = the model's 22 cm). */
  scale?: number;
  /** Phase offset, so neighbouring flames do not flicker together. */
  phase?: number;
  /** No flicker (reduced scares or reduced motion). */
  steady: boolean;
  /** Wax tint; default old ivory. */
  wax?: string;
}

export default function Candlestick({ position, scale = 1, phase = 0, steady, wax = "#d9ccb0" }: CandlestickProps) {
  const wood = usePbrMaterial("dark_wooden_planks", [0.2, 0.3], { color: "#7a5a40", roughness: 0.7 });
  const flameRef = useRef<MeshBasicMaterial>(null);
  const timeRef = useRef(0);
  const geometry = useMemo(() => candlestickGeometry(), []);

  useFrame((_, delta) => {
    if (!steady) timeRef.current += Math.min(0.1, Math.max(0, delta));
    const k = flameFlicker(timeRef.current, phase, steady) * FLAME_BRIGHTNESS;
    flameRef.current?.color.setRGB(FLAME_COLOUR[0] * k, FLAME_COLOUR[1] * k, FLAME_COLOUR[2] * k);
  });

  return (
    <group position={position} scale={scale} name="candlestick">
      <mesh geometry={geometry} material={wood} castShadow={false} receiveShadow raycast={() => undefined} />
      <mesh position={[0, CANDLESTICK_HEIGHT + CANDLE.height / 2, 0]} raycast={() => undefined}>
        <cylinderGeometry args={[CANDLE.radius, CANDLE.radius * 1.05, CANDLE.height, 10]} />
        <meshStandardMaterial color={wax} roughness={0.6} metalness={0} emissive="#ff9a40" emissiveIntensity={0.08} />
      </mesh>
      <mesh position={[0, FLAME_Y, 0]} scale={[0.006, 0.016, 0.006]} raycast={() => undefined}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshBasicMaterial ref={flameRef} color="#ffffff" />
      </mesh>
    </group>
  );
}
