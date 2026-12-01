// E2E tests for the Landing page ("/"): sample cards, notices, upload
// validation, .txt and PDF upload, and the comfort controls.
// Requirements 5.1, 5.3, 5.5, 5.6, 6.2, 6.4, 6.5, 6.6, 7.5, 32.1, 32.2, 32.10-32.12.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// The `apiCalls` fixture below records both paths and asserts zero after every test.
// We never click "Summon the spirits" with valid text, because that would go
// to /summoning, which calls /api/analyze.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so every locator is getByRole/getByLabel or uses .filter({ visible: true }).
//
// `makePdf` was copied verbatim from the old tests/e2e/test-page.test.ts.

import { expect, test as base, type Page } from "@playwright/test";
import {
  MSG_EMPTY_DOCUMENT,
  MSG_TOO_LONG,
  MSG_UNSUPPORTED_TYPE,
  PRIVACY_NOTICE,
} from "../../src/lib/constants";

// Hard-coded rather than imported from src/lib/samples.ts, which uses `?raw`
// imports that only the Next.js and Vitest bundlers understand.
const SAMPLE_NAMES = [
  "Hollow Pines Apartments",
  "Bloodbank Fitness",
  "SpectreSocial",
  "Graveyard Shift Staffing",
  "Sunny Side Studio",
];

/** Builds a tiny valid single-page PDF with one line of text (xref offsets computed). */
export function makePdf(line: string): Buffer {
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

const alert = (page: Page) => page.getByRole("main").getByRole("alert");
const textBox = (page: Page) => page.getByRole("textbox", { name: "Contract text" });
const fileInput = (page: Page) =>
  page.getByLabel("Upload a PDF or text file").filter({ visible: true });
const summon = (page: Page) => page.getByRole("button", { name: "Summon the spirits" });

test("shows the title, five sample cards in order and both notices", async ({ page }) => {
  await openLanding(page);
  await expect(page.getByRole("heading", { level: 1, name: "Cursed Contracts" })).toBeVisible();

  const cards = page.getByRole("region", { name: "Pick a cursed contract" }).getByRole("button");
  await expect(cards).toHaveCount(5);
  await expect(cards).toContainText(SAMPLE_NAMES);

  await expect(page.getByText(PRIVACY_NOTICE).filter({ visible: true })).toBeVisible();
  await expect(
    page.getByText(/contains flashing lights and sudden sounds/).filter({ visible: true }),
  ).toBeVisible();

  await page.screenshot({ path: "screenshots/landing.png", fullPage: true });
});

test("empty text shows the empty-document error", async ({ page }) => {
  await openLanding(page);
  await summon(page).click();
  await expect(alert(page)).toHaveText(MSG_EMPTY_DOCUMENT);
  await expect(page).toHaveURL("/");
});

test("text over 150 KB shows the too-long error", async ({ page }) => {
  await openLanding(page);
  await textBox(page).fill("a ".repeat(80_000)); // 160,000 bytes
  await summon(page).click();
  await expect(alert(page)).toHaveText(MSG_TOO_LONG);
  await expect(page).toHaveURL("/");
});

test("an unsupported file shows the unsupported-type error", async ({ page }) => {
  await openLanding(page);
  await fileInput(page).setInputFiles({
    name: "picture.png",
    mimeType: "image/png",
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  });
  await expect(alert(page)).toHaveText(MSG_UNSUPPORTED_TYPE);
});

test("uploading a .txt file fills the Contract text box", async ({ page }) => {
  await openLanding(page);
  const content = "Hello from a plain text contract file.";
  await fileInput(page).setInputFiles({
    name: "contract.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(content, "utf-8"),
  });
  await expect(textBox(page)).toHaveValue(content);
  await expect(alert(page)).toHaveText("");
});

test("uploading a text-based PDF fills the Contract text box (real pdf.js)", async ({ page }) => {
  await openLanding(page);
  const line = "Tiny test contract for the PDF reader";
  await fileInput(page).setInputFiles({
    name: "tiny.pdf",
    mimeType: "application/pdf",
    buffer: makePdf(line),
  });
  await expect(textBox(page)).toHaveValue(new RegExp(line), { timeout: 20_000 });
  await expect(alert(page)).toHaveText("");
});

test("comfort controls toggle aria-pressed", async ({ page }) => {
  await openLanding(page);
  for (const name of ["Reduced scares", "Mute"]) {
    const button = page.getByRole("button", { name });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
});
