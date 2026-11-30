import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  // Our e2e files use the *.test.ts naming (mirrors the unit tests).
  testMatch: "**/*.test.ts",
  use: {
    baseURL: "http://localhost:3000",
  },
  // Desktop Chrome only (see product.md "Known limits").
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // Playwright starts the dev server itself, or reuses one that is already running.
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
