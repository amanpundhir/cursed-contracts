"use client";

// DustMotes: fine dust floating in the air around the player (High quality
// only; the Scene does not mount it on Low or under reduced motion).
//
// One THREE.Points cloud with a small custom shader:
// - Each mote drifts slowly on its own path. The cloud wraps around the
//   camera (a box DUST_BOX_M wide centred on it), so there is always dust
//   nearby, wherever the player walks, with no CPU work per mote.
// - Motes are nearly invisible in the dark and light up inside the
//   flashlight's cone (the shader reads the beam's position and direction
//   from the flashlight's SpotLight), which makes the beam read as volumetric.
// Points are not triangles, so they add nothing to the triangle budget.

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, ShaderMaterial, Vector3, type Points, type SpotLight } from "three";

export interface DustMotesProps {
  /** The flashlight's SpotLight, read each frame for the beam. */
  lightRef: RefObject<SpotLight | null>;
}

const DUST_COUNT = 700;
/** Size of the box of dust around the camera, in metres. */
const DUST_BOX_M = 7;
const DUST_COLOUR = new Vector3(1.0, 0.92, 0.78);

/** Deterministic pseudo-random numbers, so the dust is the same every visit. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERTEX = /* glsl */ `
  attribute vec3 drift;
  attribute float phase;
  uniform float uTime;
  uniform float uBox;
  uniform vec3 uCamera;
  uniform vec3 uLightPos;
  uniform vec3 uLightDir;
  uniform float uCosOuter;
  uniform float uPixelRatio;
  varying float vBright;
  void main() {
    // Slow drift plus a little wobble, wrapped into a box around the camera.
    vec3 p = position + drift * uTime + 0.06 * vec3(sin(uTime * 0.7 + phase), sin(uTime * 0.5 + phase * 1.7), cos(uTime * 0.6 + phase));
    vec3 rel = mod(p - uCamera + 0.5 * uBox, uBox) - 0.5 * uBox;
    vec3 world = uCamera + rel;
    // Brightness: faint everywhere, bright inside the flashlight cone.
    vec3 toMote = world - uLightPos;
    float dist = length(toMote);
    float cosA = dot(toMote / max(dist, 1e-4), uLightDir);
    float inBeam = smoothstep(uCosOuter, mix(uCosOuter, 1.0, 0.55), cosA);
    float falloff = 1.0 / (1.0 + dist * dist * 0.35);
    vBright = 0.03 + 1.6 * inBeam * falloff;
    vec4 mv = viewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPixelRatio * (2.4 + fract(phase * 7.13) * 2.2) * (2.0 / max(-mv.z, 0.25)), 1.0, 9.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  varying float vBright;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColour * vBright * soft * 0.35, 1.0);
  }
`;

export default function DustMotes({ lightRef }: DustMotesProps) {
  const geometry = useMemo(() => {
    const rand = seeded(0xd057);
    const positions = new Float32Array(DUST_COUNT * 3);
    const drifts = new Float32Array(DUST_COUNT * 3);
    const phases = new Float32Array(DUST_COUNT);
    for (let i = 0; i < DUST_COUNT; i++) {
      positions[i * 3] = (rand() - 0.5) * DUST_BOX_M;
      positions[i * 3 + 1] = rand() * DUST_BOX_M;
      positions[i * 3 + 2] = (rand() - 0.5) * DUST_BOX_M;
      drifts[i * 3] = (rand() - 0.5) * 0.06;
      drifts[i * 3 + 1] = (rand() - 0.6) * 0.03;
      drifts[i * 3 + 2] = (rand() - 0.5) * 0.06;
      phases[i] = rand() * Math.PI * 2;
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("drift", new BufferAttribute(drifts, 3));
    g.setAttribute("phase", new BufferAttribute(phases, 1));
    return g;
  }, []);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uBox: { value: DUST_BOX_M },
          uCamera: { value: new Vector3() },
          uLightPos: { value: new Vector3() },
          uLightDir: { value: new Vector3(0, 0, -1) },
          uCosOuter: { value: Math.cos(0.4) },
          uPixelRatio: { value: 1 },
          uColour: { value: DUST_COLOUR },
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  const pointsRef = useRef<Points>(null);
  useFrame((state, delta) => {
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    const u = mat.uniforms;
    u.uTime.value += Math.min(0.1, Math.max(0, delta));
    (u.uCamera.value as Vector3).copy(state.camera.position);
    u.uPixelRatio.value = state.gl.getPixelRatio();
    const light = lightRef.current;
    if (light) {
      (u.uLightPos.value as Vector3).copy(light.position);
      (u.uLightDir.value as Vector3).copy(light.target.position).sub(light.position).normalize();
      u.uCosOuter.value = Math.cos(light.angle);
    }
  });

  // frustumCulled off: the cloud follows the camera in the shader, so its
  // bounding sphere (around the origin) says nothing about where it is drawn.
  return <points ref={pointsRef} name="dust-motes" geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />;
}
