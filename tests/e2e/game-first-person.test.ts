// E2E test for the first-person upgrade, Pass 1 (fine-print-manor task 19,
// Requirement 31): Hollow Pines → the game fills the window and covers the
// site header, with one set of Comfort_Controls in its top bar → skip the
// intro → the Hallway: point at the Vampire door, the crosshair prompt reads
// "[E] Enter the Vampire room", screenshot → E enters the room → once the
// camera has glided in, W walks forward inside the room → the ghost rises,
// screenshot with the overlaid HUD → leave early → The Reckoning, where the
// site header is back.
// Requirements 31.1, 31.2, 31.4, 31.6, 31.8.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene and fails instead of passing on the text-only house.
// The pointer is never locked here (a test cannot rely on headless Pointer
// Lock), so aiming uses the free pointer, the fallback the game keeps for that.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample, and guardNetwork fails the test on
// any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test, type Page } from "@playwright/test";
import {
  SLOW_WEBGL_TIMEOUT_MS,
  gameRoot,
  guardNetwork,
  hallwayPointerNdcFor,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
  type Vec3,
} from "./helpers/game";

const VIEWPORT = { width: 1280, height: 800 } as const;

// Written out from src/game (e2e files never import the app): the first door
// slot in hallway/hallwayPlaces.ts is on the left wall (x -1.97) at z -0.4;
// its hit area (hallway/Door.tsx) is centred 1.15 m up and 0.32 m out from
// the wall. Hollow Pines' first room (level.rooms[0]) is the Vampire.
const FIRST_DOOR_HIT_CENTRE: Vec3 = [-1.65, 1.15, -0.4];

// Written out from src/game/hud/Hud.tsx.
const CONTROLS_HINT = "Click scene to look · WASD move · E interact";

/**
 * The least distance W must cover at 3.2 m/s, and the longest it may be held
 * to get there. SwiftShader frames are slow, and one frame walks at most
 * 0.1 s (0.32 m), so W stays down until the player has moved: in the Pass B
 * rooms, beside the other WebGL worker, one frame can take over a second, and
 * a fixed 1.6 s hold sometimes covered a single frame.
 */
const MIN_WALK_M = 0.5;
const WALK_HOLD_MAX_MS = 15_000;

/** A sharp enough frame after the ghost has risen (SwiftShader draws slowly). */
const STABLE_FRAME_MS = 500;

const WEBGL_TEST_TIMEOUT_MS = 240_000;

/** The player's position from the Canvas wrapper (GuidedCamera writes it), or null before the hand-over. */
async function playerPosition(page: Page): Promise<[number, number, number] | null> {
  const raw = await gameRoot(page).getByTestId("game-scene").getAttribute("data-player-position");
  if (raw === null) return null;
  const [x, y, z] = raw.split(",").map(Number);
  return [x, y, z];
}

test("Hollow Pines in first person: full screen, overlaid HUD, crosshair prompt, E to enter, WASD to walk", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize(VIEWPORT);
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // Full screen: the game root covers the whole window, the site header steps
  // aside, and the Comfort_Controls show once, enabled, in the top bar.
  await expect.poll(async () => gameRoot(page).boundingBox()).toEqual({ x: 0, y: 0, ...VIEWPORT });
  await expect(page.locator("header.cc-site-header")).toBeHidden();
  const comfort = page.getByRole("group", { name: "Comfort controls" });
  await expect(comfort).toHaveCount(1);
  for (const control of [
    comfort.getByRole("button", { name: "Reduced scares" }),
    comfort.getByRole("button", { name: "Mute" }),
    comfort.getByRole("slider", { name: "Volume" }),
  ]) {
    await expect(control).toBeEnabled();
  }
  await expect(page.getByRole("group", { name: "Quality" })).toBeVisible();
  await expect(page.getByTestId("crosshair")).toBeVisible();
  await expect(page.getByTestId("controls-hint")).toHaveText(CONTROLS_HINT);
  await expect(page.locator("canvas")).toHaveCount(1);
  const canvasBox = await gameRoot(page).locator("canvas").boundingBox();
  expect(canvasBox, "canvas box").toEqual({ x: 0, y: 0, ...VIEWPORT });

  // The Hallway. Door choices are ignored mid-glide, so wait for the camera.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: SLOW_WEBGL_TIMEOUT_MS });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await expect(page.getByRole("button", { name: "Read the walls" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave house early" })).toBeVisible();

  // Point at the Vampire door: the prompt names the same action as the HUD button.
  const ndc = hallwayPointerNdcFor(FIRST_DOOR_HIT_CENTRE, VIEWPORT.width / VIEWPORT.height);
  expect(Math.abs(ndc.x), "the door is on screen").toBeLessThan(1);
  expect(Math.abs(ndc.y), "the door is on screen").toBeLessThan(1);
  await page.mouse.move(((ndc.x + 1) / 2) * VIEWPORT.width, ((1 - ndc.y) / 2) * VIEWPORT.height, { steps: 2 });
  const prompt = page.getByTestId("aim-prompt");
  await expect(prompt).toHaveText("[E] Enter the Vampire room", { timeout: 15_000 });
  await expect(page.getByTestId("crosshair")).toHaveAttribute("data-aimed", "true");
  await page.screenshot({ path: "screenshots/game-fullscreen-hallway-hollow-pines.png" });

  // E sends the same "enter-room" as the button (focus is on a HUD button, which does not own the keys).
  await page.keyboard.press("KeyE");
  await expect(page.getByRole("heading", { name: "The Vampire room", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);

  // The camera has handed over at the room's spawn: W walks forward (-z) at eye height.
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  await expect.poll(() => playerPosition(page)).not.toBeNull();
  const before = (await playerPosition(page))!;
  await page.keyboard.down("KeyW");
  try {
    await expect
      .poll(
        async () => {
          const now = await playerPosition(page);
          return now === null ? 0 : before[2] - now[2];
        },
        { timeout: WALK_HOLD_MAX_MS },
      )
      .toBeGreaterThan(MIN_WALK_M);
  } finally {
    await page.keyboard.up("KeyW");
  }
  const after = (await playerPosition(page))!;
  expect(after[1], "the eye height does not change").toBeCloseTo(before[1], 2);

  // The ghost rises; the choice appears in the overlaid HUD with the exact clause.
  await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("boss-quote").filter({ visible: true })).toBeVisible();
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-fullscreen-vampire-room-hollow-pines.png" });

  // Leaving is never a trap; The Reckoning has the site header back.
  await page.getByRole("button", { name: "Leave house early" }).click();
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click({ timeout: 15_000 });
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(page.locator("header.cc-site-header")).toBeVisible({ timeout: 15_000 });

  network.assertClean();
});
