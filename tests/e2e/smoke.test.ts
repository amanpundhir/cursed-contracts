import { expect, test } from "@playwright/test";

test("landing page responds with HTTP 200", async ({ page }) => {
  const response = await page.goto("/");
  expect(response).not.toBeNull();
  expect(response?.status()).toBe(200);
});
