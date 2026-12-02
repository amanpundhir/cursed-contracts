// The ids of the local CC0 Poly Haven assets (public/textures/, public/models/).
// Pure data: no React, no Three.js. Room layouts and the costume contract can
// name a texture set here without reaching the loader (effects/manorAssets.ts),
// which only the 3D components may import.

/** The CC0 PBR texture sets in public/textures/. */
export const MANOR_TEXTURE_IDS = [
  "old_wood_floor",
  "dark_wooden_planks",
  "decrepit_wallpaper",
  "dirty_carpet",
  "damaged_plaster",
  "old_stone_wall",
  "dark_brick_wall",
] as const;
export type ManorTextureId = (typeof MANOR_TEXTURE_IDS)[number];

/** The CC0 glTF models in public/models/. */
export const MANOR_MODEL_IDS = [
  "vintage_flashlight",
  "large_castle_door",
  "industrial_wall_sconce",
  "vintage_grandfather_clock_01",
  "gothic_statue",
  "dining_table",
  "ArmChair_01",
  "lantern_chandelier_01",
  "wooden_candlestick",
  "brass_goblets",
  "Barrel_01",
  "caged_hanging_light",
  "fancy_picture_frame_01",
  "wooden_bookshelf_worn",
  "book_encyclopedia_set_01",
  "GothicBed_01",
  "alarm_clock_01",
  "ClassicNightstand_01",
] as const;
export type ManorModelId = (typeof MANOR_MODEL_IDS)[number];

/**
 * Real-world size of one texture tile, in metres (from Poly Haven's
 * dimensions), so a surface can repeat a texture at its true scale.
 */
export const TEXTURE_TILE_METRES: Readonly<Record<ManorTextureId, number>> = {
  old_wood_floor: 3,
  dark_wooden_planks: 2,
  decrepit_wallpaper: 2.5,
  dirty_carpet: 0.6,
  damaged_plaster: 1.85,
  old_stone_wall: 2,
  dark_brick_wall: 1.05,
};

/**
 * Triangles in each model's 1K glTF (from the files). Two are far too dense
 * for a 100,000–120,000 triangle room and are not drawn: wooden_candlestick
 * (212,992 for a 22 cm candlestick) and, beyond a few books,
 * book_encyclopedia_set_01 (67,306 for 20 books, about 3,370 each).
 */
export const MODEL_TRIANGLES: Readonly<Record<ManorModelId, number>> = {
  vintage_flashlight: 10_562,
  large_castle_door: 12_640,
  industrial_wall_sconce: 9_826,
  vintage_grandfather_clock_01: 8_582,
  gothic_statue: 27_739,
  dining_table: 1_048,
  ArmChair_01: 5_626,
  lantern_chandelier_01: 5_971,
  wooden_candlestick: 212_992,
  brass_goblets: 9_600,
  Barrel_01: 2_682,
  caged_hanging_light: 22_893,
  fancy_picture_frame_01: 938,
  wooden_bookshelf_worn: 10_106,
  book_encyclopedia_set_01: 67_306,
  GothicBed_01: 18_745,
  alarm_clock_01: 8_985,
  ClassicNightstand_01: 2_002,
};
