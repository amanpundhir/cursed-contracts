import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Matches the "@/*" path in tsconfig.json
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    // Default is node; browser-style tests opt into jsdom per file later.
    environment: "node",
    include: [
      "tests/unit/**/*.test.ts",
      "tests/unit/**/*.test.tsx",
      "tests/property/**/*.test.ts",
    ],
    // tests/e2e belongs to Playwright, never Vitest.
    exclude: ["**/node_modules/**", "tests/e2e/**"],
  },
});
