"use client";

// Flashlight: the torch in the player's hand (Requirements 10.2, 10.3, 31.7).
// It is what makes the wall notices readable in the dark house; the HUD's
// "Read the walls" list gives the same text to every player.
//
// The hand rig, every frame, after GuidedCamera has placed the camera:
// - The real `vintage_flashlight` glTF model (manorAssets.ts) sits in the
//   lower right of the view (HAND_LENS_OFFSET, handRig.ts). It turns towards
//   the aim point with a short lag (HAND_FOLLOW_RATE), so it sways a little
//   behind mouse look, and the view bobs gently while the player walks
//   (stepBob / bobOffset; the bob moves the camera itself). Both are off under
//   reduced motion: the torch then points straight at the aim point.
// - Aim point: the ray through the pointer, or the screen centre while the
//   pointer is locked or idle (flashlightAim.ts). Indoors it ends on the wall
//   of the space's box (distanceToWall), so the beam lands on what the
//   crosshair shows; outdoors it is AIM_DISTANCE metres away.
// - Near a wall the hand pulls back towards the eye (handRetract), so the
//   torch never pokes through it.
// - The SpotLight and a faint volumetric cone start at the lens. The light
//   casts soft shadows on High quality only (the Canvas shadow map is off on
//   Low). The torch model itself casts none: the light sits in it.
// - A tiny warm fill light near the lens lets the brass and the glass read.
//
// Nothing in the rig can be hit by a raycast, so it never blocks the
// crosshair or a click. The model suspends while it loads (the Scene's
// <Suspense> holds the place until it is ready).

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  ShaderMaterial,
  Vector3,
  Matrix4,
  type SpotLight,
} from "three";
import type { LookState, PointerNdc, PointerSample } from "@/game/camera/mouseLook";
import { WALK_BOUNDS, type WalkObstacle } from "@/game/camera/walk";
import type { CameraSpace } from "@/game/camera/viewpoints";
import DustMotes from "@/game/effects/DustMotes";
import { AIM_CENTRE, flashlightAimNdc, followAim } from "@/game/effects/flashlightAim";
import {
  BOB_REST,
  HAND_FOLLOW_RATE,
  HAND_LENS_OFFSET,
  HAND_WALL_MARGIN_M,
  bobOffset,
  distanceToBox,
  distanceToWall,
  handRetract,
  stepBob,
  wallBox,
  type BobState,
} from "@/game/effects/handRig";
import { ignoreRaycasts, useManorModel } from "@/game/effects/manorAssets";

export interface FlashlightProps {
  /** The pointer GuidedCamera tracks over the canvas (shared with Mouse_Look). */
  pointerRef: RefObject<PointerSample | null>;
  /** Shared look state: while `locked`, the beam points down the view; `walking` drives the bob. */
  lookRef: RefObject<LookState>;
  /** Reduced_Motion: no sway, no bob, and the beam jumps to the pointer. */
  reducedMotion: boolean;
  /** The space the camera is in (its walls stop the beam and push the hand back). */
  space: CameraSpace;
  /** Soft shadows from the beam (High quality). */
  shadows: boolean;
  /** Dust motes floating in the beam (High quality, no reduced motion). */
  dust: boolean;
  /** Large props in this space (camera/walk.ts): the hand pulls back from them as from a wall. */
  obstacles?: readonly WalkObstacle[];
}

const NO_OBSTACLES: readonly WalkObstacle[] = [];

/** Warm white, like an old torch bulb. */
export const FLASHLIGHT_COLOUR = "#ffe2b8";
/** Luminous intensity in candela (physically based lights, decay 2). */
export const FLASHLIGHT_INTENSITY = 42;
/** Half-angle of the cone, in radians (about 21°). */
export const FLASHLIGHT_ANGLE = 0.37;
/** Share of the cone that fades softly towards its edge. */
export const FLASHLIGHT_PENUMBRA = 0.65;
export const FLASHLIGHT_DECAY = 2;
/** Beyond this distance the beam adds nothing (the hallway end wall is 10 m away). */
export const FLASHLIGHT_DISTANCE = 18;
/** Aim distance where there are no walls (the entrance), in metres. */
const AIM_DISTANCE = 6;
/** The aim point is never nearer or further than this, so the torch never turns sharply. */
const MIN_AIM_M = 0.9;
const MAX_AIM_M = 9;
/** Shadow map size of the beam on High quality (soft enough in the dark, cheap on laptops). */
const SHADOW_MAP_PX = 512;

