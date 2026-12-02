// E2E tests for the Madame_Clause_Panel on The Reckoning, using the mock LLM
// (LLM_MOCK_CHAT_FIXTURE → tests/e2e/fixtures/madame-mock.json).
// Requirements 18.12, 21.6, 24.4, 24.7, 32.7, 32.10, 32.11, 32.12.
//
// Request budget (10 per minute per endpoint, one shared server for all files;
// the whole e2e suite stays at 10 or fewer POSTs per endpoint):
// this file sends 0 requests to /api/analyze and EXACTLY 1 to /api/madame-clause.
// The tests run serially in one worker, so the module-level `totals` below
// count every request across the whole file, and afterAll asserts the totals.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so every locator is getByRole/getByTestId scoped to visible elements or uses
// .filter({ visible: true }). The Madame_Clause_Panel is a floating popup that
// starts closed: the first test opens it with the Angel launcher, the second
// checks that "Ask Madame Clause" on a card opens it by itself.
// Several role="status" regions exist at once, so
// they are matched by their text. The "Ask" button is matched with exact: true
// because starter buttons and "Ask Madame Clause" also contain the word "Ask".
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

type SampleLevel = {
  otherPartyName: string;
  allFindings: {
    monsterType: string;
    severity: "Haunting" | "Curse" | "Killer";
    startIndex: number;
    quote: string;
  }[];
};

type MadameFixture = {
  answer: string;
  quotes: string[];
  questionsForOtherParty: string[];
};

function readJson<T>(...parts: string[]): T {
  return JSON.parse(readFileSync(path.join(process.cwd(), ...parts), "utf8")) as T;
}

const HOLLOW_PINES = readJson<SampleLevel>("src", "samples", "hollow-pines", "level.json");
const MOCK = readJson<MadameFixture>("tests", "e2e", "fixtures", "madame-mock.json");

/** The real late-fee Vampire clause (quotes[0]) and the invented one (quotes[1]). */
const REAL_QUOTE = MOCK.quotes[0];
const INVENTED_QUOTE = MOCK.quotes[1];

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
  expect(totals, "POSTs across madame.test.ts").toEqual({ analyze: 0, madame: 1 });
});

// ── Helpers (copied from flow-sample.test.ts) ──────────────────────────────

/**
 * Opens the Landing, picks Hollow Pines, enters the house and leaves through
 * the HUD ("Skip intro" → "Leave house early" → "Skip to The Reckoning").
 */
async function openHollowPinesReckoning(page: Page): Promise<void> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: "Reduced scares" })).toBeEnabled();
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Leave house early" }).click();
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Verdict", exact: true })).toBeVisible({
    timeout: 15_000,
  });
}

function madamePanel(page: Page) {
  return page.getByTestId("madame-clause").filter({ visible: true });
}

/** The floating Angel launcher in the bottom-right corner (exact: cards also say "Ask Madame Clause"). */
function madameLauncher(page: Page) {
  return page.getByRole("button", { name: "Madame Clause", exact: true }).filter({ visible: true });
}

function questionBox(page: Page) {
  return page.getByRole("textbox", { name: "Your question for Madame Clause" });
}

/**
 * Expected Clause_Card question, written out here (not imported from
 * src/reckoning/madameText) so the page is checked against an independent copy.
 */
function expectedCardQuestion(monsterName: string, quote: string): string {
  const cut = quote.length <= 300 ? quote : `${quote.slice(0, 299)}…`;
  return `Tell me about this ${monsterName} clause: "${cut}". What should I do about it?`;
}

// ── Tests ──────────────────────────────────────────────────────────────────

