"use client";

// Ghost: the Boss_Ghost apparition (Requirements 13.1, 13.3–13.6, 14.1, 14.6,
// 14.7, 22.2, 22.4). A translucent low-poly sheet-ghost (a lathe body with a
// tattered hem and dark-hole eyes, PG-13) with an emissive material in the
// Monster_Colour. A small fresnel shader tweak keeps it see-through under the
// bloom: the middle of the body is a faint veil and the outline glows (no
// depth writes, a darkened lit colour). The costume's GhostFeature (fangs, limbs, eyes, bandages,
// wolf) is mounted inside the same group, at the ghost's local origin
// (see GHOST_SHAPE for that frame), so it rises, floats and fades with the body.
//
// Animation runs in useFrame on refs (no React state per frame). Time comes
// from the R3F clock delta, accumulated per phase and reset when the phase
// changes. Comfort flags are read from props on every frame, so a toggle in the
// Comfort_Controls applies on the next frame (Requirement 22.6).
//
// Fading: every material under the ghost is faded each frame. Our own
// materials carry their base opacity in `userData`; a feature's materials are
// faded from the opacity they had when first seen (so features must use
// `transparent` materials, as the costume contract says).
//
// Disposal: all geometry and materials are declarative JSX, so R3F disposes
// them. BODY_PROFILE holds plain Vector2 points (no GPU resources).

import { useMemo, useRef, type FC } from "react";
import { useFrame } from "@react-three/fiber";
import { Color, DoubleSide, MeshStandardMaterial, Vector2, type Group, type Material, type Object3D } from "three";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import type { RoomCostumeContext } from "@/game/rooms/costume";
import type { EncounterPhase } from "@/game/state/encounter";
import { GHOST_SHAPE } from "@/game/ghost/shape";

export interface GhostProps {
  ctx: RoomCostumeContext;
  /** The costume's GhostFeature, rendered with `ctx` inside the ghost's group. */
  Feature: FC<RoomCostumeContext>;
  phase: EncounterPhase;
  /** Length of the current phase in seconds (riseDurationSec / outroDurationSec). */
  phaseDurationSec: number;
}

/**
 * Body opacity when fully visible, at the silhouette edges. The fresnel below
 * thins the body where it faces the camera, so the middle is far more
 * see-through than this (see FRESNEL_CENTRE_ALPHA).
 */
const BODY_OPACITY = 0.55;
const EYE_OPACITY = 0.92;
/**
 * Body emissive intensity per unit of severityGlow, before the fresnel shading.
 * Severity order (Haunting < Curse < Killer) is kept because the fresnel
 * multiplies every ghost the same way.
 */
const BODY_EMISSIVE_PER_GLOW = 0.9;
/**
 * Fresnel ("glowing edges"): f = (1 − |n·v|)^POWER is 0 where the surface
 * faces the camera and 1 at the silhouette. Opacity is scaled by
 * mix(CENTRE_ALPHA, 1, f) and light by mix(CENTRE_GLOW, RIM_GLOW, f), so the
 * middle of the body is a faint veil (0.55 × 0.3 ≈ 0.17 per sheet, ≈ 0.30 for
 * the front and back sheets together) and the outline glows.
 */
const FRESNEL_POWER = 2.0;
const FRESNEL_CENTRE_ALPHA = 0.3;
const FRESNEL_CENTRE_GLOW = 0.55;
const FRESNEL_RIM_GLOW = 1.6;
/**
 * The body's lit (diffuse) colour is the Monster_Colour darkened to this
 * fraction, so room light adds little and the glow, not a lit surface, gives
 * the ghost its colour. The emissive keeps the full Monster_Colour.
 */
