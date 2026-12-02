// E2E tests for the /game shell (fine-print-manor task 6.9):
// - with JavaScript off, /game is the static shell: the "Fine Print Manor"
//   heading and no <canvas> (Requirement 2.2);
// - with WebGL unavailable, the Text_Only_House runs: the notice shows, no
//   <canvas>, the Comfort_Controls stay usable, and the HUD buttons reach The
//   Reckoning (Requirements 1.6, 25.1, 25.3, 30.10).
// Requirements 1.3, 1.6, 2.2, 25.1, 25.3, 30.10, 30.11.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// It uses only the Hollow Pines sample, which is pre-computed (Requirement
// 30.11), and the text-only test's guardNetwork fails on any request to
// /api/analyze, /api/madame-clause or another origin.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test, type Page } from "@playwright/test";
import { guardNetwork, startSample } from "./helpers/game";

const HOUSE_NAME = "Fine Print Manor";
// Written out here (not imported from src/game/hud) so the test checks the
// page against an independent copy of the wording.
const TEXT_ONLY_NOTICE = "Your browser can't show the 3D house, so here is the text version.";

/** Checks the three Comfort_Controls in the site header are visible and enabled (copied from flow-sample.test.ts). */
async function expectComfortControls(page: Page, label: string): Promise<void> {
  const group = page.getByRole("group", { name: "Comfort controls" });
  for (const control of [
    group.getByRole("button", { name: "Reduced scares" }),
    group.getByRole("button", { name: "Mute" }),
    group.getByRole("slider", { name: "Volume" }),
  ]) {
    await expect(control, `${label}: comfort control`).toBeVisible();
    await expect(control, `${label}: comfort control`).toBeEnabled();
  }
}

test("with JavaScript disabled, /game shows the Fine Print Manor heading and no canvas", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  try {
    const page = await context.newPage();
    const response = await page.goto("/game");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: HOUSE_NAME })).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("without WebGL, the text-only house shows its notice and the HUD reaches The Reckoning", async ({
  page,
  baseURL,
}) => {
  // Every canvas context request fails, so the WebGL probe reports no WebGL.
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = function getContext() {
      return null;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

  const network = guardNetwork(page, baseURL ?? "http://localhost:3100");

  // Landing → Hollow Pines (a sample, no AI call) → Choice → enter the house.
  await startSample(page, "hollow-pines");

  // The Text_Only_House: notice, data attributes, no canvas (25.1, 25.3).
  await expect(page.getByText(TEXT_ONLY_NOTICE, { exact: true })).toBeVisible({ timeout: 15_000 });
  const root = page.getByTestId("game-root").filter({ visible: true });
  await expect(root).toHaveAttribute("data-text-only", "true");
  await expect(root).toHaveAttribute("data-scene-ready", "true");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expectComfortControls(page, "Text-only house");

  // HUD only: Arrival → Hallway → Exit → The Reckoning.
  await page.getByRole("button", { name: "Skip intro" }).click();
  await page.getByRole("button", { name: "Leave house early" }).click();
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Verdict", exact: true })).toBeVisible({
    timeout: 15_000,
  });

  network.assertClean();
});
