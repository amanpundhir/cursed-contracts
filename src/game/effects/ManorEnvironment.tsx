"use client";

// ManorEnvironment: a very dim, moody image-based light for the haunted house,
// so brass, wood grain and normal maps catch faint, real reflections in the dark.
//
// Built once from a tiny scene of soft light panels (a cold window high on one
// side, a warm lamp glow low on the other, a faint ceiling) and baked by
// three's PMREMGenerator into scene.environment at MANOR_ENVIRONMENT_INTENSITY.
// No HDR file and no network request; nothing per frame. Removed (and its
// render target freed) when the component unmounts.

import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import {
  CircleGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  type Texture,
  type WebGLRenderer,
} from "three";

/** How strongly the dim environment lights and reflects in every PBR surface. */
export const MANOR_ENVIRONMENT_INTENSITY = 0.12;

interface Panel {
  shape: "rect" | "circle";
  colour: string;
  /** Brightness of the panel (HDR: above 1 is brighter than white). */
  intensity: number;
  position: [number, number, number];
  rotation: [number, number, number];
  size: [number, number];
}

const PANELS: readonly Panel[] = [
  { shape: "rect", colour: "#9fb2d9", intensity: 1.4, position: [-4, 3, -2], rotation: [0, Math.PI / 2, 0], size: [3, 1.5] },
  { shape: "rect", colour: "#ffb06a", intensity: 1.1, position: [4, 1, 2], rotation: [0, -Math.PI / 2, 0], size: [2, 1] },
  { shape: "circle", colour: "#d8c6a8", intensity: 0.5, position: [0, 5, 0], rotation: [Math.PI / 2, 0, 0], size: [1.5, 1.5] },
];

/** Bakes the light panels into a pre-filtered environment map. */
function bakeEnvironment(gl: WebGLRenderer): { texture: Texture; dispose(): void } {
  const pmrem = new PMREMGenerator(gl);
  const scene = new Scene();
  scene.background = new Color("#020203");
  const owned: { dispose(): void }[] = [];
  for (const p of PANELS) {
    const geometry = p.shape === "rect" ? new PlaneGeometry(p.size[0], p.size[1]) : new CircleGeometry(p.size[0], 24);
    const material = new MeshBasicMaterial({ color: new Color(p.colour).multiplyScalar(p.intensity), side: DoubleSide });
    const mesh = new Mesh(geometry, material);
    mesh.position.set(...p.position);
    mesh.rotation.set(...p.rotation);
    scene.add(mesh);
    owned.push(geometry, material);
  }
  const target = pmrem.fromScene(scene, 0, 0.1, 50);
  for (const o of owned) o.dispose();
  pmrem.dispose();
  return { texture: target.texture, dispose: () => target.dispose() };
}

/** Puts an environment on the scene and returns how to put the old one back. */
function applyEnvironment(scene: Scene, texture: Texture, intensity: number): () => void {
  const before = { environment: scene.environment, intensity: scene.environmentIntensity };
  scene.environment = texture;
  scene.environmentIntensity = intensity;
  return () => {
    if (scene.environment === texture) {
      scene.environment = before.environment;
      scene.environmentIntensity = before.intensity;
    }
  };
}

export default function ManorEnvironment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const env = bakeEnvironment(gl);
    const restore = applyEnvironment(scene, env.texture, MANOR_ENVIRONMENT_INTENSITY);
    return () => {
      restore();
      env.dispose();
    };
  }, [gl, scene]);
  return null;
}