const BODY_COLOUR_VALUE = 0.3;
/** Killer pulse depth: the glow swings ±35 % at KILLER_PULSE_HZ. */
const PULSE_DEPTH = 0.35;
/** Normal rise starts with the whole ghost below the floor. */
const RISE_DEPTH = GHOST_SHAPE.height + GHOST_SHAPE.hoverHeight + 0.2;
/** Reduced scares: a small drift up while fading in, never a pop. */
const GENTLE_RISE_DEPTH = 0.3;
/** "Let it be": how far the ghost floats towards the player (+z) and up. */
const ATTACH_FORWARD = 6.5;
const ATTACH_UP = 1.0;
/** Idle float and sway (off under reduced motion). */
const BOB_HEIGHT = 0.08;
const BOB_HZ = 0.25;
const SWAY_ANGLE = 0.05;
const SWAY_HZ = 0.17;
/** A long pause (tab switch) must not make the ghost jump. */
const MAX_DELTA_SEC = 0.1;

const DARK_HOLE = "#050308";

type GhostPart = "body" | "eye" | "mouth" | "grin";
interface GhostMaterialData {
  ghostPart: GhostPart;
  baseOpacity: number;
}

// Shared, read-only userData objects (stable identities, so R3F never re-applies them).
const BODY_DATA: GhostMaterialData = { ghostPart: "body", baseOpacity: BODY_OPACITY };
const EYE_DATA: GhostMaterialData = { ghostPart: "eye", baseOpacity: EYE_OPACITY };
const MOUTH_DATA: GhostMaterialData = { ghostPart: "mouth", baseOpacity: EYE_OPACITY };
const GRIN_DATA: GhostMaterialData = { ghostPart: "grin", baseOpacity: EYE_OPACITY };

/** Silhouette (radius, height) from hem to crown, matching GHOST_SHAPE. */
const BODY_PROFILE: Vector2[] = (
  [
    [GHOST_SHAPE.hemRadius, 0],
    [0.5, 0.35],
    [0.43, 0.8],
    [0.38, 1.2],
    [GHOST_SHAPE.waistRadius, 1.38],
    [GHOST_SHAPE.headRadius, 1.66],
    [0.33, 1.88],
    [0.2, 2.03],
    [0, GHOST_SHAPE.height],
  ] as const
).map(([r, y]) => new Vector2(r, y));

/** Ragged strips hanging from the hem: [angle (rad), length (m)]. Fixed, no randomness. */
const TATTERS: readonly (readonly [number, number])[] = Array.from({ length: 8 }, (_, i) => [
  (i / 8) * Math.PI * 2 + 0.2,
  0.14 + ((i * 5) % 3) * 0.05,
]);

/** Feature materials' own opacity, captured the first time the ghost sees them. */
const featureBaseOpacity = new WeakMap<Material, number>();

interface Pose {
  /** Added to the hover height (negative = below it). */
  lift: number;
  /** Movement towards the player (+z). */
  forward: number;
  scale: number;
  /** 0..1 multiplier on every material's opacity. */
  opacity: number;
  /** Multiplier on the body glow (dissolving brightens). */
  glowMul: number;
  /** 0..1: how far the neutral mouth has turned into a grin. */
  grin: number;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
/** Smooth ease in and out on 0..1. */
function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}
function easeOutCubic(x: number): number {
  const t = 1 - clamp01(x);
  return 1 - t * t * t;
}

