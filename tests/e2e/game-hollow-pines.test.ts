// E2E test for Fine Print Manor with real WebGL (fine-print-manor tasks 7.10, 9.6):
// Hollow Pines → screenshot the Arrival once the front door has swung open →
// skip the intro → screenshot the Hallway → enter the Vampire room →
// screenshot the room → wait for the Boss_Ghost to rise → screenshot the
// encounter → banish it with "Rewrite 1" through the HUD → back in the
// Hallway, the session's banishedChoices maps the Vampire boss's
// Finding_Index to 0.
// Requirements 8.1, 26.1, 30.1, 30.2, 30.4, 30.6, 30.8, 30.9, 30.11.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing the game root reports
// data-text-only="true" and the test fails instead of passing on the text house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample (Requirement 30.11), and guardNetwork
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
  startIndex: number;
  endIndex: number;
  quote: string;
}
interface StoredSession {
  state: {
    level: {
      rooms: { monsterType: string; bossFinding: StoredFinding }[];
      allFindings: StoredFinding[];
    } | null;
    banishedChoices: Record<string, number>;
  };
}

/** A sharp enough frame after the ghost has risen (SwiftShader draws slowly). */
const STABLE_FRAME_MS = 500;

/**
 * The Arrival's front door (src/game/hallway/FrontDoor.tsx) starts to swing
 * 0.9 s after the Arrival's first frame and takes 3.2 s, so it is fully open
 * by about 4.1 s. There is no "door open" signal on the page, so the test
 * waits a little longer than that. The Arrival itself lasts about 15 s, so
 * the run is still at the front door.
 */
const FRONT_DOOR_OPEN_MS = 4_500;

/** Per-test limit for a run through the real 3D scene (SwiftShader draws on the CPU). */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

test("Hollow Pines: the Vampire room renders in 3D, the ghost rises, and banishing with Rewrite 1 is saved", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  // The ghost and the HUD are both inside a 60vh canvas box; a taller window
  // makes the screenshots easier to read.
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // The Arrival: the house front at night, the door swung open onto the warm hall.
  const skipIntro = page.getByRole("button", { name: "Skip intro" });
  await expect(skipIntro).toBeVisible();
  await page.waitForTimeout(FRONT_DOOR_OPEN_MS);
  await page.screenshot({ path: "screenshots/game-arrival-hollow-pines.png", fullPage: true });

  // Arrival → Hallway → the Vampire room. Door clicks are ignored while the
  // camera glides into the hallway, so wait for it to arrive first.
  await skipIntro.click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.screenshot({ path: "screenshots/game-hallway-hollow-pines.png", fullPage: true });
  await page.getByRole("button", { name: "Enter the Vampire room" }).click();
  // The first frame of the room: the wide view from the doorway, where the glide starts.
  await waitForSceneReady(page, { requireWebGL: true });
  await expect(gameRoot(page).locator("canvas")).toBeVisible();
  await page.screenshot({ path: "screenshots/game-vampire-room-hollow-pines.png", fullPage: true });

  // Rising (3 s) → choosing: the HUD offers "Banish it" once the ghost is up,
  // and the camera has glided in to the close encounter viewpoint.
  const banish = page.getByRole("button", { name: "Banish it" });
  await expect(banish).toBeVisible({ timeout: 15_000 });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-ghost-encounter-vampire.png", fullPage: true });

  // Banish it → Rewrite 1. The 2 s dissolve plays, then the run returns to the Hallway.
  await banish.click();
  await page.getByRole("button", { name: /^Rewrite 1\b/ }).click();
  await expect(page.getByRole("button", { name: "Enter the Werewolf room" })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Enter the Vampire room" })).toHaveCount(0);

  // The session maps the Vampire boss's Finding_Index to rewrite index 0.
  // Findings are copies after the sessionStorage round trip, so the index is
  // found by startIndex / endIndex / quote, never by object identity.
  const read = () =>
    page.evaluate((key) => {
      const raw = window.sessionStorage.getItem(key);
      return raw === null ? null : (JSON.parse(raw) as StoredSession);
    }, SESSION_STORAGE_KEY);
  const session = await read();
  expect(session?.state.level, "stored level").not.toBeNull();
  const level = session!.state.level!;
  const vampireRoom = level.rooms.find((r) => r.monsterType === "Vampire");
  expect(vampireRoom, "Hollow Pines has a Vampire room").toBeDefined();
  const boss = vampireRoom!.bossFinding;
  const matches = level.allFindings
    .map((f, i) => ({ f, i }))
    .filter(
      ({ f }) => f.startIndex === boss.startIndex && f.endIndex === boss.endIndex && f.quote === boss.quote,
    );
  expect(matches, "exactly one finding matches the Vampire boss").toHaveLength(1);
  const bossIndex = matches[0].i;

  await expect.poll(async () => (await read())?.state.banishedChoices ?? null).toEqual({
    [String(bossIndex)]: 0,
  });

  network.assertClean();
});
