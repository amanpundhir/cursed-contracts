// manorAssets: the only door to the local CC0 Poly Haven files in
// public/textures/ and public/models/ (see ASSETS-LICENSES.md and
// scripts/fetch-polyhaven-assets.mjs). Everything is same-origin, so the game
// makes no request to another origin at runtime.
//
// - PBR textures: usePbrTextures(id, repeat) gives the diffuse, OpenGL normal
//   and roughness maps of one texture set. ManorTextureLoader prepares each
//   file once as it loads: RepeatWrapping on both axes, sRGB colour space for
//   the diffuse map, linear (NoColorSpace) data for the normal and roughness
//   maps, mipmaps and anisotropic filtering. The loaded textures are cached by
//   R3F's useLoader (one download and one GPU upload per file). Each caller
//   gets clones with its own `repeat`; clones share the image Source, so
//   three.js uploads it once, and a clone's dispose() only drops its share.
// - glTF models: useManorModel(id) loads <id>_1k.gltf with three's GLTFLoader
//   through R3F's useLoader. No Draco or Meshopt decoder is set up: the Poly
//   Haven files use neither (and drei's Draco default would fetch a decoder
//   from gstatic.com). Each caller gets its own clone of the
//   scene graph (geometry and materials shared with the cache), with shadow
//   flags set.
// - preloadManorAssets(place) starts the downloads for a place ahead of time.
// - disposeManorAssets() frees every cached model and texture (geometry,
//   materials, maps) and clears the loader caches. The Scene calls it when it
//   unmounts, so leaving the game frees all of it.
//
// Both hooks suspend while loading. The Scene wraps each place in a
// <Suspense>, and the Scene_Ready_Signal for that place waits for it.
//
// Never import this from hud/, state/, logic/, sound/ or the pure helpers
// (tests/unit/import-boundaries.test.ts).

import { useEffect, useMemo } from "react";
import { useLoader } from "@react-three/fiber";
// three.js's own glTF loader (not drei's useGLTF, which pulls in all of three-stdlib).
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  Vector2,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  type Material,
  type Object3D,
} from "three";

import { TEXTURE_TILE_METRES, type ManorModelId, type ManorTextureId } from "@/game/effects/assetIds";

export { MANOR_MODEL_IDS, MANOR_TEXTURE_IDS, MODEL_TRIANGLES, TEXTURE_TILE_METRES } from "@/game/effects/assetIds";
export type { ManorModelId, ManorTextureId } from "@/game/effects/assetIds";

/** The places whose assets can be preloaded: the Arrival, the Hallway, each room by monster type, and the sunrise bedroom. */
export type ManorPlace = "arrival" | "hallway" | "Vampire" | "Zombie" | "Phantom" | "Mummy" | "Werewolf" | "bedroom";

/** What each place draws, so it can be fetched before the player gets there. */
export const PLACE_ASSETS: Readonly<Record<ManorPlace, { textures: ManorTextureId[]; models: ManorModelId[] }>> = {
  arrival: {
    textures: ["old_stone_wall", "dark_brick_wall", "damaged_plaster", "old_wood_floor", "decrepit_wallpaper"],
    models: ["vintage_flashlight", "large_castle_door", "industrial_wall_sconce"],
  },
  hallway: {
    textures: ["old_wood_floor", "dark_wooden_planks", "decrepit_wallpaper", "dirty_carpet", "damaged_plaster"],
    models: ["vintage_flashlight", "industrial_wall_sconce", "vintage_grandfather_clock_01"],
  },
  // Every room has the wraith (gothic_statue); the rest is each costume's own set.
  Vampire: {
    textures: ["old_wood_floor", "decrepit_wallpaper", "dark_wooden_planks", "damaged_plaster", "dirty_carpet"],
    models: ["gothic_statue", "dining_table", "ArmChair_01", "lantern_chandelier_01", "brass_goblets"],
  },
  Zombie: {
    textures: ["dark_brick_wall", "old_stone_wall", "damaged_plaster", "dark_wooden_planks"],
    models: ["gothic_statue", "Barrel_01", "caged_hanging_light"],
  },
  Phantom: {
    textures: ["old_wood_floor", "decrepit_wallpaper", "dark_wooden_planks", "damaged_plaster", "dirty_carpet"],
    models: ["gothic_statue", "fancy_picture_frame_01", "ArmChair_01", "vintage_grandfather_clock_01"],
  },
  Mummy: {
    textures: ["old_stone_wall", "dark_brick_wall", "damaged_plaster"],
    models: ["gothic_statue"],
  },
  Werewolf: {
    textures: ["old_wood_floor", "decrepit_wallpaper", "dark_wooden_planks", "damaged_plaster", "dirty_carpet"],
    models: ["gothic_statue", "wooden_bookshelf_worn", "book_encyclopedia_set_01", "ArmChair_01"],
  },
  bedroom: {
    textures: ["old_wood_floor", "decrepit_wallpaper", "dark_wooden_planks", "damaged_plaster", "dirty_carpet"],
    models: ["GothicBed_01", "ClassicNightstand_01", "alarm_clock_01", "ArmChair_01", "fancy_picture_frame_01"],
  },
};

