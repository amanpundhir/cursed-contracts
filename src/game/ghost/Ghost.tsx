"use client";

// Ghost: the Boss_Ghost, a dark-shrouded horror wraith (Requirements 13.1,
// 13.3–13.6, 14.1, 14.6, 14.7, 22.2, 22.4; horror-design.md "Ghost visual
// rules"). No cartoon sheet, cones or neon blobs:
//
// - Body: the CC0 `gothic_statue` glTF (a robed, veiled, crowned figure with
//   heavy chains), drawn GHOST_SHAPE.modelScale times its size and dressed in
//   the spectral material (wraithMaterial.ts): near-black charcoal over the
//   statue's own detail, a faint Fresnel rim in the muted monster colour and a
//   noise dissolve that works from the hem.
// - Face: a pitch-dark void under the veil with two pinpoint eye glints
//   (0.02 m across) in the monster colour; the only part that blooms.
// - Mist: ash, smoke and a few embers swirl around it (WraithMist).
// - Severity: the rim and the eyes burn more strongly from Haunting to Curse
//   to Killer; a Killer pulses at KILLER_PULSE_HZ unless reduced motion is on
//   (ctx.pulsing is already false then).
//
// Phases (the same contract as before; time comes from the frame delta):
// - "rising": the body materialises from the hem up through a smoking noise
//   edge, and drifts up a little (no drift under reduced motion). The features
//   and the eyes fade in at the end.
// - "choosing": still, with a slow idle drift and sway (off under reduced motion).
// - "dissolving" (banished): it burns away from the hem upwards into ash and
//   embers, rising a little as it goes.
// - "attaching" (let be): it lunges at the player and pulls into darkness from
//   the crown down. Reduced scares: a slow drift forward instead of a lunge.
//   Reduced motion: no movement, it just sinks into the dark where it stands.
//
// The costume's GhostFeature is mounted inside the same group, at the ghost's
// local origin (see GHOST_SHAPE), so it rises, floats and fades with the
// body. A feature's materials are faded from the opacity they had when first
// seen (features use `transparent` materials, as the costume contract says).
//
// The statue model is loaded through manorAssets.ts (it suspends while it
// loads). Its material is cloned per wraith (disposed by useManorModel); the
// eye and void materials are declarative JSX (R3F disposes them).

import { useMemo, useRef, type FC } from "react";
import { useFrame } from "@react-three/fiber";
import { Mesh, MeshStandardMaterial, type Group, type Material, type MeshBasicMaterial, type Object3D } from "three";
import { useManorModel } from "@/game/effects/manorAssets";
import { KILLER_PULSE_HZ } from "@/game/logic/severityGlow";
import type { RoomCostumeContext } from "@/game/rooms/costume";
import type { EncounterPhase } from "@/game/state/encounter";
import { EYE_Z, FACE_VOID, GHOST_SHAPE } from "@/game/ghost/shape";
import { makeWraith, mutedColour, wraithUniformsOf } from "@/game/ghost/wraithMaterial";
import WraithMist from "@/game/ghost/WraithMist";
import { shroudGeometry } from "@/game/ghost/WraithSilhouette";

export interface GhostProps {
  ctx: RoomCostumeContext;
  /** The costume's GhostFeature, rendered with `ctx` inside the ghost's group. */
  Feature: FC<RoomCostumeContext>;
  phase: EncounterPhase;
  /** Length of the current phase in seconds (riseDurationSec / outroDurationSec). */
  phaseDurationSec: number;
}

/** The statue's own mesh frame: lowest y and height (from the glTF), to normalise the dissolve height. */
const STATUE_MIN_Y = -1.208;
const STATUE_HEIGHT = 1.74;

