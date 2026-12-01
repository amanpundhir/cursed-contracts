// E2E tests for POST /api/analyze using the mock LLM provider (see playwright.config.ts).
// No real AI call is made.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 4 requests to /api/analyze and 0 to /api/madame-clause
// (1 GET and 3 POSTs; only POSTs count toward the rate limit, but all 4 are
// counted here to stay on the safe side).
// Requirements 7.1, 7.2, 7.5.

import { expect, test } from "@playwright/test";
import { CONTRACT_TEXT, VALID_CLAUSE } from "./fixtures/contract-text";

test("GET /api/analyze returns 405", async ({ request }) => {
  const res = await request.get("/api/analyze");
  expect(res.status()).toBe(405);
  expect(await res.json()).toEqual({ error: "method-not-allowed" });
});

test("POST with text over 150 KB returns 413 too-long", async ({ request }) => {
  const text = "a ".repeat(80_000); // 160,000 bytes
  const res = await request.post("/api/analyze", { data: { text } });
  expect(res.status()).toBe(413);
  expect((await res.json()).error).toBe("too-long");
});

test("POST with a missing text field returns 422", async ({ request }) => {
  const res = await request.post("/api/analyze", { data: {} });
  expect(res.status()).toBe(422);
  expect((await res.json()).error).toBe("invalid-request");
});

test("POST with a valid contract returns the validated finding and a rejection", async ({
  request,
}) => {
  const res = await request.post("/api/analyze", { data: { text: CONTRACT_TEXT } });
  expect(res.status()).toBe(200);
  const body = await res.json();

  expect(body.meta.rejectedCount).toBeGreaterThanOrEqual(1);
  expect(body.result.rejectionLog.length).toBeGreaterThanOrEqual(1);
  expect(body.meta.rejectedCount).toBe(body.result.rejectionLog.length);

  expect(body.result.findings).toHaveLength(1);
  const finding = body.result.findings[0];
  expect(finding.monsterType).toBe("Zombie");
  expect(finding.severity).toBe("Curse");
  expect(CONTRACT_TEXT.slice(finding.startIndex, finding.endIndex)).toBe(VALID_CLAUSE);
});
