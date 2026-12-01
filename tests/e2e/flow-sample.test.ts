// E2E tests for the sample flow: Landing → Summoning → Choice (later tasks add
// Lures, the game path and The Reckoning).
// Requirements 8.3, 12.1, 26.5, 32.3, 32.10, 32.11.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Samples are pre-computed, so they never call the AI. The `apiCalls` fixture
// below records both paths and asserts zero after every test.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so every locator is getByRole or uses .filter({ visible: true }). Several
// role="alert" elements can exist at once (the hidden Landing form, the Next.js
// route announcer), so alerts and headings are matched by their text.
import { expect, test as base, type Page } from "@playwright/test";

/** Records requests to the two AI endpoints and asserts there were none after each test. */
const test = base.extend<{ apiCalls: string[] }>({
  apiCalls: [
    async ({ page }, use) => {
      const calls: string[] = [];
      page.on("request", (req) => {
        const path = new URL(req.url()).pathname;
        if (path.startsWith("/api/analyze") || path.startsWith("/api/madame-clause")) {
          calls.push(`${req.method()} ${path}`);
        }
      });
      await use(calls);
      expect(calls, "requests to /api/analyze or /api/madame-clause").toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens the Landing and waits until React has hydrated (comfort controls become enabled). */
async function openLanding(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Reduced scares" })).toBeEnabled();
}

const RECOVERY_LINE = "This house is empty. The ghosts have wandered off.";

test("a sample card goes to Summoning, then to /choice within 1,500 ms with no AI request", async ({
  page,
  apiCalls,
}) => {
  // The dev server compiles a route on its first visit, which can take seconds.
  // Warm both routes up first so the 1,500 ms check measures our redirect, not
  // the compiler. These are page requests, not /api calls. The Choice page
  // arrives in task 9, so /choice may be a 404 for now: we only assert the URL.
  await page.request.get("/summoning");
  await page.request.get("/choice");

  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();

  await expect(page).toHaveURL("/summoning");
  await expect(page).toHaveURL("/choice", { timeout: 1_500 });
  expect(apiCalls).toEqual([]);
});

test("opening /summoning in a fresh context shows the Recovery_Screen", async ({ page }) => {
  // Playwright gives every test a new browser context, so the session is empty.
  await page.goto("/summoning");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the start" }).filter({ visible: true }),
  ).toBeVisible();
});