/** Rim strength: a base plus a share per unit of severityGlow (Haunting 0.4 … Killer 1.4). */
const RIM_BASE = 0.12;
const RIM_PER_GLOW = 0.42;
/** Eye glint brightness per unit of severityGlow (HDR: above the bloom threshold). */
const EYE_BASE = 3.5;
const EYE_PER_GLOW = 4.5;
/** Killer pulse depth: the rim and eyes swing ±30 %. */
const PULSE_DEPTH = 0.3;
/** Reveal / dissolve cut values that fully show or fully hide the body (past its height, for the noise). */
const CUT_FULL = 1.2;
/** "Let it be": how far the wraith lunges towards the player (+z), and how far under reduced scares. */
const ATTACH_FORWARD = 3.6;
const ATTACH_FORWARD_GENTLE = 1.0;
/** Idle drift and sway (off under reduced motion). */
const BOB_HEIGHT = 0.04;
const BOB_HZ = 0.18;
const SWAY_ANGLE = 0.025;
const SWAY_HZ = 0.11;
/** Rising: how far below its float height the wraith starts (it drifts up as it forms). */
const RISE_DRIFT = 0.35;
/** A long pause (tab switch) must not make the ghost jump. */
const MAX_DELTA_SEC = 0.1;
/** Mist particles per quality. */
const MIST_COUNT = { High: 260, Low: 70 } as const;

/** Feature materials' own opacity, captured the first time the ghost sees them. */
const featureBaseOpacity = new WeakMap<Material, number>();

export interface WraithPose {
  /** Added to the hover height (negative = below it). */
  lift: number;
  /** Movement towards the player (+z). */
  forward: number;
  scale: number;
  /** Top cut of the body: 0 = nothing drawn, CUT_FULL = all of it. */
  reveal: number;
  /** Bottom cut: 0 = all of it, CUT_FULL = nothing left. */
  dissolve: number;
  /** 0 … 1: pull to black (the lunge). */
  dark: number;
  /** 0 … 1 multiplier on the features' and eyes' opacity. */
  opacity: number;
  /** Ember strength at the dissolve edge and in the mist. */
  ember: number;
  /** Multiplier on the eyes (they flare as the wraith lunges). */
  eyeMul: number;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}
function easeOutCubic(x: number): number {
  const t = 1 - clamp01(x);
  return 1 - t * t * t;
}
function easeInCubic(x: number): number {
  const t = clamp01(x);
  return t * t * t;
}

/** The wraith's pose `t` seconds into `phase`. Pure. */
export function wraithPose(
  phase: EncounterPhase,
  t: number,
  durationSec: number,
  reducedScares: boolean,
  reducedMotion: boolean,
): WraithPose {
  const p = durationSec > 0 ? clamp01(t / durationSec) : 1;
  const rest: WraithPose = { lift: 0, forward: 0, scale: 1, reveal: CUT_FULL, dissolve: 0, dark: 0, opacity: 1, ember: 0, eyeMul: 1 };
  switch (phase) {
    case "rising":
      return {
        ...rest,
        lift: reducedMotion ? 0 : -RISE_DRIFT * (1 - easeOutCubic(p)),
        reveal: CUT_FULL * smooth(p / 0.85),
        opacity: smooth((p - 0.55) / 0.45),
      };
    case "choosing":
      return rest;
    case "dissolving":
      return {
        ...rest,
        lift: reducedMotion ? 0 : 0.25 * smooth(p),
        dissolve: CUT_FULL * smooth(p),
        ember: reducedScares ? 0.6 : 1.2,
        opacity: 1 - smooth(p / 0.7),
      };
    case "attaching": {
      const reach = reducedMotion ? 0 : reducedScares ? ATTACH_FORWARD_GENTLE * smooth(p) : ATTACH_FORWARD * easeInCubic(p / 0.8);
      return {
        ...rest,
        forward: reach,
        lift: reducedMotion ? 0 : 0.15 * smooth(p),
        scale: reducedMotion ? 1 : 1 + 0.12 * smooth(p),
        reveal: CUT_FULL - (CUT_FULL + 0.1) * smooth((p - 0.45) / 0.55),
        dark: smooth((p - 0.2) / 0.6),
        opacity: 1 - smooth((p - 0.4) / 0.5),
        eyeMul: 1 + (reducedScares ? 0.3 : 1) * smooth(p / 0.4),
      };
    }
  }
}

