// Proves Vite's built-in `?raw` import works in Vitest with the "@" path alias.
// The app bundles sample contracts this way (Turbopack rule in next.config.ts).
// Validates: Requirements 4.3, 4.6
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import hollowPines from "@/samples/hollow-pines/contract.txt?raw";

const contractPath = fileURLToPath(
  new URL("../../../src/samples/hollow-pines/contract.txt", import.meta.url),
);

describe("?raw text import", () => {
  it("returns the sample contract file contents as a string", () => {
    expect(typeof hollowPines).toBe("string");
    expect(hollowPines.length).toBeGreaterThan(0);
    expect(hollowPines).toBe(readFileSync(contractPath, "utf8"));
  });
});
