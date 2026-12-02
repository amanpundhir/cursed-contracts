// E2E test for the Phantom portrait gallery with real WebGL (fine-print-manor
// task 10.2): SpectreSocial → skip the intro → enter the Phantom room → wait
// for the Boss_Ghost to rise and the camera to reach the encounter viewpoint →
// the HUD's boss quote equals the Phantom room's bossFinding.quote →
// screenshot the gallery (cold blue light, portraits whose eyes watch the
// camera, the ghost with its many eyes, the parchment and the plaques).
// Requirements 12.3, 12.6, 13.2, 14.3.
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
interface StoredSession {
  state: {
    level: {
      rooms: { monsterType: string; bossFinding: { quote: string } }[];
    } | null;
  };
}

/** A sharp enough frame after the ghost has risen (SwiftShader draws slowly). */
const STABLE_FRAME_MS = 500;

/** Per-test limit for a run through the real 3D scene (SwiftShader draws on the CPU). */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

test("SpectreSocial: the Phantom portrait gallery renders in 3D and the HUD shows the boss quote", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "spectresocial");
  await waitForSceneReady(page, { requireWebGL: true });

  // Arrival → Hallway. Door clicks are ignored while the camera glides, so wait for it.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.getByRole("button", { name: "Enter the Phantom room" }).click();
  await waitForSceneReady(page, { requireWebGL: true });

  // Rising (3 s) → choosing: "Banish it" appears once the ghost is up.
  await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
  await waitForCameraAtRest(page);

  // The HUD quote is the Phantom boss's quote, character for character.
  const session = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as StoredSession);
  }, SESSION_STORAGE_KEY);
  const phantomRoom = session?.state.level?.rooms.find((r) => r.monsterType === "Phantom");
  expect(phantomRoom, "SpectreSocial has a Phantom room").toBeDefined();
  const quote = page.getByTestId("boss-quote").filter({ visible: true });
  await expect(quote).toHaveCount(1);
  expect(await quote.textContent()).toBe(phantomRoom!.bossFinding.quote);

  await expect(gameRoot(page).locator("canvas")).toBeVisible();
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-phantom-room-spectresocial.png", fullPage: true });

  network.assertClean();
});
