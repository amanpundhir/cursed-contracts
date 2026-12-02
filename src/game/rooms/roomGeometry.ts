// Shared room numbers that the shell, the costumes and the tests all read.
// Pure data: no React, no Three.js, and no import of the costume registry
// (rooms/costumes.ts imports every costume file, so a costume importing it
// would make a cycle).
//
// Room frame (ROOM_LAYOUT in rooms/costumes.ts): origin at the floor centre,
// +y up, entrance at z = +5, back wall at z = -5, side walls at x = ±4.

/** The boss parchment's size, in metres (RoomShell draws it at ROOM_LAYOUT.parchmentSpot). */
export const PARCHMENT_SIZE = { width: 1.4, height: 0.9 } as const;

/** Wainscot panelling height (RoomShell): below every wall clause (wallTextMinY 0.9). */
export const WAINSCOT_HEIGHT = 0.82;

/**
 * The camera's glide from the doorway to the room spawn (ROOM_VIEWPOINT):
 * props must leave this box empty.
 */
export const ROOM_GLIDE_CORRIDOR = { minX: -0.6, maxX: 0.6, minY: 1.4, maxY: 2.0, minZ: 1.0, maxZ: 4.7 } as const;

/** Narrowest walkway a costume must leave between two obstacles, or an obstacle and a wall (metres). */
export const MIN_WALKWAY_M = 1.1;

/**
 * Most triangles a costume's props and ghost feature may add (glTF models
 * counted with MODEL_TRIANGLES in effects/assetIds.ts, plus procedural meshes).
 * With the wraith (27,739, twice on High: its shadow) and the shell, a room
 * stays at or under about 120,000 triangles per frame.
 */
export const ROOM_PROP_TRIANGLE_BUDGET = 60_000;
