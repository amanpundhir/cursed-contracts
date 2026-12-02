// E2E test for the Werewolf library costume with real WebGL (fine-print-manor
// task 10.4): Hollow Pines → skip the intro → enter the Werewolf room → wait
// for the Boss_Ghost to rise and the camera to come to rest → the HUD shows
// the boss clause exactly as quoted (the library's shifting words are
// decoration only and never touch clause text, Requirement 12.9) → save
// screenshots/game-werewolf-room-hollow-pines.png.
// Requirements 12.8, 12.9, 13.2, 14.3, 30.11.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene and fails instead of passing on the text-only house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample, and guardNetwork fails the test on
// any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test } from "@playwright/test";
import {
  SESSION_STORAGE_KEY,
  guardNetwork,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
} from "./helpers/game";

/** The parts of the stored session this test reads. */
interface StoredSession {
  state: {
    level: { rooms: { monsterType: string; bossFinding: { quote: string } }[] } | null;
  };
}

/** A sharp enough frame after the ghost has risen (SwiftShader draws slowly). */
const STABLE_FRAME_MS = 500;
/** Per-test limit for a run through the real 3D scene (SwiftShader draws on the CPU). */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

test("Hollow Pines: the Werewolf library renders in 3D and the HUD shows the boss clause exactly as quoted", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // Arrival → Hallway → the Werewolf room. Door clicks are ignored while the
  // camera glides, so wait for it to come to rest first.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.getByRole("button", { name: "Enter the Werewolf room" }).click();
  await waitForSceneReady(page, { requireWebGL: true });

  // Rising → choosing, with the camera at the encounter viewpoint.
  await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(STABLE_FRAME_MS);

  // The HUD quote is the Werewolf boss's quote, character for character.
  const session = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as StoredSession);
  }, SESSION_STORAGE_KEY);
  const werewolfRoom = session?.state.level?.rooms.find((r) => r.monsterType === "Werewolf");
  expect(werewolfRoom, "Hollow Pines has a Werewolf room").toBeDefined();
  const quote = page.getByTestId("boss-quote").filter({ visible: true });
  await expect(quote).toBeVisible();
  expect(await quote.textContent()).toBe(werewolfRoom!.bossFinding.quote);

  await page.screenshot({ path: "screenshots/game-werewolf-room-hollow-pines.png", fullPage: true });

  network.assertClean();
});
