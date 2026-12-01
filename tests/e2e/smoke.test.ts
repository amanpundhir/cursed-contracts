// Smoke test: the Landing page answers with HTTP 200.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
import { expect, test } from "@playwright/test";

test("landing page responds with HTTP 200", async ({ page }) => {
  const response = await page.goto("/");
  expect(response).not.toBeNull();
  expect(response?.status()).toBe(200);
});
