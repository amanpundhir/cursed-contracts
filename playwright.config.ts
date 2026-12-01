import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The e2e suite runs on its OWN port so it never talks to a dev server you started
// yourself (which may hold a real API key). 3100 keeps it away from `npm run dev` on 3000.
const E2E_PORT = 3100;
const BASE_URL = `http://localhost:${E2E_PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  // Our e2e files use the *.test.ts naming (mirrors the unit tests).
  testMatch: "**/*.test.ts",
  use: {
    baseURL: BASE_URL,
  },
  // Desktop Chrome only (see product.md "Known limits").
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // Playwright starts a fresh dev server in "test" mode with the MOCK LLM provider,
  // so e2e tests never call a real AI service. The mock provider only works when
  // NODE_ENV is "test" (see src/analysis/llm-adapter.ts).
  webServer: {
    command: `npm run dev -- --port ${E2E_PORT}`,
    url: BASE_URL,
    // Never reuse a running server: it could be a normal dev server with a real key.
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: "test",
      LLM_PROVIDER: "mock",
      LLM_MODEL: "mock-model",
      LLM_API_KEY: "mock-key",
      LLM_MOCK_FIXTURE: path.join(__dirname, "tests", "e2e", "fixtures", "analyze-mock.json"),
      LLM_MOCK_CHAT_FIXTURE: path.join(__dirname, "tests", "e2e", "fixtures", "madame-mock.json"),
    },
  },
});