/** Highest anisotropy asked for; three.js clamps it to what the GPU supports. */
const MAX_ANISOTROPY = 8;

/** The three files of a texture set: diffuse, OpenGL normal, roughness. */
export function textureUrls(id: ManorTextureId): [diffuse: string, normal: string, roughness: string] {
  const base = `/textures/${id}/${id}`;
  return [`${base}_diff_1k.jpg`, `${base}_nor_gl_1k.jpg`, `${base}_rough_1k.jpg`];
}

/** The 1K glTF file of a model. */
export function modelUrl(id: ManorModelId): string {
  return `/models/${id}/${id}_1k.gltf`;
}

/** Diffuse maps hold colour (sRGB); normal and roughness maps hold data (linear). */
function isColourMap(url: string): boolean {
  return /_diff_1k\.jpg$/.test(url);
}

function prepareTexture(texture: Texture, url: string): void {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = isColourMap(url) ? SRGBColorSpace : NoColorSpace;
  texture.anisotropy = MAX_ANISOTROPY;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
}

/** A TextureLoader that prepares each texture for tiling as it loads. */
export class ManorTextureLoader extends TextureLoader {
  override load(
    url: string,
    onLoad?: (texture: Texture<HTMLImageElement>) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (err: unknown) => void,
  ): Texture<HTMLImageElement> {
    return super.load(
      url,
      (texture) => {
        prepareTexture(texture, url);
        onLoad?.(texture);
      },
      onProgress,
      onError,
    );
  }
}

/** The cached originals of each texture set and model in use, so disposeManorAssets() can free them. */
const loadedTextures = new Map<ManorTextureId, Texture[]>();

