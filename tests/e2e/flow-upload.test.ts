// E2E test for the upload path with the mock LLM provider (see playwright.config.ts):
// Landing (paste text) → Summoning → Choice → Fine Print Manor (HUD) → The Reckoning.
// Requirements 6.8, 8.4, 8.5, 26.4, 32.6, 32.11, 32.12.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends EXACTLY 1 request to /api/analyze and 0 to /api/madame-clause.
// With api-analyze.test.ts (4 to /api/analyze) the suite total is 5 of 10 for
// /api/analyze; madame.test.ts sends the suite's only /api/madame-clause
// request (1 of 10). The tests run serially in one worker, so the module-level
// `totals` below count every request across the whole file, and afterAll
// asserts the totals.
//
// The mock fixture (fixtures/analyze-mock.json) has two findings. Only the
// Zombie one survives validation: its quote is VALID_CLAUSE, word for word.
// The "Banshee" one has an unknown monster type and an invented quote, so the
// validator drops it and it must never reach the page.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so every locator is getByRole/getByTestId scoped to visible elements or uses
// .filter({ visible: true }).
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Page } from "@playwright/test";
import { CONTRACT_TEXT, VALID_CLAUSE } from "./fixtures/contract-text";

type MockFinding = { quote: string; monsterType: string; severity: string; curseLine: string };
type AnalyzeMock = { documentTitle: string; otherPartyName: string; findings: MockFinding[] };

const MOCK = JSON.parse(
  readFileSync(path.join(process.cwd(), "tests", "e2e", "fixtures", "analyze-mock.json"), "utf8"),
) as AnalyzeMock;

const ZOMBIE = MOCK.findings.find((f) => f.monsterType === "Zombie");
const BANSHEE = MOCK.findings.find((f) => f.monsterType === "Banshee");

// ── Whole-file request counter ─────────────────────────────────────────────

// One worker, in order, so `totals` sees every test in this file.
base.describe.configure({ mode: "serial" });

const totals = { analyze: 0, madame: 0 };

/** Counts POSTs to the two AI endpoints for this test and adds them to `totals`. */
const test = base.extend<{ apiCalls: { analyze: number; madame: number } }>({
  apiCalls: [
    async ({ page }, use) => {
      const calls = { analyze: 0, madame: 0 };
      page.on("request", (req) => {
        if (req.method() !== "POST") return;
        const p = new URL(req.url()).pathname;
        if (p.startsWith("/api/analyze")) {
          calls.analyze += 1;
          totals.analyze += 1;
        } else if (p.startsWith("/api/madame-clause")) {
          calls.madame += 1;
          totals.madame += 1;
        }
      });
      await use(calls);
    },
    { auto: true },
  ],
});

test.afterAll(() => {
  expect(totals, "POSTs across flow-upload.test.ts").toEqual({ analyze: 1, madame: 0 });
});

// ── Helpers ────────────────────────────────────────────────────────────────

/** Opens the Landing and waits until React has hydrated (comfort controls become enabled). */
async function openLanding(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Reduced scares" })).toBeEnabled();
}

/** The visible Glowing_Document <article>. */
function glowingDocument(page: Page) {
  return page.getByTestId("glowing-document").filter({ visible: true });
}

/** The Clause_Cards in the Curse_List. */
function clauseCards(page: Page) {
  return page.getByRole("region", { name: "The curse list" }).getByRole("article");
}

// ── Test ───────────────────────────────────────────────────────────────────

test("a pasted contract is analysed once and its validated Zombie finding reaches The Reckoning", async ({
  page,
  apiCalls,
}) => {
  // The fixture is what this test relies on: one valid Zombie, one invalid Banshee.
  expect(ZOMBIE?.quote).toBe(VALID_CLAUSE);
  expect(ZOMBIE?.severity).toBe("Curse");
  expect(BANSHEE).toBeDefined();
  expect(CONTRACT_TEXT).not.toContain(BANSHEE!.quote);

  await openLanding(page);

  // Paste the contract and summon (Requirement 6.8).
  await page.getByRole("textbox", { name: "Contract text" }).fill(CONTRACT_TEXT);
  const toSummoning = page.waitForURL("/summoning", { waitUntil: "commit" });
  const analyzed = page.waitForResponse(
    (res) => new URL(res.url()).pathname === "/api/analyze" && res.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Summon the spirits" }).click();
  await toSummoning;

  // The Summoning page sends the one request and moves on to Choice (8.4, 8.5).
  expect((await analyzed).status()).toBe(200);
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  expect(apiCalls).toEqual({ analyze: 1, madame: 0 });

  // Choice shows the uploaded document and its single Zombie room.
  await expect(page.getByRole("heading", { level: 2, name: MOCK.documentTitle })).toBeVisible();
  await expect(page.getByText(`with ${MOCK.otherPartyName}`).filter({ visible: true })).toBeVisible();
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();

  // The house has one hallway door, for the Zombie room. Leave through the HUD.
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  const doors = page
    .getByRole("region", { name: "Game controls" })
    .getByRole("button", { name: /^Enter the .+ room$/ });
  await expect(doors).toHaveCount(1);
  await expect(doors.first()).toHaveAccessibleName("Enter the Zombie room");
  await page.getByRole("button", { name: "Leave house early" }).click();
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click();

  // The Reckoning: the Zombie quote glows in the document and has one card (26.4).
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Verdict", exact: true })).toBeVisible({
    timeout: 15_000,
  });

  const marks = glowingDocument(page).getByRole("button");
  await expect(marks).toHaveCount(1);
  await expect(marks.first()).toHaveAccessibleName(/^Zombie Curse, ghost still perched: /);
  // toContainText: the mark also holds the 👻 Perched_Ghost.
  await expect(marks.first()).toContainText(VALID_CLAUSE);

  const cards = clauseCards(page);
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute("data-monster", "Zombie");
  await expect(cards.first().locator("blockquote")).toHaveText(`“${VALID_CLAUSE}”`);

  // The invalid Banshee finding never reaches the page.
  await expect(page.locator('article[data-monster="Banshee"]')).toHaveCount(0);
  expect(await page.content()).not.toContain(BANSHEE!.quote);

  // Still exactly one analysis request: no repeat on Choice, Game or Reckoning (8.4).
  expect(apiCalls).toEqual({ analyze: 1, madame: 0 });

  await page.screenshot({ path: "screenshots/reckoning-upload.png", fullPage: true });
});