function materialsOf(obj: Object3D): readonly Material[] {
  const mat = (obj as Object3D & { material?: Material | Material[] }).material;
  if (!mat) return [];
  return Array.isArray(mat) ? mat : [mat];
}

/** Each wraith's own copy of the statue's material, turned spectral. Stable (module level) for useManorModel. */
function spectralStatue(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof MeshStandardMaterial)) return;
    const m = o.material.clone();
    makeWraith(m, STATUE_MIN_Y, STATUE_HEIGHT);
    o.material = m;
    o.raycast = () => undefined;
  });
}

export function Ghost({ ctx, Feature, phase, phaseDurationSec }: GhostProps) {
  const high = ctx.quality === "High";
  // The statue never casts its own shadow: drawing its 27,739 triangles again
  // into the flashlight's shadow map would cost as much as a whole room of
  // props. An invisible shroud of the same size (ShadowProxy) casts it instead.
  const statue = useManorModel("gothic_statue", { castShadow: false, prepare: spectralStatue });
  const rim = useMemo(() => mutedColour(ctx.colour), [ctx.colour]);
  const eyeColour = useMemo(() => mutedColour(ctx.colour, 0.85), [ctx.colour]);

  const rootRef = useRef<Group>(null);
  const bodyRef = useRef<Group>(null);
  const eyeMatRefs = useRef<(MeshBasicMaterial | null)[]>([]);
  const voidRef = useRef<Mesh>(null);
  const shadowRef = useRef<Mesh>(null);
  const anim = useRef({ phase, t: 0, idle: 0, mistTime: 0 });
  const mistRef = useRef({ time: 0, ember: 0, fade: 0 });

  useFrame((_, delta) => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;
    const a = anim.current;
    const dt = Math.min(MAX_DELTA_SEC, Math.max(0, delta));
    if (a.phase !== phase) {
      a.phase = phase;
      a.t = 0;
    } else {
      a.t += dt;
    }
    if (!ctx.reducedMotion) {
      a.idle += dt;
      a.mistTime += dt;
    }

    const pose = wraithPose(phase, a.t, phaseDurationSec, ctx.reducedScares, ctx.reducedMotion);
    const bob = ctx.reducedMotion ? 0 : BOB_HEIGHT * Math.sin(a.idle * Math.PI * 2 * BOB_HZ);
    const sway = ctx.reducedMotion ? 0 : SWAY_ANGLE * Math.sin(a.idle * Math.PI * 2 * SWAY_HZ);

    root.position.set(0, GHOST_SHAPE.hoverHeight + pose.lift + bob, pose.forward);
    root.rotation.set(0, sway * 0.8, sway * 0.4);
    root.scale.setScalar(pose.scale);
    root.visible = pose.reveal > 0.001 && pose.dissolve < CUT_FULL - 0.001;

    const pulse = ctx.pulsing ? 1 + PULSE_DEPTH * Math.sin(a.idle * Math.PI * 2 * KILLER_PULSE_HZ) : 1;

    // The spectral body: cuts, rim, embers, darkness.
    body.traverse((obj) => {
      for (const m of materialsOf(obj)) {
        const u = wraithUniformsOf(m);
        if (!u) continue;
        u.uReveal.value = pose.reveal;
        u.uDissolve.value = pose.dissolve;
        u.uDark.value = pose.dark;
        u.uRim.value = (RIM_BASE + RIM_PER_GLOW * ctx.glow) * pulse;
        u.uRimColour.value.copy(rim);
        u.uEmber.value = pose.ember * (1 + ctx.glow);
        u.uTime.value = a.mistTime;
      }
    });

    // The face void goes with the head; the eyes burn in it.
    const headVisible = pose.reveal > 0.92 && pose.dissolve < 0.86;
    // The shadow only while the whole figure stands there (not while it forms, burns or lunges).
    if (shadowRef.current) shadowRef.current.visible = pose.reveal >= CUT_FULL - 0.01 && pose.dissolve <= 0.01 && pose.dark < 0.3;
    if (voidRef.current) voidRef.current.visible = headVisible;
    const eyes = (EYE_BASE + EYE_PER_GLOW * ctx.glow) * pulse * pose.eyeMul * (headVisible ? pose.opacity : 0);
    for (const m of eyeMatRefs.current) {
      if (!m) continue;
      m.color.copy(eyeColour).multiplyScalar(eyes);
      m.visible = eyes > 0.01;
    }

    // The mist thins as the body goes, but flares with embers while it burns.
    const mist = mistRef.current;
    mist.time = a.mistTime;
    mist.ember = pose.ember;
    mist.fade = phase === "dissolving" ? 1 - smooth((a.t / Math.max(0.01, phaseDurationSec) - 0.6) / 0.4) : Math.min(1, pose.reveal) * (1 - pose.dark);

    // The costume's feature fades with the body.
    root.traverse((obj) => {
      if (obj === body || isInside(obj, body)) return;
      for (const m of materialsOf(obj)) {
        if (m.userData.wraithPart === true) continue;
        let base = featureBaseOpacity.get(m);
        if (base === undefined) {
          base = m.opacity;
          featureBaseOpacity.set(m, base);
        }
        m.opacity = base * pose.opacity * (1 - pose.dark);
      }
    });
  });

  const [ox, oy, oz] = GHOST_SHAPE.modelOffset;
  const s = GHOST_SHAPE.modelScale;
  const eyeZ = EYE_Z;

  return (
    <group ref={rootRef} name="boss-ghost">
      <group ref={bodyRef} name="wraith-body" position={[ox, oy, oz]} scale={s}>
        <primitive object={statue} />
      </group>
      {/* The face: a pitch-dark void under the veil, and two pinpoint glints in it. */}
      <mesh
        ref={voidRef}
        name="wraith-face-void"
        position={[0, FACE_VOID.y, FACE_VOID.z]}
        scale={[FACE_VOID.halfX, FACE_VOID.halfY, FACE_VOID.halfZ]}
        raycast={() => undefined}
      >
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial color="#000000" userData={WRAITH_PART} />
      </mesh>
      {[-1, 1].map((side, i) => (
        <mesh
          key={side}
          name="wraith-eye"
          position={[side * GHOST_SHAPE.eyeSpacing, GHOST_SHAPE.eyeY, eyeZ]}
          raycast={() => undefined}
        >
          <sphereGeometry args={[GHOST_SHAPE.eyeRadius, 8, 6]} />
          <meshBasicMaterial
            ref={(m) => {
              eyeMatRefs.current[i] = m;
            }}
            color="#000000"
            userData={WRAITH_PART}
          />
        </mesh>
      ))}
      {/* The shadow it casts in the flashlight (High only): a plain shroud that draws nothing itself. */}
      {high && (
        <mesh ref={shadowRef} name="wraith-shadow" geometry={shroudGeometry()} castShadow raycast={() => undefined}>
          <meshBasicMaterial colorWrite={false} depthWrite={false} userData={WRAITH_PART} />
        </mesh>
      )}
      <WraithMist count={MIST_COUNT[ctx.quality]} colour={rim} stateRef={mistRef} radius={0.62} height={2.3} />
      <Feature {...ctx} />
    </group>
  );
}

/** Marks the wraith's own small parts, so the feature fade leaves them alone. */
const WRAITH_PART = { wraithPart: true } as const;

function isInside(obj: Object3D, ancestor: Object3D): boolean {
  for (let p = obj.parent; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

export default Ghost;
