// E2E test for Fine Print Manor with real WebGL (fine-print-manor tasks 7.10, 9.6, 13.2):
// Hollow Pines → screenshot the Arrival once the front door has swung open →
// skip the intro → screenshot the Hallway → enter the Vampire room →
// screenshot the room → wait for the Boss_Ghost to rise → screenshot the
// encounter → banish it with "Rewrite 1" through the HUD → back in the
// Hallway, the session's banishedChoices maps the Vampire boss's
// Finding_Index to 0 → enter the Werewolf room → "Let it be" → enter the
// Zombie room → "Skip room" → the Exit: the HUD says "1 ghost follows you
// out…", screenshot the Werewolf ghost beside the path → "Skip to The
// Reckoning" → the Verdict says "You banished 1 ghost. 1 still follows you."
// and the session holds the Werewolf boss in ignoredIndices, the skipped
// Zombie boss nowhere, and playedGame true.
// Requirements 5.3, 8.1, 17.2, 17.4, 26.1, 30.1, 30.2, 30.3, 30.4, 30.6,
// 30.8, 30.9, 30.11.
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
  SLOW_WEBGL_TIMEOUT_MS,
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
    ignoredIndices: number[];
    playedGame: boolean;
  };
}

/** buildExitLine(1) in src/game/logic/exitLine.ts (written out: e2e tests don't import src/game). */
const EXIT_LINE_ONE_GHOST = "1 ghost follows you out…";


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
const WEBGL_TEST_TIMEOUT_MS = 240_000;

test("Hollow Pines: the Vampire room renders in 3D, the ghost rises, and banishing with Rewrite 1 is saved", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  // The game fills the window with the HUD over the canvas; a taller window
  // gives the HUD room below the ghost.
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
  await skipIntro.click({ timeout: SLOW_WEBGL_TIMEOUT_MS });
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
  // The HUD's "Banish it" also opens the larger rewrite plaques in 3D (one
  // shared state in GameRoot), each with a preview of its rewrite.
  await banish.click();
  const rewriteOne = page.getByRole("button", { name: /^Rewrite 1\b/ });
  await expect(rewriteOne).toBeVisible();
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-rewrite-plaques-vampire.png", fullPage: true });
  await rewriteOne.click();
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

  // Hallway → the Werewolf room → "Let it be". Door clicks are ignored while
  // the camera glides back into the hallway, so wait for it to arrive first.
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.getByRole("button", { name: "Enter the Werewolf room" }).click();
  await waitForSceneReady(page, { requireWebGL: true });
  const letItBe = page.getByRole("button", { name: "Let it be" });
  await expect(letItBe).toBeVisible({ timeout: 15_000 });
  await letItBe.click();
  // The ghost grins and attaches (the outro), then the run is back in the Hallway.
  const enterZombie = page.getByRole("button", { name: "Enter the Zombie room" });
  await expect(enterZombie).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Enter the Werewolf room" })).toHaveCount(0);

  // Hallway → the Zombie room → "Skip room". Skip is ignored while the camera
  // glides in, so wait for it to stop. That was the last room: on to the Exit.
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await enterZombie.click();
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  // The Exit is photographed under reduced motion (see below).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Skip room" }).click();

  // The Exit: the HUD names it and says how many ghosts follow (buildExitLine(1)).
  await expect(page.getByRole("heading", { name: "Exit", exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await expect(
    page.getByRole("region", { name: "Game controls" }).getByText(EXIT_LINE_ONE_GHOST, { exact: true }),
  ).toBeVisible();
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  // Under reduced motion every Following_Ghost is at its spot beside the path
  // from the first frame and the door stays open, so the picture does not
  // depend on how fast SwiftShader draws (the animated drift runs on the
  // scene clock, far slower than the wall-clock 15 s Exit timeout here).
  await page.waitForTimeout(STABLE_FRAME_MS);
  await page.screenshot({ path: "screenshots/game-exit-following-ghosts.png", fullPage: true });

  // "Skip to The Reckoning" ends the run long before the 15 s Exit timeout.
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(
    page.getByText("You banished 1 ghost. 1 still follows you.", { exact: true }).filter({ visible: true }),
  ).toBeVisible({ timeout: 15_000 });

  // The saved choices: the Vampire banished with rewrite 0, the Werewolf let
  // be, the skipped Zombie in neither (a skip writes nothing, Decision D1).
  const indexOfBoss = (monsterType: string): number => {
    const room = level.rooms.find((r) => r.monsterType === monsterType);
    expect(room, `Hollow Pines has a ${monsterType} room`).toBeDefined();
    const b = room!.bossFinding;
    const found = level.allFindings
      .map((f, i) => ({ f, i }))
      .filter(({ f }) => f.startIndex === b.startIndex && f.endIndex === b.endIndex && f.quote === b.quote);
    expect(found, `exactly one finding matches the ${monsterType} boss`).toHaveLength(1);
    return found[0].i;
  };
  const werewolfIndex = indexOfBoss("Werewolf");
  const zombieIndex = indexOfBoss("Zombie");

  const final = await read();
  expect(final?.state.playedGame).toBe(true);
  expect(final?.state.banishedChoices).toEqual({ [String(bossIndex)]: 0 });
  expect(final?.state.ignoredIndices).toContain(werewolfIndex);
  expect(final?.state.ignoredIndices).not.toContain(zombieIndex);
  expect(Object.keys(final?.state.banishedChoices ?? {})).not.toContain(String(zombieIndex));

  network.assertClean();
});
