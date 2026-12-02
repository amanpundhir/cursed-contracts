// The faint light that leaks from a waiting room: low floor mist in front of
// the door and a thin sliver of light in the dark gap beside the ajar leaf.
// Two additive ShaderMaterials (noise-driven, fogged like the rest of the
// scene). No React here; Door.tsx makes one of each per door, drives
// `uStrength` and `uTime`, and disposes them.
//
// They add light, never cover anything, write no depth, and are never hit by
// raycasts (Door.tsx gives their meshes an empty raycast).

import { AdditiveBlending, Color, ShaderMaterial, UniformsLib, UniformsUtils } from "three";

const NOISE = /* glsl */ `
  float ccHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float ccNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(ccHash(i), ccHash(i + vec2(1.0, 0.0)), u.x), mix(ccHash(i + vec2(0.0, 1.0)), ccHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float ccFbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * ccNoise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`;

const VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/**
 * Floor mist. uv.y = 1 at the door, 0 out in the corridor. A soft pool under
 * the whole door, stronger in front of the gap (uv.x = uGap).
 */
const MIST_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  uniform vec3 uColour;
  uniform float uStrength;
  uniform float uTime;
  uniform float uGap;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    float n = ccFbm(vUv * vec2(4.0, 3.0) + vec2(uTime * 0.04, -uTime * 0.07));
    float fromDoor = smoothstep(0.0, 1.0, vUv.y);
    float underDoor = 1.0 - smoothstep(0.32, 0.5, abs(vUv.x - 0.5));
    float atGap = exp(-pow((vUv.x - uGap) * 5.0, 2.0));
    float sides = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
    float a = fromDoor * fromDoor * sides * (0.35 * underDoor + atGap) * (0.25 + 0.75 * n) * uStrength;
    gl_FragColor = vec4(uColour * a, 1.0);
    #include <fog_fragment>
  }
`;

/** The sliver of light in the gap: brightest at the opening edge (uv.x = uEdge), fading up and down. */
const CRACK_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  uniform vec3 uColour;
  uniform float uStrength;
  uniform float uTime;
  uniform float uEdge;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    float edge = exp(-abs(vUv.x - uEdge) * 9.0);
    float height = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
    float n = 0.7 + 0.3 * ccFbm(vec2(vUv.x * 3.0, vUv.y * 6.0 - uTime * 0.05));
    float a = edge * height * n * uStrength;
    gl_FragColor = vec4(uColour * a, 1.0);
    #include <fog_fragment>
  }
`;

function glowMaterial(fragmentShader: string, colour: string, extra: Record<string, { value: number }>): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader,
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        uColour: { value: new Color(colour) },
        uStrength: { value: 0 },
        uTime: { value: 0 },
        ...extra,
      },
    ]),
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: true,
  });
}

/** Floor mist for one door. `gapU` is the gap's position across the mist plane (0 … 1). */
export function createDoorMist(colour: string, gapU: number): ShaderMaterial {
  return glowMaterial(MIST_FRAGMENT, colour, { uGap: { value: gapU } });
}

/** The light sliver for one door. `edgeU` is the opening edge's position across the sliver plane (0 … 1). */
export function createDoorCrack(colour: string, edgeU: number): ShaderMaterial {
  return glowMaterial(CRACK_FRAGMENT, colour, { uEdge: { value: edgeU } });
}

/**
 * The monster colour, pulled towards grey and darkened: mist and light spill
 * should hint at the colour, never shine like neon.
 */
export function eerieTint(hex: string, keep = 0.55): string {
  const c = new Color(hex);
  const grey = (c.r + c.g + c.b) / 3;
  c.setRGB(grey + (c.r - grey) * keep, grey + (c.g - grey) * keep, grey + (c.b - grey) * keep);
  return `#${c.getHexString()}`;
}