test("a starter question gets the mocked reply with the disclaimer, the real quote and no invented quote", async ({
  page,
  apiCalls,
}) => {
  // The fixture's first quote is the real Hollow Pines late-fee Vampire clause.
  const lateFee = HOLLOW_PINES.allFindings.find((f) => f.startIndex === 1734);
  expect(lateFee?.monsterType).toBe("Vampire");
  expect(lateFee?.quote).toBe(REAL_QUOTE);

  await openHollowPinesReckoning(page);
  expect(apiCalls).toEqual({ analyze: 0, madame: 0 });

  // The popup starts closed; the Angel launcher opens it.
  const panel = madamePanel(page);
  await expect(panel).toHaveCount(0);
  const launcher = madameLauncher(page);
  await expect(launcher).toHaveAttribute("aria-expanded", "false");
  await launcher.click();
  await expect(launcher).toHaveAttribute("aria-expanded", "true");
  await expect(panel).toBeVisible();

  // A starter only fills and focuses the box; nothing is sent yet.
  const starter = "Rank the Killer clauses for me, worst first.";
  await panel.getByRole("button", { name: starter, exact: true }).click();
  await expect(questionBox(page)).toHaveValue(starter);
  await expect(questionBox(page)).toBeFocused();
  expect(apiCalls.madame).toBe(0);

  // Press "Ask" (exact: the starter buttons also contain "ask").
  const response = page.waitForResponse(
    (res) => new URL(res.url()).pathname === "/api/madame-clause" && res.request().method() === "POST",
  );
  await panel.getByRole("button", { name: "Ask", exact: true }).click();
  expect((await response).status()).toBe(200);

  // The reply: mocked answer text plus the disclaimer (24.4, 21.6).
  const answer = panel.getByTestId("madame-answer");
  await expect(answer).toContainText(MOCK.answer);
  await expect(answer).toContainText(/not legal advice/i);
  await expect(
    page.getByRole("status").filter({ hasText: "Madame Clause has answered." }).filter({ visible: true }),
  ).toBeVisible();

  // The real quote shows as a blockquote; the invented one is dropped (24.7).
  await expect(
    panel.locator("blockquote").filter({ hasText: REAL_QUOTE }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(panel.locator("blockquote").filter({ hasText: INVENTED_QUOTE })).toHaveCount(0);
  expect(await page.content()).not.toContain(INVENTED_QUOTE);

  // Questions for the other party, addressed by name (21.6).
  expect(HOLLOW_PINES.otherPartyName).toBe("Hollow Pines Property Holdings, LLC");
  const questions = panel.getByRole("heading", {
    level: 3,
    name: "Questions to ask Hollow Pines Property Holdings, LLC",
  });
  await expect(questions).toBeVisible();
  // exact: the whole conversation turn is also a <li> that contains this text.
  await expect(panel.getByText(MOCK.questionsForOtherParty[0], { exact: true })).toBeVisible();

  // The box empties after a successful reply.
  await expect(questionBox(page)).toHaveValue("");
  expect(apiCalls).toEqual({ analyze: 0, madame: 1 });

  await panel.screenshot({ path: "screenshots/reckoning-madame-reply.png" });
});

test('"Ask Madame Clause" on a clause card fills and focuses the box without sending a request', async ({
  page,
  apiCalls,
}) => {
  await openHollowPinesReckoning(page);

  const finding = HOLLOW_PINES.allFindings[0];
  const card = page
    .getByRole("region", { name: "The curse list" })
    .getByRole("article")
    .nth(0);
  await card.getByRole("button", { name: "Read the curse" }).click();
  await card.getByRole("button", { name: "Ask Madame Clause" }).click();

  // The popup opens by itself; the box holds the card question and has focus (18.12).
  await expect(madamePanel(page)).toBeVisible();
  await expect(madameLauncher(page)).toHaveAttribute("aria-expanded", "true");
  await expect(questionBox(page)).toHaveValue(
    expectedCardQuestion(finding.monsterType, finding.quote),
  );
  await expect(questionBox(page)).toBeFocused();
  await expect(
    madamePanel(page).getByText(`${finding.monsterType} ${finding.severity} clause.`),
  ).toBeVisible();

  // Nothing is sent until "Ask" is pressed.
  await page.waitForTimeout(1_000);
  expect(apiCalls).toEqual({ analyze: 0, madame: 0 });
});
