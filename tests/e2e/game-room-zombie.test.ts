// E2E test for the Zombie cellar costume with real WebGL (fine-print-manor task 10.1):
// Hollow Pines → skip the intro → enter the Zombie room → wait for the
// Boss_Ghost to rise and the camera to come to rest → check the HUD shows the
// Zombie boss's exact quote → save screenshots/game-zombie-room-hollow-pines.png.
// Requirements 12.3, 12.5, 13.2.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing the game root reports
// data-text-only="true" and the test fails instead of passing on the text house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample, and guardNetwork fails the test on
// any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole / getByTestId with .filter({ visible: true }).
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

test("Hollow Pines: the Zombie cellar renders in 3D with its risen ghost and the boss quote", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // Arrival → Hallway → the Zombie room. Door clicks are ignored while the
  // camera glides into the hallway, so wait for it to arrive first.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.getByRole("button", { name: "Enter the Zombie room" }).click();
  await waitForSceneReady(page, { requireWebGL: true });

  // Rising (3 s) → choosing: "Banish it" appears once the ghost is up.
  await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
  await waitForCameraAtRest(page);

  // The HUD shows the Zombie boss's exact quote from the stored level.
  const session = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as StoredSession);
  }, SESSION_STORAGE_KEY);
  const zombieRoom = session?.state.level?.rooms.find((r) => r.monsterType === "Zombie");
  expect(zombieRoom, "Hollow Pines has a Zombie room").toBeDefined();
  await expect(page.getByTestId("boss-quote").filter({ visible: true })).toHaveText(zombieRoom!.bossFinding.quote);

  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-zombie-room-hollow-pines.png", fullPage: true });

  network.assertClean();
});
