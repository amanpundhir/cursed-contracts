"use client";

// WraithMist: the ash, smoke and embers that swirl around a wraith.
//
// One THREE.Points cloud with a small shader, three kinds of particle:
// - smoke: large, soft, near-black puffs low around the robe, slowly turning;
// - ash: small grey flakes rising and spiralling up the body;
// - embers: a few tiny sparks in the muted monster colour (bright enough to
//   bloom a little), more of them while the wraith burns away (`ember`).
// Motion is computed in the shader from one time uniform, so there is no
// per-particle CPU work. The Ghost passes `time`, which it stops under
// reduced motion: the mist then hangs still. On Low quality the Ghost asks
// for fewer particles (or none).
//
// Points are not triangles, so they add nothing to the triangle budget.

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, Color, NormalBlending, ShaderMaterial, type Points } from "three";

export interface WraithMistProps {
  /** How many particles (0 draws nothing). */
  count: number;
  /** The muted monster colour, for embers and the smoke's faint tint. */
  colour: Color;
  /** Read every frame: seconds of mist motion (frozen under reduced motion), ember boost 0 … 1, fade 0 … 1. */
  stateRef: RefObject<{ time: number; ember: number; fade: number }>;
  /** Radius of the swirl at the hem, in metres. */
  radius?: number;
  /** How high the ash rises, in metres. */
  height?: number;
}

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

const VERTEX = /* glsl */ `
  attribute vec4 seed;   // x: angle, y: radius share, z: phase, w: kind (0 smoke, 1 ash, 2 ember)
  uniform float uTime;
  uniform float uRadius;
  uniform float uHeight;
  uniform float uPixelRatio;
  uniform float uEmber;
  varying float vKind;
  varying float vLife;
  void main() {
    float kind = seed.w;
    vKind = kind;
    float speed = kind < 0.5 ? 0.05 : (kind < 1.5 ? 0.12 : 0.22 + uEmber * 0.3);
    float life = fract(seed.z + uTime * speed);
    vLife = life;
    float y = kind < 0.5 ? 0.05 + life * 0.6 : life * uHeight;
    float r = uRadius * (kind < 0.5 ? (0.7 + seed.y * 0.6) : (0.35 + seed.y * 0.75) * (1.0 - life * 0.45));
    float a = seed.x + uTime * (kind < 0.5 ? 0.15 : 0.45) + life * 2.2;
    vec3 p = vec3(cos(a) * r, y, sin(a) * r * 0.8 - 0.15);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = kind < 0.5 ? 110.0 : (kind < 1.5 ? 7.0 : 4.0);
    gl_PointSize = clamp(uPixelRatio * size * (1.0 / max(-mv.z, 0.3)), 1.0, kind < 0.5 ? 220.0 : 14.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColour;
  uniform float uEmber;
  uniform float uFade;
  varying float vKind;
  varying float vLife;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    float lifeFade = sin(vLife * 3.14159);
    vec3 colour;
    float alpha;
    if (vKind < 0.5) {
      colour = mix(vec3(0.012, 0.011, 0.014), uColour * 0.05, 0.5);
      alpha = soft * soft * 0.22 * lifeFade;
    } else if (vKind < 1.5) {
      colour = vec3(0.09, 0.085, 0.08);
      alpha = soft * 0.55 * lifeFade;
    } else {
      colour = uColour * (2.5 + uEmber * 4.0);
      alpha = soft * (0.35 + uEmber * 0.6) * lifeFade;
    }
    gl_FragColor = vec4(colour, alpha * uFade);
  }
`;

export default function WraithMist({ count, colour, stateRef, radius = 0.6, height = 2.4 }: WraithMistProps) {
  const pointsRef = useRef<Points>(null);
  const geometry = useMemo(() => {
    const rand = seeded(0x5a17 + count);
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const r = rand();
      // 30 % smoke, 55 % ash, 15 % embers.
      const kind = r < 0.3 ? 0 : r < 0.85 ? 1 : 2;
      seeds.set([rand() * Math.PI * 2, rand(), rand(), kind], i * 4);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(positions, 3));
    g.setAttribute("seed", new BufferAttribute(seeds, 4));
    return g;
  }, [count]);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uRadius: { value: radius },
          uHeight: { value: height },
          uPixelRatio: { value: 1 },
          uEmber: { value: 0 },
          uFade: { value: 1 },
          uColour: { value: colour.clone() },
        },
      }),
    [radius, height, colour],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((state) => {
    const mat = pointsRef.current?.material;
    if (!(mat instanceof ShaderMaterial)) return;
    const s = stateRef.current;
    mat.uniforms.uTime.value = s.time;
    mat.uniforms.uEmber.value = s.ember;
    mat.uniforms.uFade.value = s.fade;
    mat.uniforms.uPixelRatio.value = state.gl.getPixelRatio() * (state.size.height / 800);
  });

  if (count <= 0) return null;
  // frustumCulled off: the particles are placed in the shader, so the empty position buffer says nothing about their bounds.
  return <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} raycast={() => null} renderOrder={3} />;
}
