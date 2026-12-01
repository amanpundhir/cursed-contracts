// Unit tests for the WebGL probe (Requirement 25.1).
// The probe decides whether GameRoot shows the 3D Scene or the Text_Only_House.
// Every case injects a fake canvas factory; the last case uses the default
// factory, which finds no `document` because vitest runs in the node env.
import { describe, expect, it, vi } from "vitest";

import { hasWebGL, type CanvasFactory, type ProbeCanvas } from "@/game/webgl/probe";

type ContextId = "webgl2" | "webgl";

/** A fake canvas whose getContext answers per context id. */
function fakeCanvas(answers: Partial<Record<ContextId, () => unknown>>): {
  canvas: ProbeCanvas;
  calls: ContextId[];
} {
  const calls: ContextId[] = [];
  const canvas: ProbeCanvas = {
    getContext(contextId: ContextId): unknown {
      calls.push(contextId);
      const answer = answers[contextId];
      return answer ? answer() : null;
    },
  };
  return { canvas, calls };
}

describe("hasWebGL", () => {
  it("returns false when getContext returns null for both webgl2 and webgl", () => {
    const { canvas, calls } = fakeCanvas({});
    expect(hasWebGL(() => canvas)).toBe(false);
    expect(calls).toEqual(["webgl2", "webgl"]);
  });

  it("returns true when webgl2 gives a context, without trying webgl", () => {
    const { canvas, calls } = fakeCanvas({ webgl2: () => ({}) });
    expect(hasWebGL(() => canvas)).toBe(true);
    expect(calls).toEqual(["webgl2"]);
  });

  it("falls back to webgl when only webgl gives a context", () => {
    const { canvas, calls } = fakeCanvas({ webgl: () => ({}) });
    expect(hasWebGL(() => canvas)).toBe(true);
    expect(calls).toEqual(["webgl2", "webgl"]);
  });

  it("returns false when the canvas factory throws", () => {
    const throwingFactory: CanvasFactory = () => {
      throw new Error("no canvas for you");
    };
    expect(() => hasWebGL(throwingFactory)).not.toThrow();
    expect(hasWebGL(throwingFactory)).toBe(false);
  });

  it("tries the next context id when getContext throws", () => {
    const { canvas, calls } = fakeCanvas({
      webgl2: () => {
        throw new Error("GPU blocked");
      },
      webgl: () => ({}),
    });
    expect(hasWebGL(() => canvas)).toBe(true);
    expect(calls).toEqual(["webgl2", "webgl"]);
  });

  it("releases the probe context through WEBGL_lose_context when available", () => {
    const loseContext = vi.fn();
    const getExtension = vi.fn((name: string) =>
      name === "WEBGL_lose_context" ? { loseContext } : null,
    );
    const { canvas } = fakeCanvas({ webgl2: () => ({ getExtension }) });

    expect(hasWebGL(() => canvas)).toBe(true);
    expect(getExtension).toHaveBeenCalledWith("WEBGL_lose_context");
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("returns false without throwing when there is no document (default factory)", () => {
    // vitest.config sets environment: "node", so `document` does not exist.
    expect(typeof document).toBe("undefined");
    expect(() => hasWebGL()).not.toThrow();
    expect(hasWebGL()).toBe(false);
  });
});
