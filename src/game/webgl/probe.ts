// WebGL probe: can this browser create a WebGL context? (Requirement 25.1, Decision D8)
//
// When it cannot, GameRoot runs the Text_Only_House instead of the Scene.
// SSR-safe: nothing touches `document` until hasWebGL() is called, so the
// module can be imported from code that also renders on the server.
// No Three.js here: the probe must work even if the 3D chunk never loads.

/** The part of a canvas the probe uses. A real HTMLCanvasElement fits it. */
export interface ProbeCanvas {
  getContext(contextId: "webgl2" | "webgl"): unknown;
}

/** Makes a throwaway canvas, or returns null when there is none to make. */
export type CanvasFactory = () => ProbeCanvas | null | undefined;

/** Tried in this order: WebGL 2 first, then WebGL 1. */
const CONTEXT_IDS = ["webgl2", "webgl"] as const;

/** A fresh, detached canvas. Runs only when called, never at import time. */
function createDocumentCanvas(): ProbeCanvas | null {
  if (typeof document === "undefined") return null;
  return document.createElement("canvas");
}

/**
 * Gives the probe's context back to the browser straight away. Browsers cap
 * live WebGL contexts (often at 16), so a leaked probe context could push out
 * the Scene's own context later. Best effort: a missing extension is fine.
 */
function releaseContext(context: unknown): void {
  if (typeof context !== "object" || context === null) return;
  try {
    const getExtension = (context as { getExtension?: unknown }).getExtension;
    if (typeof getExtension !== "function") return;
    const extension: unknown = getExtension.call(context, "WEBGL_lose_context");
    if (typeof extension !== "object" || extension === null) return;
    const loseContext = (extension as { loseContext?: unknown }).loseContext;
    if (typeof loseContext === "function") loseContext.call(extension);
  } catch {
    // Releasing is only a courtesy; the probe result stands either way.
  }
}

/**
 * True when a WebGL 2 or WebGL 1 context can be created on a throwaway
 * canvas. Never throws: any error (no document, a blocked GPU, a throwing
 * getContext) counts as "no WebGL".
 *
 * @param createCanvas Canvas factory, injectable for tests. Defaults to
 *   `document.createElement("canvas")`, called lazily.
 */
export function hasWebGL(createCanvas: CanvasFactory = createDocumentCanvas): boolean {
  let canvas: ProbeCanvas | null | undefined;
  try {
    canvas = createCanvas();
  } catch {
    return false;
  }
  if (!canvas) return false;

  for (const id of CONTEXT_IDS) {
    let context: unknown;
    try {
      context = canvas.getContext(id);
    } catch {
      // Some browsers throw instead of returning null; try the next id.
      continue;
    }
    if (context !== null && context !== undefined) {
      releaseContext(context);
      return true;
    }
  }
  return false;
}
