// Shared helpers for the Fine Print Manor e2e tests (fine-print-manor task 7.10).
//
// This is a plain module, not a test file (the config only collects
// *.test.ts), so any e2e file may import it.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, type Page, type Request } from "@playwright/test";

/** The five bundled samples and the name on their Landing card. */
const SAMPLE_CARD_NAMES = {
  "hollow-pines": "Hollow Pines Apartments",
  "bloodbank-fitness": "Bloodbank Fitness",
  spectresocial: "SpectreSocial",
  "graveyard-shift": "Graveyard Shift Staffing",
  "sunny-side": "Sunny Side Studio",
} as const;

export type SampleSlug = keyof typeof SAMPLE_CARD_NAMES;

/** The key the session store uses in sessionStorage (written out, not imported from src/lib). */
export const SESSION_STORAGE_KEY = "cursed-contracts:session";

/**
 * Landing → sample card → Summoning → Choice → "Enter the house… if you dare"
 * → /game. Same selectors as flow-sample.test.ts. Samples never call the AI.
 */
export async function startSample(page: Page, slug: SampleSlug): Promise<void> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // The comfort controls become enabled once React has hydrated.
  await expect(page.getByRole("button", { name: "Reduced scares" })).toBeEnabled();
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: SAMPLE_CARD_NAMES[slug] })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
}

export interface SceneReadyOptions {
  /**
   * Also require the real 3D scene: data-text-only="false" and a visible
   * <canvas>. Fails (never falls back) when WebGL is unavailable.
   */
  requireWebGL?: boolean;
  timeout?: number;
}

/** The visible game root (the element carrying the Scene_Ready_Signal). */
export function gameRoot(page: Page) {
  return page.getByTestId("game-root").filter({ visible: true });
}

/**
 * Waits until the guided camera has finished its glide (data-camera-gliding
 * "false"). Room changes ("Enter the … room", "Skip room") are ignored while
 * the camera glides (Requirement 9.6), so wait for this before clicking them.
 * Call it after waitForSceneReady: by the first frame of a Beat its glide has
 * already started, so this cannot pass too early.
 */
/**
 * Waits for the 3D scene on SwiftShader. It draws about 1.6 frames a second
 * here (less beside the other WebGL worker), and a glide moves at most 0.1 s
 * per frame, so a 3 s glide can take 20 s or more of wall time.
 */
export const SLOW_WEBGL_TIMEOUT_MS = 45_000;
export async function waitForCameraAtRest(page: Page, timeout = SLOW_WEBGL_TIMEOUT_MS): Promise<void> {
  await expect(gameRoot(page)).toHaveAttribute("data-camera-gliding", "false", { timeout });
}

/** Waits until the game root reports data-scene-ready="true" for the current beat or room. */
export async function waitForSceneReady(page: Page, options: SceneReadyOptions = {}): Promise<void> {
  const timeout = options.timeout ?? 30_000;
  const root = gameRoot(page);
  await expect(root).toHaveAttribute("data-scene-ready", "true", { timeout });
  if (options.requireWebGL) {
    await expect(
      root,
      "the 3D scene is required, but the game fell back to the text-only house (is WebGL available?)",
    ).toHaveAttribute("data-text-only", "false");
    await expect(root.locator("canvas")).toBeVisible();
  }
}

export interface NetworkGuard {
  /** Every request URL seen so far. */
  readonly requests: readonly string[];
  /** Fails if any request went to an AI endpoint or to another origin. */
  assertClean(): void;
}

/**
 * Records every request the page makes. `assertClean()` fails on any request
 * to /api/analyze or /api/madame-clause, or to any origin other than the test
 * server's (`baseURL`). data: and blob: URLs are allowed.
 */
export function guardNetwork(page: Page, baseURL: string): NetworkGuard {
  const allowedOrigin = new URL(baseURL).origin;
  const requests: string[] = [];
  page.on("request", (req: Request) => {
    requests.push(req.url());
  });

  return {
    requests,
    assertClean() {
      const bad = requests.filter((raw) => {
        const url = new URL(raw);
        if (url.protocol === "data:" || url.protocol === "blob:") return false;
        if (url.origin !== allowedOrigin) return true;
        return url.pathname.startsWith("/api/analyze") || url.pathname.startsWith("/api/madame-clause");
      });
      expect(bad, "requests to an AI endpoint or another origin").toEqual([]);
    },
  };
}

// ── Hallway pointer maths ──────────────────────────────────────────

export type Vec3 = readonly [number, number, number];

// Written out from src/game (e2e files never import the app):
// - HALLWAY_VIEWPOINT in camera/viewpoints.ts: the hallway spawn, where the
//   camera rests after the glide and before the player walks.
// - The hover-look limits in camera/mouseLook.ts and the Scene's fov.
const HALLWAY_CAMERA: { position: Vec3; target: Vec3 } = { position: [0, 1.6, 3], target: [0, 1.4, -6] };
const MAX_YAW_DEG = 20;
const MAX_PITCH_DEG = 10;
const FOV_DEG = 60;
/**
 * The pointer position (normalised device coordinates of the canvas) that
 * keeps a hallway point under the pointer once mouse look has settled, with
 * the player still at the hallway spawn (no walking or dragging yet).
 *
 * Mouse look turns the camera towards the pointer (x × 20° yaw, y × 10°
 * pitch), which slides the scene under it, so the right spot is a fixed point:
 * project the point with the turn that spot would cause, and repeat. Each step
 * moves the answer by less than half the previous step, so a dozen are plenty.
 * The camera maths match GuidedCamera: lookAt, then rotateY(-yaw), then rotateX(pitch).
 */
export function hallwayPointerNdcFor(point: Vec3, aspect: number): { x: number; y: number } {
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const norm = (a: Vec3): Vec3 => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const mix = (a: Vec3, ka: number, b: Vec3, kb: number): Vec3 => [
    a[0] * ka + b[0] * kb,
    a[1] * ka + b[1] * kb,
    a[2] * ka + b[2] * kb,
  ];
  const rad = (deg: number) => (deg * Math.PI) / 180;

  const forward = norm(sub(HALLWAY_CAMERA.target, HALLWAY_CAMERA.position));
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const d = sub(point, HALLWAY_CAMERA.position);
  const tanHalf = Math.tan(rad(FOV_DEG / 2));

  let ndc = { x: 0, y: 0 };
  for (let i = 0; i < 12; i++) {
    const yaw = rad(ndc.x * MAX_YAW_DEG);
    const pitch = rad(ndc.y * MAX_PITCH_DEG);
    // Yaw right about the camera's up axis, then pitch up about its new right axis.
    const f1 = mix(forward, Math.cos(yaw), right, Math.sin(yaw));
    const r1 = mix(right, Math.cos(yaw), forward, -Math.sin(yaw));
    const f2 = mix(f1, Math.cos(pitch), up, Math.sin(pitch));
    const u2 = mix(up, Math.cos(pitch), f1, -Math.sin(pitch));
    const depth = dot(d, f2);
    ndc = { x: dot(d, r1) / (depth * tanHalf * aspect), y: dot(d, u2) / (depth * tanHalf) };
  }
  return ndc;
}
