// E2E test for Fine Print Manor played with the keyboard only (fine-print-manor
// task 15.1): Hollow Pines → Tab to "Skip intro" + Enter → focus moves by
// itself to "Enter the Vampire room" → Enter → once the ghost has risen, focus
// moves to "Banish it" → Space → focus moves to "Rewrite 1" → Enter → after
// the outro, back in the Hallway, focus is on "Enter the Werewolf room" → the
// session's banishedChoices maps the Vampire boss's Finding_Index to 0 → Tab
// to "Leave house early" + Enter → the Exit, focus on "Skip to The Reckoning"
// → Enter → /reckoning.
// Requirements 20.2, 20.3, 30.7.
//
// Landing and Choice are reached with startSample (mouse clicks there are
// setup, not part of the game). From /game on, the test uses only
// page.keyboard (Tab, Enter, Space): no .click() on any game control.
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene, so focus is checked with the canvas and camera glides
// in play, and fails instead of passing on the text-only house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample, and guardNetwork
// fails the test on any request to either route or to another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  SESSION_STORAGE_KEY,
  guardNetwork,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
} from "./helpers/game";

/** The parts of the stored session this test reads. */
interface StoredFinding {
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

/** Enough Tab presses to cross the header controls and the HUD. */
const MAX_TABS = 30;

/** Presses Tab until `target` has focus (fails after MAX_TABS presses). */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < MAX_TABS; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test("Hollow Pines: the Vampire room can be played with Tab, Enter and Space, and focus follows each new choice", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // The Arrival. On first render focus stays on the page heading, so Tab to "Skip intro".
  const skipIntro = page.getByRole("button", { name: "Skip intro" });
  await expect(skipIntro).toBeVisible();
  await tabTo(page, skipIntro);
  await page.keyboard.press("Enter");

  // The Hallway: focus moves by itself to the first door, in level.rooms order.
  const enterVampire = page.getByRole("button", { name: "Enter the Vampire room" });
  await expect(enterVampire).toBeFocused({ timeout: 15_000 });
  // Room changes are ignored while the camera glides, so wait for it to arrive.
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.keyboard.press("Enter");

  // The Vampire room: once the ghost has risen (about 3 s), focus is on "Banish it".
  await waitForSceneReady(page, { requireWebGL: true });
  const banish = page.getByRole("button", { name: "Banish it" });
  await expect(banish).toBeFocused({ timeout: 15_000 });
  await page.keyboard.press("Space");

  // The rewrites open and focus moves to the first one.
  const rewriteOne = page.getByRole("button", { name: /^Rewrite 1\b/ });
  await expect(rewriteOne).toBeFocused();
  await page.keyboard.press("Enter");

  // The 2 s dissolve, then the Hallway: focus is on the first door still unvisited.
  const enterWerewolf = page.getByRole("button", { name: "Enter the Werewolf room" });
  await expect(enterWerewolf).toBeFocused({ timeout: 15_000 });
  await expect(enterVampire).toHaveCount(0);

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
  await expect.poll(async () => (await read())?.state.banishedChoices ?? null).toEqual({
    [String(matches[0].i)]: 0,
  });

  // Leave early: Tab past the remaining doors to "Leave house early" and press Enter.
  const leaveEarly = page.getByRole("button", { name: "Leave house early" });
  await tabTo(page, leaveEarly);
  await page.keyboard.press("Enter");

  // The Exit: focus moves to "Skip to The Reckoning".
  await expect(page.getByRole("heading", { name: "Exit", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  const skipToReckoning = page.getByRole("button", { name: "Skip to The Reckoning" });
  await expect(skipToReckoning).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });

  network.assertClean();
});
