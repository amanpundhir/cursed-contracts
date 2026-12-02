"use client";

// WraithSilhouette: a lightweight veiled wraith for the Following_Ghosts (the
// bosses the player let be) in the Hallway and at the Exit. Same look as the
// Boss_Ghost (dark spectral shroud, Fresnel rim in the muted monster colour,
// a tattered noise hem, a black face void with two pinpoint eye glints), but
// built from one shared lathe shroud of a few hundred triangles instead of
// the 27,000-triangle statue, with no particles, so several can follow the
// player and the hallway stays inside its triangle budget.
//
// Frame and size match GHOST_SHAPE (hem at the origin, face towards +z,
// about 2.18 m tall), so callers scale it like the Boss_Ghost.
//
// The shroud geometry is made once and shared by every silhouette (it lives
// as long as the module; three re-uploads it to a new canvas by itself). Each
// silhouette has its own material for its colour, disposed on unmount.

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { DoubleSide, LatheGeometry, MeshStandardMaterial, Vector2, type Group, type MeshBasicMaterial } from "three";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import { GHOST_SHAPE } from "@/game/ghost/shape";
import { makeWraith, mutedColour } from "@/game/ghost/wraithMaterial";

export interface WraithSilhouetteProps {
  /** DARK_THEME.monsters[type]: the rim and the eyes take its muted colour. */
  colour: string;
  /** severityGlow(severity). */
  glow: number;
  /** Killer and no reduced motion: the rim and eyes pulse. */
  pulsing: boolean;
  /** No idle drift or sway, and a frozen noise edge. */
  reducedMotion: boolean;
  /** Seconds the shroud takes to form from the hem up after mounting (0 = at once). Default 0. */
  fadeInSec?: number;
}

/** The shroud's outline (radius, height) from the pooled hem to the hood's crown, in GHOST_SHAPE's proportions. */
const PROFILE: readonly (readonly [number, number])[] = [
  [GHOST_SHAPE.hemRadius, 0],
  [0.56, 0.06],
  [0.46, 0.22],
  [0.4, 0.6],
  [0.37, 1.0],
  [0.36, 1.3],
  [0.31, 1.52],
  [0.2, 1.66],
  [0.17, 1.84],
  [0.16, 1.98],
  [0.11, 2.1],
  [0, GHOST_SHAPE.height],
];

let sharedShroud: LatheGeometry | null = null;
/** The one shroud geometry every silhouette shares (24 sides, about 530 triangles). Also the Boss_Ghost's shadow caster. */
export function shroudGeometry(): LatheGeometry {
  if (sharedShroud === null) sharedShroud = new LatheGeometry(PROFILE.map(([r, y]) => new Vector2(r, y)), 24);
  return sharedShroud;
}

// A little stronger than the Boss_Ghost's rim, so a small figure far off in
// the dark still reads, but low: on the smooth shroud a strong rim lights a
// wide band and turns the wraith into a pale sheet.
const RIM_BASE = 0.22;
const RIM_PER_GLOW = 0.3;
const EYE_BASE = 3;
const EYE_PER_GLOW = 4;
const PULSE_DEPTH = 0.3;
const MAX_DELTA_SEC = 0.1;
/** Base colour of the shroud: near-black charcoal, so only the rim and eyes glow. */
const SHROUD_COLOUR = "#121215";

export default function WraithSilhouette({ colour, glow, pulsing, reducedMotion, fadeInSec = 0 }: WraithSilhouetteProps) {
  const rim = useMemo(() => mutedColour(colour), [colour]);
  const eye = useMemo(() => mutedColour(colour, 0.85), [colour]);
  const material = useMemo(() => {
    // Close to the player, the flashlight lit the plain charcoal shroud like a
    // pale bedsheet.
    // makeWraith sets the statue's charcoal; the smooth shroud has no texture
    // to break the light up, so it goes darker and fully matte after that.
    const m = new MeshStandardMaterial({ side: DoubleSide });
    makeWraith(m, 0, GHOST_SHAPE.height);
    m.color.set(SHROUD_COLOUR);
    m.roughness = 1;
    m.metalness = 0;
    m.envMapIntensity = 0.2;
    return m;
  }, []);
  useEffect(() => () => material.dispose(), [material]);

  const groupRef = useRef<Group>(null);
  const eyeRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const timeRef = useRef(0);
  const ageRef = useRef(0);

  useFrame((_, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    ageRef.current += dt;
    if (!reducedMotion) timeRef.current += dt;
    const t = timeRef.current;
    const reveal = fadeInSec > 0 ? Math.min(1, ageRef.current / fadeInSec) : 1;
    const pulse = pulsing ? 1 + PULSE_DEPTH * Math.sin(t * Math.PI * 2 * KILLER_PULSE_HZ) : 1;
    const shroud = g.children[0];
    const mat = shroud && "material" in shroud ? (shroud as { material: unknown }).material : null;
    if (mat instanceof MeshStandardMaterial) {
      const u = (mat.userData as { wraith?: ReturnType<typeof makeWraith> }).wraith;
      if (u) {
        u.uReveal.value = 1.2 * reveal;
        u.uRim.value = (RIM_BASE + RIM_PER_GLOW * glow) * pulse;
        u.uRimColour.value.copy(rim);
        u.uTime.value = t;
      }
    }
    const eyes = (EYE_BASE + EYE_PER_GLOW * glow) * pulse * (reveal > 0.95 ? 1 : 0);
    for (const m of eyeRefs.current) m?.color.copy(eye).multiplyScalar(eyes);
    g.position.y = reducedMotion ? 0 : 0.04 * Math.sin(t * 1.1);
    g.rotation.z = reducedMotion ? 0 : 0.03 * Math.sin(t * 0.7);
  });

  const eyeZ = 0.16;
  return (
    <group ref={groupRef} name="wraith-silhouette">
      <mesh geometry={shroudGeometry()} material={material} raycast={() => undefined} />
      <mesh position={[0, GHOST_SHAPE.eyeY - 0.03, 0.12]} scale={[0.11, 0.15, 0.07]} raycast={() => undefined}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshBasicMaterial color="#000000" />
      </mesh>
      {[-1, 1].map((side, i) => (
        <mesh key={side} position={[side * GHOST_SHAPE.eyeSpacing, GHOST_SHAPE.eyeY, eyeZ]} raycast={() => undefined}>
          <sphereGeometry args={[GHOST_SHAPE.eyeRadius * 1.3, 8, 6]} />
          <meshBasicMaterial
            ref={(m) => {
              eyeRefs.current[i] = m;
            }}
            color="#000000"
          />
        </mesh>
      ))}
    </group>
  );
}
