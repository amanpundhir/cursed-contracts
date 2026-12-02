// E2E triangle-budget check for Fine Print Manor with real WebGL
// (fine-print-manor task 15.2, Requirement 28.1): Hollow Pines → skip the
// intro → in the Hallway, and in each of its rooms (Vampire, Werewolf, Zombie)
// once the Boss_Ghost has risen, the Scene draws more than 0 and at most
// 100,000 triangles per frame. Each room is left with "Skip room".
//
// The count comes from the Canvas wrapper (data-testid="game-scene"), where
// Scene.tsx's TriangleCounter writes `renderer.info.render.triangles` for one
// whole frame (scene, shadow maps and every postprocessing pass) as
// `data-triangles`, with the place it showed in `data-triangles-frame` and a
// write counter in `data-triangles-sample`. It writes at a new place and then
// every 30 frames, so the test waits for a fresh sample taken at the right place.
// The run stays on the default High quality (the heavier of the two).
//
// WebGL comes from SwiftShader (launch args in playwright.config.ts). The test
// requires the 3D scene: if WebGL is missing it fails instead of passing on
// the text-only house.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Hollow Pines is a pre-computed sample, and guardNetwork fails the test on any
// request to either route or to another origin.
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

/** Requirement 28.1: at most this many triangles per frame. */
const TRIANGLE_BUDGET = 100_000;

/** Let the camera's last frames settle before sampling (SwiftShader draws slowly). */
const SETTLE_MS = 500;

/** Per-test limit for a run through the real 3D scene (SwiftShader draws on the CPU). */
const WEBGL_TEST_TIMEOUT_MS = 240_000;
/**
 * How long to wait for a fresh sample. Samples are written every 30 frames,
 * and the Pass B rooms draw at about 3 frames a second on SwiftShader (about
 * 10 s per sample alone, more while the other WebGL worker runs).
 */
const SAMPLE_TIMEOUT_MS = 60_000;

/** Hollow Pines' rooms, in the order this test visits them. */
const ROOMS = ["Vampire", "Werewolf", "Zombie"] as const;

function sceneWrapper(page: Page) {
  return page.getByTestId("game-scene").filter({ visible: true });
}

async function sampleNumber(page: Page): Promise<number> {
  const raw = await sceneWrapper(page).getAttribute("data-triangles-sample");
  return raw === null ? 0 : Number(raw);
}

/**
 * Waits for a triangle sample written after `afterSample` for the frame key
 * `frameKey`, and returns its count.
 */
async function freshTriangles(page: Page, frameKey: string, afterSample: number): Promise<number> {
  const wrapper = sceneWrapper(page);
  await expect
    .poll(
      async () => {
        const sample = await sampleNumber(page);
        const frame = await wrapper.getAttribute("data-triangles-frame");
        return sample > afterSample && frame === frameKey;
      },
      { message: `a fresh triangle sample for ${frameKey}`, timeout: SAMPLE_TIMEOUT_MS },
    )
    .toBe(true);
  return Number(await wrapper.getAttribute("data-triangles"));
}

function record(place: string, triangles: number): void {
  console.log(`[triangles] ${place}: ${triangles}`);
  test.info().annotations.push({ type: "triangles", description: `${place}: ${triangles}` });
}

test("Hollow Pines: the Hallway and every room stay within 100,000 triangles per frame", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(WEBGL_TEST_TIMEOUT_MS);
  await page.setViewportSize({ width: 1280, height: 900 });
  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  await startSample(page, "hollow-pines");
  await waitForSceneReady(page, { requireWebGL: true });

  // The room indices, from the stored level (frame keys are "room:<index>").
  const roomTypes = await page.evaluate((key) => {
    const raw = window.sessionStorage.getItem(key);
    if (raw === null) return null;
    const session = JSON.parse(raw) as { state: { level: { rooms: { monsterType: string }[] } | null } };
    return session.state.level?.rooms.map((r) => r.monsterType) ?? null;
  }, SESSION_STORAGE_KEY);
  expect(roomTypes, "stored Hollow Pines rooms").not.toBeNull();

  // Arrival → Hallway, camera at rest.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await waitForSceneReady(page, { requireWebGL: true });
  await waitForCameraAtRest(page);
  await page.waitForTimeout(SETTLE_MS);
  const hallway = await freshTriangles(page, "hallway:-", await sampleNumber(page));
  record("Hallway", hallway);
  expect(hallway).toBeGreaterThan(0);
  expect(hallway).toBeLessThanOrEqual(TRIANGLE_BUDGET);

  for (const monster of ROOMS) {
    const index = roomTypes!.indexOf(monster);
    expect(index, `Hollow Pines has a ${monster} room`).toBeGreaterThanOrEqual(0);

    // Door clicks are ignored while the camera glides, so it is at rest here.
    await page.getByRole("button", { name: `Enter the ${monster} room` }).click();
    await waitForSceneReady(page, { requireWebGL: true });
    const skip = page.getByRole("button", { name: "Skip room" });
    await expect(skip).toBeVisible({ timeout: 15_000 });
    // "Banish it" appears once the ghost has risen (and the parchment is up).
    await expect(page.getByRole("button", { name: "Banish it" })).toBeVisible({ timeout: 15_000 });
    await waitForCameraAtRest(page);
    await page.waitForTimeout(SETTLE_MS);
    const triangles = await freshTriangles(page, `room:${index}`, await sampleNumber(page));
    record(`${monster} room`, triangles);
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThanOrEqual(TRIANGLE_BUDGET);

    // "Skip room" is dropped mid-glide; the camera is at rest (checked above).
    await skip.click();
    if (monster !== ROOMS[ROOMS.length - 1]) {
      await expect(page.getByRole("button", { name: `Enter the ${monster} room` })).toHaveCount(0, {
        timeout: 15_000,
      });
      await waitForSceneReady(page, { requireWebGL: true });
      await waitForCameraAtRest(page);
    }
  }

  // The last skip leads to the Exit.
  await expect(page.getByRole("heading", { name: "Exit", exact: true })).toBeVisible({ timeout: 15_000 });

  network.assertClean();
});
