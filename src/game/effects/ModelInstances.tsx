"use client";

// ModelInstances: many copies of one CC0 glTF model (chairs round a table,
// frames along a gallery, barrels in a cellar, books on a shelf) drawn as
// THREE.InstancedMesh, one draw call per part of the model instead of one per
// copy. Triangles are still counted per copy, so keep counts modest.
//
// The model comes from manorAssets.ts (it suspends while it loads). The
// instanced meshes share the cached geometry and materials; only their own
// instance buffers are made here, and they are freed on unmount or when the
// transforms change.

import { useEffect, useMemo } from "react";
import { Euler, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Object3D } from "three";
import { useManorModel, type ManorModelId } from "@/game/effects/manorAssets";

export interface ModelTransform {
  position: readonly [number, number, number];
  /** Euler angles in radians; a number is a yaw about +y. Default 0. */
  rotation?: readonly [number, number, number] | number;
  /** Uniform or per-axis scale. Default 1. */
  scale?: number | readonly [number, number, number];
}

export interface ModelInstancesProps {
  id: ManorModelId;
  transforms: readonly ModelTransform[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /**
   * Keep only some of the model's meshes (by node name), e.g. a few books of
   * a set. Must be a stable function (module level). Default: every mesh.
   */
  include?: (meshName: string) => boolean;
  /** Adjusts this copy of the model first (see useManorModel). Must be stable. */
  prepare?: (root: Object3D) => void;
  name?: string;
}

function matrixOf(t: ModelTransform): Matrix4 {
  const r = t.rotation ?? 0;
  const euler = typeof r === "number" ? new Euler(0, r, 0) : new Euler(r[0], r[1], r[2]);
  const s = t.scale ?? 1;
  const scale = typeof s === "number" ? new Vector3(s, s, s) : new Vector3(s[0], s[1], s[2]);
  return new Matrix4().compose(new Vector3(...t.position), new Quaternion().setFromEuler(euler), scale);
}

export default function ModelInstances({
  id,
  transforms,
  castShadow = false,
  receiveShadow = true,
  include,
  prepare,
  name,
}: ModelInstancesProps) {
  const model = useManorModel(id, { castShadow, receiveShadow, prepare });

  const group = useMemo(() => {
    const out = new Group();
    out.name = name ?? `${id}-instances`;
    if (transforms.length === 0) return out;
    model.updateMatrixWorld(true);
    const placed = transforms.map(matrixOf);
    const m = new Matrix4();
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      if (include && !include(o.name)) return;
      const inst = new InstancedMesh(o.geometry, o.material, placed.length);
      placed.forEach((p, i) => inst.setMatrixAt(i, m.multiplyMatrices(p, o.matrixWorld)));
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = castShadow;
      inst.receiveShadow = receiveShadow;
      inst.raycast = () => undefined;
      out.add(inst);
    });
    return out;
  }, [model, transforms, castShadow, receiveShadow, include, name, id]);

  useEffect(
    () => () => {
      for (const child of group.children) if (child instanceof InstancedMesh) child.dispose();
    },
    [group],
  );

  return <primitive object={group} />;
}
