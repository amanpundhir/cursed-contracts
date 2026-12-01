// The Boss_Ghost's body dimensions, in metres, in the ghost's local frame
// (the frame a costume's GhostFeature is mounted in). Pure data: no Three.js,
// so costume files and tests can read it.
//
// Frame: the origin is the bottom-centre of the ghost (its hem), +y is up and
// the face looks towards +z (towards the room entrance and the player). The
// Ghost moves this whole frame for rise, float, dissolve and grin, so a
// feature placed with these numbers stays on the body.

export const GHOST_SHAPE = {
  /** Height of the hem above the room floor while the ghost floats. */
  hoverHeight: 0.35,
  /** Radius of the body at the hem. */
  hemRadius: 0.55,
  /** Radius of the body at its narrowest (the "neck"). */
  waistRadius: 0.36,
  /** Centre of the head. */
  headCentre: [0, 1.7, 0] as const,
  headRadius: 0.38,
  /** Top of the head. */
  height: 2.1,
  /** Eye height and half-distance between the eyes; eyes sit on the face at z ≈ headRadius. */
  eyeY: 1.76,
  eyeSpacing: 0.14,
  /** Mouth (where fangs or a grin go): centre of the mouth on the face. */
  mouth: [0, 1.52, 0.37] as const,
  /** Shoulder height and half-width, for arms, limbs, chains or bandages. */
  shoulderY: 1.25,
  shoulderHalfWidth: 0.42,
} as const;