/** The model's lens in its own frame (it points along +z; measured from the glTF bounds). */
const MODEL_LENS: readonly [number, number, number] = [0, 0.106, 0.153];
const MODEL_SCALE = 0.72;
/** The volumetric cone: how far it reaches and how bright it is. */
const CONE_LENGTH_M = 4.2;
const CONE_START_RADIUS_M = 0.035;
const CONE_INTENSITY = 0.055;

const CONE_VERTEX = /* glsl */ `
  uniform float uLength;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    vAlong = clamp(-position.z / uLength, 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormalV = normalize(normalMatrix * normal);
    vViewV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const CONE_FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uIntensity;
  varying float vAlong;
  varying vec3 vNormalV;
  varying vec3 vViewV;
  void main() {
    // Brightest along the axis (surface seen face-on), fading to the rim and along the length.
    float facing = pow(abs(dot(normalize(vNormalV), normalize(vViewV))), 2.0);
    float along = pow(1.0 - vAlong, 1.6) * smoothstep(0.0, 0.08, vAlong);
    gl_FragColor = vec4(uColour * uIntensity * facing * along, 1.0);
  }
`;

/** Lens glow and no raycasts, for this hand's own copy of the model. */
function prepareTorch(root: Object3D): void {
  ignoreRaycasts(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.frustumCulled = false; // always in view; skips a bounds test per frame
    const m = o.material;
    if ((m instanceof MeshPhysicalMaterial || m instanceof MeshStandardMaterial) && m.name.endsWith("_glass")) {
      const glass = m.clone();
      glass.emissive.set(FLASHLIGHT_COLOUR);
      glass.emissiveIntensity = 3;
      o.material = glass;
    }
  });
}

