// Triangle budget probe (Requirement 28.1, task 15.2). Pure: no React, no
// Three.js. The Scene's TriangleCounter (Scene.tsx) uses these to decide when
// to copy the renderer's triangle count onto the DOM for the e2e budget check.
//
// How the count is taken (see TriangleCounter in Scene.tsx):
// - three.js resets `renderer.info` at the start of every `renderer.render()`
//   call while `info.autoReset` is true. On High the EffectComposer calls
//   render() once per pass (scene, bloom selection depth, bloom blur and
//   composite passes, each a full-screen triangle), so reading `info` after a
//   frame would give only the last pass: 1 or 2 triangles.
// - So the counter turns `autoReset` off and calls `info.reset()` itself once
//   per frame, at the very start of the frame (a useFrame callback with a very
//   negative priority runs before every other one, and before R3F or the
//   composer render). Just before that reset, `info.render.triangles` holds
//   the total of every draw in the previous frame: the scene, the shadow maps
//   (High) and every postprocessing pass. That total is the honest "triangles
//   per frame" figure on both qualities.

/** Copy the count to the DOM at most once every this many frames (plus at each new frame key). */
export const TRIANGLE_PUBLISH_INTERVAL_FRAMES = 30;

/**
 * useFrame priority of the counter. Negative, so R3F keeps rendering the
 * scene itself (only priorities above 0 take over the render), and far below
 * every other callback (which use the default 0), so the reset comes first.
 */
export const TRIANGLE_COUNTER_PRIORITY = -1000;

/**
 * True when the count for the frame just drawn should be written out: the
 * frame showed a different place (frame key) than the one last written, or
 * `interval` frames have passed since the last write.
 */
export function shouldPublishTriangles(
  framesSincePublish: number,
  drawnKey: string,
  publishedKey: string | null,
  interval: number = TRIANGLE_PUBLISH_INTERVAL_FRAMES,
): boolean {
  return drawnKey !== publishedKey || framesSincePublish >= interval;
}
