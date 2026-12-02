// E2E test for the SpectreSocial hallway with real WebGL (fine-print-manor task 9.6):
// SpectreSocial → skip the intro → the Hallway offers exactly three rooms
// (Phantom, Mummy, Werewolf, in level.rooms order) → "Read the walls" shows
// the firstborn-child easter egg in full with the 😉 Wink_Marker and the words
// "(easter egg)" → the flashlight is pointed at the same clause on the 3D wall
// → screenshot.
// Requirements 8.1, 8.2, 15.6, 30.6, 30.8, 30.9.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing the game root reports
// data-text-only="true" and the test fails instead of passing on the text house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// SpectreSocial is a pre-computed sample (Requirement 30.11), and guardNetwork
// fails the test on any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test } from "@playwright/test";
import {
  SESSION_STORAGE_KEY,
  gameRoot,
  guardNetwork,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
} from "./helpers/game";

/** The parts of the stored session this test reads. */
interface StoredFinding {
  monsterType: string;
  quote: string;
}
interface StoredSession {
  state: {
    level: {
      rooms: { monsterType: string }[];
      hallwayFindings: StoredFinding[];
    } | null;
  };
}

type Vec3 = readonly [number, number, number];

// Written out from src/game (e2e files never import the app):
// - HALLWAY_VIEWPOINT in camera/viewpoints.ts: where the hallway camera rests.
// - The first hallway wall place in hallway/hallwayPlaces.ts: the right wall
//   (x = halfWidth 2 - inset 0.03) at z -0.2, centred 1.6 m up. The first
//   entry of level.hallwayFindings (the easter egg) is drawn there.
// - The mouse-look limits in camera/mouseLook.ts and the Scene's fov.
const HALLWAY_CAMERA: { position: Vec3; target: Vec3 } = { position: [0, 1.6, 3], target: [0, 1.4, -6] };
const FIRST_WALL_CLAUSE_CENTRE: Vec3 = [1.97, 1.6, -0.2];
const MAX_YAW_DEG = 20;
const MAX_PITCH_DEG = 10;
const FOV_DEG = 60;

/** Lets mouse look (rate 5/s) and the beam (rate 14/s) settle on the pointer. */
const SETTLE_MS = 500;

/** Per-test limit for a run through the real 3D scene. */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

/**
 * The pointer position (normalised device coordinates of the canvas) that
 * keeps a world point under the pointer once mouse look has settled.
 *
 * Mouse look turns the camera towards the pointer (x × 20° yaw, y × 10°
 * pitch), which slides the scene under it, so the right spot is a fixed point:
 * project the point with the turn that spot would cause, and repeat. Each step
 * moves the answer by less than half the previous step, so a dozen are plenty.
 * The camera maths match GuidedCamera: lookAt, then rotateY(-yaw), then rotateX(pitch).
 */
function pointerNdcFor(point: Vec3, aspect: number): { x: number; y: number } {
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

test("SpectreSocial: the hallway has three doors and the easter egg on its wall, with the wink", async ({
  page,
  baseURL,
}) => {
  // SwiftShader draws on the CPU, so a 3D run is slower than the 30 s default allows for.
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "spectresocial");
  await waitForSceneReady(page, { requireWebGL: true });

  // Arrival → Hallway; wait for the camera to arrive so the view is the resting one.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);

  const session = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as StoredSession);
  }, SESSION_STORAGE_KEY);
  const level = session?.state.level ?? null;
  expect(level, "stored level").not.toBeNull();

  // Exactly three rooms, one "Enter the … room" button each, in level.rooms order.
  expect(level!.rooms.map((r) => r.monsterType)).toEqual(["Phantom", "Mummy", "Werewolf"]);
  const enterButtons = page.getByRole("button", { name: /^Enter the .* room$/ });
  // Accessible names, not text: each button also holds its monster icon (aria-hidden).
  await expect(enterButtons).toHaveCount(3);
  const expectedNames = ["Enter the Phantom room", "Enter the Mummy room", "Enter the Werewolf room"];
  for (const [i, name] of expectedNames.entries()) {
    await expect(enterButtons.nth(i)).toHaveAccessibleName(name);
  }

  // "Read the walls": the easter egg, in full, with the wink and the words "(easter egg)".
  const egg = level!.hallwayFindings.find((f) => f.monsterType === "easter-egg");
  expect(egg, "SpectreSocial has an easter egg on the hallway walls").toBeDefined();
  await page.getByRole("button", { name: "Read the walls" }).click();
  const entry = page
    .getByTestId("wall-clause")
    .filter({ visible: true })
    .filter({ has: page.getByTestId("wall-clause-quote").getByText(egg!.quote, { exact: true }) });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText("😉");
  await expect(entry).toContainText("(easter egg)");
  // No severity label on the joke clause (same rule as the Reckoning's ClauseCard).
  for (const label of ["Haunting", "Curse", "Killer"]) await expect(entry).not.toContainText(label);

  // Point the flashlight at the easter egg on the 3D wall: the first hallway
  // wall place, so it must be the first hallway finding.
  expect(level!.hallwayFindings[0]?.monsterType).toBe("easter-egg");
  const canvas = gameRoot(page).locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  expect(box, "canvas box").not.toBeNull();
  const ndc = pointerNdcFor(FIRST_WALL_CLAUSE_CENTRE, box!.width / box!.height);
  expect(Math.abs(ndc.x), "the clause is on screen").toBeLessThan(1);
  expect(Math.abs(ndc.y), "the clause is on screen").toBeLessThan(1);
  // Two steps: each pointer event waits for a SwiftShader frame, and one
  // move over the canvas is all GuidedCamera and the Flashlight need.
  await page.mouse.move(
    box!.x + ((ndc.x + 1) / 2) * box!.width,
    box!.y + ((1 - ndc.y) / 2) * box!.height,
    { steps: 2 },
  );
  await page.waitForTimeout(SETTLE_MS);
  await page.screenshot({ path: "screenshots/game-hallway-spectresocial-easter-egg.png", fullPage: true });

  network.assertClean();
});