export default function Flashlight({
  pointerRef,
  lookRef,
  reducedMotion,
  space,
  shadows,
  dust,
  obstacles = NO_OBSTACLES,
}: FlashlightProps) {
  const torch = useManorModel("vintage_flashlight", { castShadow: false, receiveShadow: false, prepare: prepareTorch });

  const lightRef = useRef<SpotLight>(null);
  const rigRef = useRef<Group>(null);
  const target = useMemo(() => new Object3D(), []);
  const aimRef = useRef<PointerNdc>({ ...AIM_CENTRE });
  const bobRef = useRef<BobState>({ ...BOB_REST });
  const scratch = useMemo(
    () => ({ dir: new Vector3(), lens: new Vector3(), aim: new Vector3(), m: new Matrix4(), q: new Quaternion(), up: new Vector3(0, 1, 0) }),
    [],
  );

  const coneGeometry = useMemo(() => {
    const g = new CylinderGeometry(CONE_START_RADIUS_M, Math.tan(FLASHLIGHT_ANGLE) * CONE_LENGTH_M, CONE_LENGTH_M, 28, 1, true);
    // Narrow end at the lens (origin), wide end CONE_LENGTH_M ahead along -z.
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, -CONE_LENGTH_M / 2);
    return g;
  }, []);
  const coneMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: CONE_VERTEX,
        fragmentShader: CONE_FRAGMENT,
        uniforms: {
          uLength: { value: CONE_LENGTH_M },
          uColour: { value: new Vector3(1, 0.88, 0.7) },
          uIntensity: { value: CONE_INTENSITY },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
      }),
    [],
  );

  // Passed as props, so R3F leaves them to us.
  useEffect(
    () => () => {
      coneGeometry.dispose();
      coneMaterial.dispose();
    },
    [coneGeometry, coneMaterial],
  );

  useFrame((state, delta) => {
    const light = lightRef.current;
    const rig = rigRef.current;
    if (light === null || rig === null) return;
    const camera = state.camera;
    const { dir, lens, aim, m, q, up } = scratch;

    // Head bob: moves the camera itself, only while the player walks.
    bobRef.current = stepBob(bobRef.current, lookRef.current.walking === true, delta, reducedMotion);
    const [bobX, bobY] = bobOffset(bobRef.current);
    if (bobX !== 0 || bobY !== 0) {
      camera.position.add(dir.set(bobX, bobY, 0).applyQuaternion(camera.quaternion));
      camera.updateMatrixWorld();
    }

    // Aim ray: through the pointer, or the centre while locked or idle.
    const want = flashlightAimNdc(pointerRef.current, performance.now(), lookRef.current.locked);
    aimRef.current = followAim(aimRef.current, want, delta, reducedMotion);
    dir.set(aimRef.current.x, aimRef.current.y, 0.5).unproject(camera).sub(camera.position);
    if (dir.lengthSq() > 0) dir.normalize();

    const bounds = WALK_BOUNDS[space];
    let aimDistance = AIM_DISTANCE;
    let retract = 0;
    if (bounds) {
      const walls = wallBox(bounds);
      const flat = Math.hypot(dir.x, dir.z);
      const toWall = flat > 1e-6 ? distanceToWall(walls, camera.position.x, camera.position.z, dir.x / flat, dir.z / flat) / flat : Infinity;
      aimDistance = toWall;
      // The nearest thing straight ahead of the view (a wall with its door
      // frames, or a large prop) decides how far the hand pulls back. Both the
      // view and the hand's own side are checked, so a frame just right of
      // the crosshair counts too.
      const fwd = lens.set(0, 0, -1).applyQuaternion(camera.quaternion);
      const fFlat = Math.hypot(fwd.x, fwd.z);
      if (fFlat > 1e-6) {
        const fx = fwd.x / fFlat;
        const fz = fwd.z / fFlat;
        const near = wallBox(bounds, HAND_WALL_MARGIN_M);
        // The hand sits HAND_LENS_OFFSET[0] to the right of the eye: (fz, -fx) is "right" on the floor.
        const hx = camera.position.x - fz * HAND_LENS_OFFSET[0];
        const hz = camera.position.z + fx * HAND_LENS_OFFSET[0];
        let ahead = Math.min(
          distanceToWall(near, camera.position.x, camera.position.z, fx, fz),
          distanceToWall(near, hx, hz, fx, fz),
        );
        for (const box of obstacles) {
          ahead = Math.min(ahead, distanceToBox(box, camera.position.x, camera.position.z, fx, fz), distanceToBox(box, hx, hz, fx, fz));
        }
        retract = handRetract(ahead);
      }
    }
    aimDistance = Math.min(MAX_AIM_M, Math.max(MIN_AIM_M, aimDistance));
    aim.copy(camera.position).addScaledVector(dir, aimDistance);

    // The lens in the world: lower right of the view, pulled back near walls.
    lens.set(HAND_LENS_OFFSET[0], HAND_LENS_OFFSET[1] - retract * 0.25, HAND_LENS_OFFSET[2] + retract);
    camera.localToWorld(lens);
    rig.position.copy(lens);

    // Turn the torch (its -z) towards the aim point, with a little lag.
    m.lookAt(lens, aim, up);
    q.setFromRotationMatrix(m);
    if (reducedMotion) rig.quaternion.copy(q);
    else rig.quaternion.slerp(q, 1 - Math.exp(-HAND_FOLLOW_RATE * Math.min(0.1, Math.max(0, delta))));
    rig.updateMatrixWorld();

    // The beam leaves the lens along the torch's own axis.
    light.position.copy(lens);
    target.position.copy(lens).add(dir.set(0, 0, -aimDistance).applyQuaternion(rig.quaternion));
    target.updateMatrixWorld();
  });

  return (
    <>
      <primitive object={target} />
      <spotLight
        ref={lightRef}
        name="flashlight"
        color={FLASHLIGHT_COLOUR}
        intensity={FLASHLIGHT_INTENSITY}
        angle={FLASHLIGHT_ANGLE}
        penumbra={FLASHLIGHT_PENUMBRA}
        decay={FLASHLIGHT_DECAY}
        distance={FLASHLIGHT_DISTANCE}
        target={target}
        castShadow={shadows}
        shadow-mapSize={[SHADOW_MAP_PX, SHADOW_MAP_PX]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.035}
        shadow-camera-near={0.15}
        shadow-camera-far={FLASHLIGHT_DISTANCE}
      />
      <group ref={rigRef} name="flashlight-hand">
        {/* The model is turned to point along -z and moved so its lens is at the rig's origin. */}
        <group rotation={[0, Math.PI, 0]} scale={MODEL_SCALE}>
          <primitive object={torch} position={[-MODEL_LENS[0], -MODEL_LENS[1], -MODEL_LENS[2]]} />
        </group>
        <mesh name="flashlight-cone" geometry={coneGeometry} material={coneMaterial} raycast={() => null} renderOrder={2} />
        <pointLight color={FLASHLIGHT_COLOUR} intensity={0.012} distance={0.8} decay={2} position={[0, 0.05, -0.05]} />
      </group>
      {dust && <DustMotes lightRef={lightRef} />}
    </>
  );
}
