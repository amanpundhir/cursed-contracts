// The Boss_Ghost's body dimensions, in metres, in the ghost's local frame
// (the frame a costume's GhostFeature is mounted in). Pure data: no Three.js,
// so costume files and tests can read it.
//
// The ghost is a dark-shrouded wraith built on the CC0 `gothic_statue` glTF
// (a robed, veiled, crowned figure with chains), drawn GHOST_SHAPE.modelScale
// times its file size. The numbers below were measured from that file
// (vertex slices of its mesh), so a feature placed with them sits on the body.
//
// Frame: the origin is the bottom-centre of the figure (the hem of its robe),
// +y is up and the veiled face looks towards +z (towards the room entrance
// and the player). The Ghost moves this whole frame for rise, float, dissolve
// and lunge, so a feature placed with these numbers stays on the body.

/**
 * The figure's outline, from the hem up: [height y, half-width, front z, back z]
 * (metres, after modelScale). The half-width ignores the outer 5 % of points
 * on each side, so the chain and the book the figure holds do not widen it.
 */
export const GHOST_OUTLINE: readonly (readonly [y: number, halfWidth: number, frontZ: number, backZ: number])[] = [
  [0.075, 0.659, 0.193, -1.299],
  [0.225, 0.444, 0.039, -0.76],
  [0.375, 0.448, -0.012, -0.514],
  [0.525, 0.405, 0.009, -0.412],
  [0.675, 0.367, 0.05, -0.364],
  [0.825, 0.366, 0.111, -0.282],
  [0.975, 0.364, 0.149, -0.273],
  [1.125, 0.354, 0.297, -0.251],
  [1.275, 0.347, 0.391, -0.314],
  [1.425, 0.314, 0.203, -0.301],
  [1.575, 0.229, 0.103, -0.257],
  [1.725, 0.176, 0.025, -0.224],
  [1.875, 0.122, 0.053, -0.22],
  [2.025, 0.116, 0.033, -0.234],
  [2.175, 0.096, -0.001, -0.236],
];

export const GHOST_SHAPE = {
  /** The statue file is drawn this many times its size (about 2.18 m tall). */
  modelScale: 1.25,
  /**
   * Shift (in the ghost frame, metres) that puts the statue's hem centre on
   * the origin: its mesh is a little off-centre in x and starts just below 0.
   */
  modelOffset: [-0.0375, 0.02, 0] as const,
  /** Height of the hem above the room floor while the ghost floats: the robe just skims the floor. */
  hoverHeight: 0.06,
  /** Radius of the robe where it pools on the floor. */
  hemRadius: 0.66,
  /** Radius of the body at its narrowest, under the arms. */
  waistRadius: 0.35,
  /** Centre of the veiled head. */
  headCentre: [0, 1.95, -0.08] as const,
  headRadius: 0.14,
  /** Top of the crown. */
  height: 2.18,
  /** The veil's front surface at eye height (the face void sits just in front of it). */
  faceZ: 0.055,
  /** Eye height and half-distance between the two pinpoint eye glints. */
  eyeY: 1.97,
  eyeSpacing: 0.034,
  /** Radius of an eye glint: 0.02 m across, a pinpoint, never a cartoon oval. */
  eyeRadius: 0.01,
  /** Mouth, under the veil (where fangs sit): just below the eyes, inside the face void. */
  mouth: [0, 1.875, 0.06] as const,
  /** Shoulder height and half-width, for arms, limbs, chains or wraps. */
  shoulderY: 1.5,
  shoulderHalfWidth: 0.3,
} as const;

/**
 * The pitch-dark face void under the veil (Ghost.tsx draws it): an ellipsoid
 * centred at (0, y, z) with these half-sizes. Features that sit on the face
 * (the Vampire's fangs, the Mummy's brow band and gag) read these numbers.
 */
export const FACE_VOID = {
  y: GHOST_SHAPE.eyeY - 0.03,
  z: GHOST_SHAPE.faceZ,
  halfX: 0.11,
  halfY: 0.15,
  halfZ: 0.06,
} as const;

/**
 * Depth of the two eye glints: just in front of the face void's surface at
 * eye height, so the opaque void never hides them.
 */
export const EYE_Z = FACE_VOID.z + FACE_VOID.halfZ * Math.sqrt(1 - ((GHOST_SHAPE.eyeY - FACE_VOID.y) / FACE_VOID.halfY) ** 2) + 0.004;

/**
 * Half-width of the body at height `y` (linear between outline rows, the
 * nearest row outside them). For wrapping bandages or placing limbs.
 */
export function ghostHalfWidthAt(y: number): number {
  const rows = GHOST_OUTLINE;
  if (y <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) {
    const [y1, w1] = rows[i];
    const [y0, w0] = rows[i - 1];
    if (y <= y1) return w0 + ((w1 - w0) * (y - y0)) / (y1 - y0);
  }
  return rows[rows.length - 1][1];
}

/** Front (+z) surface of the body at height `y`, the same way. */
export function ghostFrontZAt(y: number): number {
  const rows = GHOST_OUTLINE;
  if (y <= rows[0][0]) return rows[0][2];
  for (let i = 1; i < rows.length; i++) {
    const [y1, , z1] = rows[i];
    const [y0, , z0] = rows[i - 1];
    if (y <= y1) return z0 + ((z1 - z0) * (y - y0)) / (y1 - y0);
  }
  return rows[rows.length - 1][2];
}
