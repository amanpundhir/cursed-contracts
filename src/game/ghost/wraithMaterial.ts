// The wraith's spectral material: a dark obsidian / charcoal PBR surface with
// custom GLSL added through onBeforeCompile (no other shader library).
//
// - Noise dissolve. `uReveal` cuts the body from the top: only the part below
//   that height (0 = hem, 1 = crown, in the body's own height) is drawn, with a
//   noisy, smoking edge. `uDissolve` cuts from the bottom: the part below it
//   is gone, and the edge glows like embers in the rim colour. So a rise is
//   uReveal 0 → 1.2, a banish is uDissolve 0 → 1.2, and a lunge into the dark
//   is uReveal 1.2 → 0 with `uDark` rising. Both edges use 3D noise in the
//   object's own space, so the pattern sticks to the robe as it moves.
// - A tattered hem: the lowest few centimetres are always eaten away by noise.
// - Fresnel rim: a faint glow at the silhouette in the muted monster colour,
//   `uRim` strong (Haunting < Curse < Killer). Never flat neon paint.
// - `uDark` (0 … 1) pulls the whole surface to black (the lunge).
//
// Everything stays opaque and depth-writing (fragments are discarded, not
// blended), so the wraith never sorts wrongly against the room.
//
// One shader program for every wraith: the uniforms live in
// material.userData.wraith, and customProgramCacheKey is constant.

import { Color, MeshStandardMaterial, type Material, type WebGLProgramParametersWithUniforms } from "three";

export interface WraithUniforms {
  uReveal: { value: number };
  uDissolve: { value: number };
  uDark: { value: number };
  uRim: { value: number };
  uRimColour: { value: Color };
  uEmber: { value: number };
  uTime: { value: number };
  /** The body's lowest y and its height, in the geometry's own units, to normalise height. */
  uMinY: { value: number };
  uHeight: { value: number };
}

const NOISE_GLSL = /* glsl */ `
  float wHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float wNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), u.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), u.x), u.y),
      mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), u.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), u.x), u.y),
      u.z);
  }
  float wFbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) { v += a * wNoise(p); p *= 2.07; a *= 0.5; }
    return v;
  }
`;

const VERTEX_DECL = /* glsl */ `
  varying vec3 vWraithPos;
`;

const FRAGMENT_DECL = /* glsl */ `
  uniform float uReveal;
  uniform float uDissolve;
  uniform float uDark;
  uniform float uRim;
  uniform vec3 uRimColour;
  uniform float uEmber;
  uniform float uTime;
  uniform float uMinY;
  uniform float uHeight;
  varying vec3 vWraithPos;
  ${NOISE_GLSL}
`;

/** Runs first in main(): cuts the body by height and noise, and works out the glowing edges. */
const FRAGMENT_CUT = /* glsl */ `
  float wH = (vWraithPos.y - uMinY) / max(uHeight, 1e-4);
  float wN = wFbm(vWraithPos * 7.0 + vec3(0.0, -uTime * 0.25, 0.0));
  // Top cut (rise / lunge): drawn below uReveal, with a noisy, smoking edge.
  float wTop = uReveal - wH + (wN - 0.5) * 0.22;
  // Bottom cut (banish): drawn above uDissolve.
  float wBottom = wH - uDissolve + (wN - 0.5) * 0.22;
  // The hem is always tattered.
  float wHem = wH - (0.035 + 0.05 * wN);
  if (wTop < 0.0 || wBottom < 0.0 || wHem < 0.0) discard;
  float wEdge = 1.0 - smoothstep(0.0, 0.05, min(wTop, wBottom));
  float wEmberEdge = (1.0 - smoothstep(0.0, 0.06, wBottom)) * step(0.001, uDissolve);
`;

/** Runs before the final write: rim light, glowing edges, and the pull to black. */
const FRAGMENT_LIGHT = /* glsl */ `
  float wFacing = abs(dot(normal, normalize(vViewPosition)));
  float wFresnel = pow(1.0 - wFacing, 3.0);
  outgoingLight *= (1.0 - uDark);
  outgoingLight += uRimColour * (wFresnel * uRim * (1.0 - uDark) + wEdge * 0.6 * uRim);
  outgoingLight += uRimColour * wEmberEdge * uEmber;
  #include <opaque_fragment>
`;

function patch(shader: WebGLProgramParametersWithUniforms, uniforms: WraithUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = VERTEX_DECL + shader.vertexShader.replace(
    "#include <begin_vertex>",
    "#include <begin_vertex>\n  vWraithPos = position;",
  );
  shader.fragmentShader = FRAGMENT_DECL + shader.fragmentShader
    .replace("void main() {", `void main() {\n${FRAGMENT_CUT}`)
    .replace("#include <opaque_fragment>", FRAGMENT_LIGHT);
}

function cacheKey(): string {
  return "manor-wraith";
}

export function wraithUniforms(minY: number, height: number): WraithUniforms {
  return {
    uReveal: { value: 1.2 },
    uDissolve: { value: 0 },
    uDark: { value: 0 },
    uRim: { value: 0.5 },
    uRimColour: { value: new Color("#7a7f8c") },
    uEmber: { value: 0 },
    uTime: { value: 0 },
    uMinY: { value: minY },
    uHeight: { value: height },
  };
}

/**
 * Turns `material` (a MeshStandardMaterial, e.g. the statue's own, cloned)
 * into the wraith material: near-black charcoal over its own texture detail,
 * and the dissolve / rim shader. Returns the uniforms (also in
 * material.userData.wraith) so the Ghost can drive them every frame.
 */
export function makeWraith(material: MeshStandardMaterial, minY: number, height: number): WraithUniforms {
  const uniforms = wraithUniforms(minY, height);
  material.color.set("#2a2a2f");
  material.roughness = 0.72;
  material.metalness = 0.15;
  material.envMapIntensity = 0.6;
  material.userData.wraith = uniforms;
  material.onBeforeCompile = (shader) => patch(shader, uniforms);
  material.customProgramCacheKey = cacheKey;
  material.needsUpdate = true;
  return uniforms;
}

/** The wraith uniforms on a material, if it is one. */
export function wraithUniformsOf(material: Material): WraithUniforms | null {
  const u = (material.userData as { wraith?: WraithUniforms }).wraith;
  return u ?? null;
}

/**
 * The monster colour pulled towards grey: the rim and eyes hint at the colour
 * without ever reading as neon.
 */
export function mutedColour(hex: string, keep = 0.65): Color {
  const c = new Color(hex);
  const grey = (c.r + c.g + c.b) / 3;
  return c.setRGB(grey + (c.r - grey) * keep, grey + (c.g - grey) * keep, grey + (c.b - grey) * keep);
}
