import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The e2e suite runs on its OWN port so it never talks to a dev server you started
// yourself (which may hold a real API key). 3100 keeps it away from `npm run dev` on 3000.
const E2E_PORT = 3100;
const BASE_URL = `http://localhost:${E2E_PORT}`;

// Real WebGL in headless Chromium, drawn on the CPU by SwiftShader (through
// ANGLE), so the 3D screenshots show the actual scene on any machine, with or
// without a GPU.
const SWIFTSHADER_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

// The e2e files that drive the real 3D scene. SwiftShader draws every frame on
// the CPU, nonstop, so two of these pages running beside the other files
// starve them (the flow tests time their page changes in milliseconds). They
// run in their own project, after every other file has finished, and at most
// WEBGL_WORKERS at a time: six of them at once starve each other too (the
// Summoning → Choice step missed its 15 s limit in five of six files).
const WEBGL_WORKERS = 2;
const WEBGL_TESTS = [
  "**/game-hollow-pines.test.ts",
  "**/game-spectresocial.test.ts",
  "**/game-sunny-side.test.ts",
  "**/game-room-*.test.ts",
  "**/game-keyboard.test.ts",
  "**/game-performance.test.ts",
  "**/game-first-person.test.ts",
  // It plays through the real 3D house too. Since the PBR rebuild (CC0 models,
  // textures, shadows) its SwiftShader frames starved flow-sample's 1,500 ms
  // Summoning check when the two ran side by side.
  "**/flow-upload.test.ts",
];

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
      testIgnore: WEBGL_TESTS,
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { args: SWIFTSHADER_ARGS },
      },
    },
    {
      name: "chromium-webgl",
      testMatch: WEBGL_TESTS,
      dependencies: ["chromium"],
      workers: WEBGL_WORKERS,
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { args: SWIFTSHADER_ARGS },
      },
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
