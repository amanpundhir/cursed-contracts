// E2E tests for the bare development test page ("/"), using the mock LLM provider
// (see playwright.config.ts). No real AI call is made.
//
// Rate-limit budget (10 POSTs per minute per IP, shared by every file because the
// workers share one server): api-analyze.test.ts sends 4, this file sends exactly 1
// (the successful analysis). The empty and over-cap tests assert ZERO requests.
// Total: 5.
// Requirement 3.8.

import { expect, test, type Page } from "@playwright/test";
import { MSG_EMPTY_DOCUMENT, MSG_TOO_LONG, MSG_UNSUPPORTED_TYPE } from "../../src/lib/constants";
import { CONTRACT_TEXT, VALID_CLAUSE } from "./fixtures/contract-text";

const PRIVACY = "Your file never leaves your device. Only its text is sent for analysis.";

/** Opens the page and waits until React has attached its event handlers. */
async function openPage(page: Page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
}

/** Counts every request to /api/analyze made by the page. */
function countApiCalls(page: Page): { count: () => number } {
  let n = 0;
  page.on("request", (req) => {
    if (req.url().includes("/api/analyze")) n += 1;
  });
  return { count: () => n };
}

/** Builds a tiny valid single-page PDF with one line of text (xref offsets computed). */
function makePdf(line: string): Buffer {
  const stream = `BT /F1 12 Tf 50 700 Td (${line}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

test("page loads with textarea, submit button and privacy message", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.locator("textarea")).toBeVisible();
  await expect(page.getByRole("button", { name: "Analyze" })).toBeVisible();
  await expect(page.getByText(PRIVACY)).toBeVisible();
});

test("analyzing the sample contract shows the mocked result", async ({ page }) => {
  await openPage(page);
  await page.getByLabel("Contract text").fill(CONTRACT_TEXT);
  await page.getByRole("button", { name: "Analyze" }).click();

  const result = page.getByTestId("analysis-result");
  await expect(result).toBeVisible();
  await expect(result).toContainText("Sample Gym Membership Agreement");
  await expect(result).toContainText(VALID_CLAUSE);
  await expect(result).toContainText("quote-not-found");
  await expect(page.getByText(/Rejected findings: [1-9]/)).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveText("");

  await page.screenshot({ path: "screenshots/analysis-test-page-result.png", fullPage: true });
});

test("empty text shows the empty-document error and makes no API call", async ({ page }) => {
  const api = countApiCalls(page);
  await openPage(page);
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(MSG_EMPTY_DOCUMENT);
  expect(api.count()).toBe(0);
});

test("text over 150 KB shows the too-long error and makes no API call", async ({ page }) => {
  const api = countApiCalls(page);
  await openPage(page);
  await page.getByLabel("Contract text").fill("a ".repeat(80_000)); // 160,000 bytes
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(MSG_TOO_LONG);
  expect(api.count()).toBe(0);
});

test("uploading a .txt file fills the textarea", async ({ page }) => {
  await openPage(page);
  const content = "Hello from a plain text contract file.";
  await page.locator('input[type="file"]').setInputFiles({
    name: "contract.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(content, "utf-8"),
  });
  await expect(page.getByLabel("Contract text")).toHaveValue(content);
});

test("uploading an unsupported file shows the unsupported-type error", async ({ page }) => {
  const api = countApiCalls(page);
  await openPage(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: "picture.png",
    mimeType: "image/png",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  await expect(page.locator("main").getByRole("alert")).toHaveText(MSG_UNSUPPORTED_TYPE);
  expect(api.count()).toBe(0);
});

test("uploading a text-based PDF fills the textarea (real pdf.js in the browser)", async ({
  page,
}) => {
  await openPage(page);
  const line = "Tiny test contract for the PDF reader";
  await page.locator('input[type="file"]').setInputFiles({
    name: "tiny.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(line),
  });
  await expect(page.getByLabel("Contract text")).toHaveValue(new RegExp(line), {
    timeout: 20_000,
  });
  await expect(page.locator("main").getByRole("alert")).toHaveText("");
});