/** The ghost's pose `t` seconds into `phase`. Pure. */
function ghostPose(
  phase: EncounterPhase,
  t: number,
  durationSec: number,
  reducedScares: boolean,
  reducedMotion: boolean,
): Pose {
  const p = durationSec > 0 ? clamp01(t / durationSec) : 1;
  const rest: Pose = { lift: 0, forward: 0, scale: 1, opacity: 1, glowMul: 1, grin: 0 };
  switch (phase) {
    case "rising":
      if (reducedMotion) return { ...rest, opacity: smooth(p) };
      if (reducedScares) return { ...rest, lift: -GENTLE_RISE_DEPTH * (1 - smooth(p)), opacity: smooth(p) };
      return { ...rest, lift: -RISE_DEPTH * (1 - easeOutCubic(p)), opacity: smooth(p / 0.6) };
    case "choosing":
      return rest;
    case "dissolving": {
      // Brighten into light first, then fade out. Gentler brightening under reduced scares.
      const brighten = smooth(p / 0.45) * (reducedScares ? 0.8 : 2);
      const opacity = 1 - smooth((p - 0.35) / 0.65);
      if (reducedMotion) return { ...rest, glowMul: 1 + brighten, opacity };
      return { ...rest, glowMul: 1 + brighten, opacity, scale: 1 + 0.3 * smooth(p), lift: 0.5 * smooth(p) };
    }
    case "attaching": {
      if (reducedMotion) {
        return { ...rest, grin: smooth(p / 0.3), opacity: 1 - smooth((p - 0.3) / 0.7) };
      }
      const drift = smooth((p - 0.2) / 0.8);
      return {
        ...rest,
        grin: smooth(p / 0.25),
        forward: ATTACH_FORWARD * drift,
        lift: ATTACH_UP * drift,
        opacity: 1 - smooth((p - 0.55) / 0.45),
      };
    }
  }
}

function materialsOf(obj: Object3D): readonly Material[] {
  const mat = (obj as Object3D & { material?: Material | Material[] }).material;
  if (!mat) return [];
  return Array.isArray(mat) ? mat : [mat];
}

export function Ghost({ ctx, Feature, phase, phaseDurationSec }: GhostProps) {
  const rootRef = useRef<Group>(null);
  const anim = useRef({ phase, t: 0, idle: 0 });

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    const a = anim.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (a.phase !== phase) {
      a.phase = phase;
      a.t = 0;
    } else {
      a.t += dt;
    }
    if (!ctx.reducedMotion) a.idle += dt;

    const pose = ghostPose(phase, a.t, phaseDurationSec, ctx.reducedScares, ctx.reducedMotion);
    const bob = ctx.reducedMotion ? 0 : BOB_HEIGHT * Math.sin(a.idle * Math.PI * 2 * BOB_HZ);
    const sway = ctx.reducedMotion ? 0 : SWAY_ANGLE * Math.sin(a.idle * Math.PI * 2 * SWAY_HZ);

    root.position.set(0, GHOST_SHAPE.hoverHeight + pose.lift + bob, pose.forward);
    root.rotation.set(0, sway * 0.6, sway);
    root.scale.setScalar(pose.scale);
    root.visible = pose.opacity > 0.001;

    // ctx.pulsing is already false under reduced motion: then the glow is steady.
    const pulse = ctx.pulsing ? 1 + PULSE_DEPTH * Math.sin(a.idle * Math.PI * 2 * KILLER_PULSE_HZ) : 1;
    const bodyEmissive = ctx.glow * BODY_EMISSIVE_PER_GLOW * pulse * pose.glowMul;

    root.traverse((obj) => {
      for (const m of materialsOf(obj)) {
        const data = m.userData as Partial<GhostMaterialData>;
        if (data.ghostPart !== undefined && data.baseOpacity !== undefined) {
          const partFade = data.ghostPart === "grin" ? pose.grin : data.ghostPart === "mouth" ? 1 - pose.grin : 1;
          m.opacity = data.baseOpacity * pose.opacity * partFade;
          if (data.ghostPart === "body" && m instanceof MeshStandardMaterial) m.emissiveIntensity = bodyEmissive;
        } else {
          let base = featureBaseOpacity.get(m);
          if (base === undefined) {
            base = m.opacity;
            featureBaseOpacity.set(m, base);
          }
          m.opacity = base * pose.opacity;
        }
      }
    });
  });

  const segments = ctx.quality === "Low" ? 12 : 20;
  const [mouthX, mouthY, mouthZ] = GHOST_SHAPE.mouth;
  const eyeZ = GHOST_SHAPE.headRadius - 0.02;

  return (
    <group ref={rootRef} name="boss-ghost">
      <mesh name="ghost-body">
        <latheGeometry args={[BODY_PROFILE, segments]} />
        <GhostBodyMaterial colour={ctx.colour} />
      </mesh>
      {TATTERS.map(([angle, length], i) => (
        <mesh
          key={i}
          position={[
            Math.sin(angle) * (GHOST_SHAPE.hemRadius - 0.06),
            -length / 2 + 0.02,
            Math.cos(angle) * (GHOST_SHAPE.hemRadius - 0.06),
          ]}
          rotation={[Math.PI, 0, 0]}
        >
          <coneGeometry args={[0.11, length, 4, 1, true]} />
          <GhostBodyMaterial colour={ctx.colour} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * GHOST_SHAPE.eyeSpacing, GHOST_SHAPE.eyeY, eyeZ]}
          scale={[1, 1.35, 0.45]}
          renderOrder={1}
        >
          <sphereGeometry args={[0.065, 10, 8]} />
          <DarkHoleMaterial data={EYE_DATA} />
        </mesh>
      ))}
      <mesh position={[mouthX, mouthY, mouthZ - 0.02]} scale={[1.3, 0.55, 0.45]} renderOrder={1}>
        <sphereGeometry args={[0.06, 10, 8]} />
        <DarkHoleMaterial data={MOUTH_DATA} />
      </mesh>
      {/* The grin: a half-ring turned into a smile, shown only while attaching. */}
      <mesh position={[mouthX, mouthY + 0.05, mouthZ]} rotation={[0, 0, Math.PI]} renderOrder={1}>
        <torusGeometry args={[0.11, 0.02, 6, 14, Math.PI]} />
        <DarkHoleMaterial data={GRIN_DATA} />
      </mesh>
      <Feature {...ctx} />
    </group>
  );
}

