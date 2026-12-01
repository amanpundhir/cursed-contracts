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
// 30.11), and the text-only test fails if any /api/* request is made.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so locators use getByRole (which skips hidden elements) or .filter({ visible: true }).
import { expect, test, type Page } from "@playwright/test";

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
}) => {
  // Every canvas context request fails, so the WebGL probe reports no WebGL.
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = function getContext() {
      return null;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });

  const apiRequests: string[] = [];
  page.on("request", (req) => {
    const p = new URL(req.url()).pathname;
    if (p.startsWith("/api/")) apiRequests.push(`${req.method()} ${p}`);
  });

  // Landing → Hollow Pines (a sample, no AI call) → Choice → enter the house.
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Reduced scares" })).toBeEnabled();
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });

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

  expect(apiRequests, "requests to /api/*").toEqual([]);
});
