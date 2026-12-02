// E2E test for the Sunny Side sunrise ending with real WebGL (fine-print-manor
// task 12.3): Sunny Side → the dim bedroom with the alarm line → "Open the
// curtains" (the sunrise fills the room) → "Drink the coffee" (the sip line) →
// "Go to the computer" (the Approve_Screen: "Approve this contract?" and two
// "[YES]") → one "[YES]" → The Reckoning says "No curses found" and the session
// records playedGame. Screenshots of the dim bedroom, the lit bedroom and the
// Approve_Screen.
// Requirements 19.7, 30.5, 30.8, 30.9, 30.11.
//
// Every step uses the HUD buttons, not the 3D objects: mouse look turns the
// camera towards the pointer, so small 3D targets (the mug, the curtains) slide
// away from a computed click point. The HUD sends the same actions.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing the game root reports
// data-text-only="true" and the test fails instead of passing on the text house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Sunny Side is a pre-computed sample (Requirement 30.11), and guardNetwork
// fails the test on any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test, type Page } from "@playwright/test";
import {
  SESSION_STORAGE_KEY,
  guardNetwork,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
} from "./helpers/game";

/** Per-test limit for a run through the real 3D scene. */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

/**
 * Time for the curtains (1.2 s) and the warm light (2.4 s) to finish after
 * "Open the curtains", with headroom for SwiftShader frames (each frame's step
 * is capped at 0.1 s, so a slow frame rate stretches the ramp a little).
 */
const SUNRISE_RAMP_MS = 3_000;

/** Lets the monitor's canvas textures upload and the view settle after the glide. */
const SETTLE_MS = 500;

/** A visible subtitle (or any visible text) matched exactly. */
function visibleText(page: Page, text: string) {
  return page.getByText(text, { exact: true }).filter({ visible: true });
}

test("Sunny Side: curtains, coffee and the computer's two [YES] lead to a Reckoning with no curses", async ({
  page,
  baseURL,
}) => {
  // SwiftShader draws on the CPU, so a 3D run is slower than the 30 s default allows for.
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  // 1. The dim bedroom, alarm ticking.
  await startSample(page, "sunny-side");
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await expect(visibleText(page, "Morning. Your alarm is ticking.")).toBeVisible();
  await page.screenshot({ path: "screenshots/sunrise-bedroom-dim.png", fullPage: true });

  // 2. Open the curtains: the sunrise floods the room.
  await page.getByRole("button", { name: "Open the curtains" }).click();
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(SUNRISE_RAMP_MS);
  await page.screenshot({ path: "screenshots/sunrise-curtains-open.png", fullPage: true });

  // 3. Coffee.
  await page.getByRole("button", { name: "Drink the coffee" }).click();
  await expect(visibleText(page, "*sip* Much better.")).toBeVisible();

  // 4. The computer: the Approve_Screen with two [YES].
  await page.getByRole("button", { name: "Go to the computer" }).click();
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(SETTLE_MS);
  await expect(visibleText(page, "Approve this contract?")).toBeVisible();
  const yes = page.getByRole("button", { name: "[YES]", exact: true });
  await expect(yes).toHaveCount(2);
  await page.screenshot({ path: "screenshots/sunrise-approve-screen.png", fullPage: true });

  // 5. Either [YES] approves: The Reckoning celebrates, and the game counts as played.
  await yes.nth(1).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  // Not exact: the line also holds a ☀️ (aria-hidden).
  await expect(page.getByText("No curses found").filter({ visible: true })).toBeVisible();
  const playedGame = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as { state: { playedGame: boolean } }).state.playedGame;
  }, SESSION_STORAGE_KEY);
  expect(playedGame).toBe(true);

  network.assertClean();
});