/** A GLSL float literal (always with a decimal point). */
function glslFloat(x: number): string {
  return x.toFixed(4);
}

/**
 * Adds the fresnel to MeshStandardMaterial's fragment shader, just before the
 * final colour is written. `normal` is already flipped for back faces
 * (DoubleSide) and `vViewPosition` points from the surface to the camera.
 * `diffuseColor.a` is still the material opacity, so the per-frame fades keep
 * working. Module-level and stable, so every ghost body shares one program.
 */
const FRESNEL_GLSL = /* glsl */ `
  float ghostFacing = abs(dot(normal, normalize(vViewPosition)));
  float ghostFresnel = pow(1.0 - ghostFacing, ${glslFloat(FRESNEL_POWER)});
  outgoingLight *= mix(${glslFloat(FRESNEL_CENTRE_GLOW)}, ${glslFloat(FRESNEL_RIM_GLOW)}, ghostFresnel);
  diffuseColor.a *= mix(${glslFloat(FRESNEL_CENTRE_ALPHA)}, 1.0, ghostFresnel);
  #include <opaque_fragment>`;

function addGhostFresnel(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", FRESNEL_GLSL);
}

function ghostFresnelCacheKey(): string {
  return "ghost-body-fresnel";
}

function GhostBodyMaterial({ colour }: { colour: string }) {
  // opacity and emissiveIntensity are driven every frame by Ghost's useFrame.
  const bodyColour = useMemo(() => new Color(colour).multiplyScalar(BODY_COLOUR_VALUE), [colour]);
  return (
    <meshStandardMaterial
      color={bodyColour}
      emissive={colour}
      emissiveIntensity={0}
      transparent
      opacity={0}
      depthWrite={false}
      side={DoubleSide}
      roughness={0.9}
      metalness={0}
      userData={BODY_DATA}
      onBeforeCompile={addGhostFresnel}
      customProgramCacheKey={ghostFresnelCacheKey}
    />
  );
}

function DarkHoleMaterial({ data }: { data: GhostMaterialData }) {
  return (
    <meshBasicMaterial color={DARK_HOLE} transparent opacity={0} depthWrite={false} toneMapped={false} userData={data} />
  );
}

export default Ghost;
