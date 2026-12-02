// E2E test for the Mummy crypt costume with real WebGL (fine-print-manor task 10.3):
// Graveyard Shift → skip the intro → enter the Mummy room → wait for the
// Boss_Ghost to rise and the camera to settle → screenshot the encounter.
// The HUD's boss quote equals the Mummy room's bossFinding.quote in the session.
// Requirements 12.3, 12.7, 13.2.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing the game root reports
// data-text-only="true" and the test fails instead of passing on the text house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Graveyard Shift is a pre-computed sample, and guardNetwork fails the test on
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

test("Graveyard Shift: the Mummy crypt renders in 3D and the HUD shows the boss quote", async ({ page, baseURL }) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "graveyard-shift");
  await waitForSceneReady(page, { requireWebGL: true });

  // Arrival → Hallway → the Mummy room. Door clicks are ignored while the
  // camera glides into the hallway, so wait for it to arrive first.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.getByRole("button", { name: "Enter the Mummy room" }).click();
  await waitForSceneReady(page, { requireWebGL: true });

  // Rising → choosing: "Banish it" appears once the ghost is up and the
  // camera has glided to the close encounter viewpoint.
  await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-mummy-room-graveyard-shift.png", fullPage: true });

  // The HUD quotes the Mummy boss clause exactly as stored in the session.
  const session = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as StoredSession);
  }, SESSION_STORAGE_KEY);
  const mummyRoom = session?.state.level?.rooms.find((r) => r.monsterType === "Mummy");
  expect(mummyRoom, "Graveyard Shift has a Mummy room").toBeDefined();
  await expect(page.getByTestId("boss-quote").filter({ visible: true })).toHaveText(mummyRoom!.bossFinding.quote);

  network.assertClean();
});