export interface PbrTextures {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

/**
 * The PBR maps of one texture set, repeated `repeat` times along u and v.
 * Suspends while loading. The clones are disposed when the caller unmounts or
 * the repeat changes; the cached originals stay until disposeManorAssets().
 */
export function usePbrTextures(id: ManorTextureId, repeat: readonly [number, number] = [1, 1]): PbrTextures {
  const originals = useLoader(ManorTextureLoader, textureUrls(id));
  const [diffuse, normal, roughness] = originals;
  useEffect(() => {
    loadedTextures.set(id, originals);
  }, [id, originals]);
  const [u, v] = repeat;
  const set = useMemo(() => {
    const tiled = (t: Texture) => {
      const c = t.clone();
      c.repeat.set(u, v);
      return c;
    };
    return { map: tiled(diffuse), normalMap: tiled(normal), roughnessMap: tiled(roughness) };
  }, [diffuse, normal, roughness, u, v]);
  useEffect(
    () => () => {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    },
    [set],
  );
  return set;
}

export interface PbrMaterialOptions {
  color?: string;
  roughness?: number;
  metalness?: number;
  normalScale?: number;
  envMapIntensity?: number;
}

/**
 * One MeshStandardMaterial in a texture set, to share across many meshes
 * (`material={…}`). Disposed when the caller unmounts or an option changes.
 * Suspends while loading.
 */
export function usePbrMaterial(
  id: ManorTextureId,
  repeat: readonly [number, number] = [1, 1],
  { color = "#ffffff", roughness = 1, metalness = 0, normalScale = 1, envMapIntensity = 1 }: PbrMaterialOptions = {},
): MeshStandardMaterial {
  const maps = usePbrTextures(id, repeat);
  const material = useMemo(
    () =>
      new MeshStandardMaterial({
        ...maps,
        color,
        roughness,
        metalness,
        envMapIntensity,
        normalScale: new Vector2(normalScale, normalScale),
      }),
    [maps, color, roughness, metalness, normalScale, envMapIntensity],
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

/** How often a texture tiles over a surface `widthM` × `heightM` at its real-world size. */
export function tileRepeat(id: ManorTextureId, widthM: number, heightM: number, scale = 1): [number, number] {
  const tile = TEXTURE_TILE_METRES[id] * scale;
  return [Math.max(0.01, widthM / tile), Math.max(0.01, heightM / tile)];
}

export interface ModelOptions {
  /** Meshes cast shadows (default false: only large shapes should). */
  castShadow?: boolean;
  /** Meshes receive shadows (default true). */
  receiveShadow?: boolean;
  /**
   * Adjusts this caller's clone once, right after it is made (for example
   * cloning a material and making it emissive). Must be a stable function
   * (module level): a new function makes a new clone.
   */
  prepare?: (root: Object3D) => void;
}

const loadedModels = new Map<string, Object3D>();

function materialsOf(root: Object3D): Set<Material> {
  const out = new Set<Material>();
  root.traverse((o) => {
    if (o instanceof Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) out.add(m);
  });
  return out;
}

/** Never let a model block the crosshair: R3F's and AimProbe's raycasts skip it. */
export function ignoreRaycasts(root: Object3D): void {
  root.traverse((o) => {
    o.raycast = () => undefined;
  });
}

/**
 * A fresh clone of a model's scene graph. Geometry and materials are shared
 * with the cache, so clone a material before changing it (in `prepare`).
 * Materials made by `prepare` are disposed with the clone. Suspends while loading.
 */
export function useManorModel(id: ManorModelId, options: ModelOptions = {}): Object3D {
  const url = modelUrl(id);
  const gltf = useLoader(GLTFLoader, url);
  const castShadow = options.castShadow ?? false;
  const receiveShadow = options.receiveShadow ?? true;
  const prepare = options.prepare;
  const clone = useMemo(() => {
    const root = gltf.scene.clone(true);
    root.traverse((o) => {
      if (o instanceof Mesh) {
        o.castShadow = castShadow;
        o.receiveShadow = receiveShadow;
      }
    });
    prepare?.(root);
    return root;
  }, [gltf, castShadow, receiveShadow, prepare]);
  useEffect(() => {
    loadedModels.set(url, gltf.scene);
  }, [url, gltf]);
  useEffect(
    () => () => {
      const shared = materialsOf(gltf.scene);
      for (const m of materialsOf(clone)) if (!shared.has(m)) m.dispose();
    },
    [gltf, clone],
  );
  return clone;
}

/** Starts downloading a place's textures and models, so they are cached when it opens. */
export function preloadManorAssets(place: ManorPlace): void {
  const { textures, models } = PLACE_ASSETS[place];
  for (const id of textures) useLoader.preload(ManorTextureLoader, textureUrls(id));
  for (const id of models) useLoader.preload(GLTFLoader, modelUrl(id));
}

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) value.dispose();
  }
  material.dispose();
}

/**
 * Frees every model and texture this module loaded and clears the loader
 * caches, so the next visit loads them again. Call it only when nothing draws
 * them any more (the Scene's unmount).
 */
export function disposeManorAssets(): void {
  for (const [url, scene] of loadedModels) {
    scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        const materials: Material[] = Array.isArray(o.material) ? o.material : [o.material];
        materials.forEach(disposeMaterial);
      }
    });
    useLoader.clear(GLTFLoader, url);
  }
  loadedModels.clear();
  for (const [id, textures] of loadedTextures) {
    for (const t of textures) t.dispose();
    useLoader.clear(ManorTextureLoader, textureUrls(id));
  }
  loadedTextures.clear();
}
