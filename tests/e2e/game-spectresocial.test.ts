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
  hallwayPointerNdcFor,
  startSample,
  waitForCameraAtRest,
  waitForSceneReady,
  type Vec3,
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

// Written out from src/game (e2e files never import the app): the first
// hallway wall place in hallway/hallwayPlaces.ts, the right wall
// (x = halfWidth 2 - inset 0.03) at z -0.2, centred 1.6 m up. The first entry
// of level.hallwayFindings (the easter egg) is drawn there. The hallway camera
// and mouse-look maths live in helpers/game.ts (hallwayPointerNdcFor).
const FIRST_WALL_CLAUSE_CENTRE: Vec3 = [1.97, 1.6, -0.2];

/** Lets mouse look (rate 5/s) and the beam (rate 14/s) settle on the pointer. */
const SETTLE_MS = 500;

/** Per-test limit for a run through the real 3D scene. */
const WEBGL_TEST_TIMEOUT_MS = 60_000;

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

  // The list is a drawer over the full-screen scene: close it again so the
  // 3D wall is in view and the pointer reaches the canvas.
  await page.getByRole("button", { name: "Read the walls" }).click();
  await expect(entry).toHaveCount(0);

  // Point the flashlight at the easter egg on the 3D wall: the first hallway
  // wall place, so it must be the first hallway finding.
  expect(level!.hallwayFindings[0]?.monsterType).toBe("easter-egg");
  const canvas = gameRoot(page).locator("canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  expect(box, "canvas box").not.toBeNull();
  const ndc = hallwayPointerNdcFor(FIRST_WALL_CLAUSE_CENTRE, box!.width / box!.height);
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
