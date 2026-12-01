// E2E tests for the sample flow: Landing → Summoning → Choice → Lures → The
// Reckoning, and Choice → Game_Placeholder → The Reckoning.
// Requirements 8.3, 9.1, 9.2, 9.4, 9.5, 10.1–10.5, 11.2, 11.4, 11.5, 12.1, 12.2,
// 13.4, 14.1–14.5, 26.5, 32.3, 32.4, 32.5, 32.8, 32.10, 32.11, 32.12; and for
// the Glowing_Document, Curse_List and Exorcism_Kit: 7.4, 15.4, 15.6, 15.7,
// 17.1, 17.5, 18.1, 18.9, 18.10, 20.1, 20.2, 20.8, 32.9.
//
// The Reckoning grows in later tasks (Madame Clause). Reckoning checks here
// are scoped to one section or to single controls, so new sections do not
// break them.
//
// Request budget (10 per minute per endpoint, one shared server for all files):
// this file sends 0 requests to /api/analyze and 0 to /api/madame-clause.
// Samples are pre-computed, so they never call the AI. The `apiCalls` fixture
// below records both paths and asserts zero after every test.
//
// Cache Components keep hidden pages in the document (<Activity mode="hidden">),
// so every locator is getByRole or uses .filter({ visible: true }). Several
// role="alert" elements can exist at once (the hidden Landing form, the Next.js
// route announcer), so alerts and headings are matched by their text.
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** The fields of a sample level that the Choice, Game_Placeholder and Reckoning pages show. */
type SampleLevel = {
  documentTitle: string;
  path: "haunted-house" | "sunrise";
  curseScore: number;
  verdict: string;
  rooms: { monsterType: string; bossFinding: { curseLine: string } }[];
  estimatedDurationSec: number;
  allFindings: {
    monsterType: string;
    severity: "Haunting" | "Curse" | "Killer";
    startIndex: number;
    endIndex: number;
    quote: string;
    rewrites: string[];
  }[];
};

function readLevel(slug: string): SampleLevel {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), "src", "samples", slug, "level.json"), "utf8"),
  ) as SampleLevel;
}

const HOLLOW_PINES = readLevel("hollow-pines");
const SUNNY_SIDE = readLevel("sunny-side");

/**
 * Expected play-time text, written out here (not imported from src/lib/format)
 * so the test checks the page against an independent calculation.
 * 135 → "about 2 min 15 sec".
 */
function expectedPlayTime(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `about ${s} sec`;
  if (s === 0) return `about ${m} min`;
  return `about ${m} min ${s} sec`;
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

const RECOVERY_LINE = "This house is empty. The ghosts have wandered off.";

const LURE_ONE_LINE = "You came all the way to a haunted house… to read a table?";
const LURE_TWO_LINE = "It's two minutes. The ghosts are mostly friendly. Mostly.";
const LEAVING_LINE = "Fine. Go. We'll be here.";

// Written out here (not imported from src/lib/constants) so the test checks the
// page against an independent copy of the wording.
const RECKONING_DISCLAIMER = "Not legal advice. For serious contracts, ask a qualified professional.";
const SUMMARY_PATTERN = /You banished \d+ ghosts?\. \d+ still follows? you\./;

/** Picks a sample card on the Landing and waits for the Choice page. */
async function startSample(page: Page, cardName: RegExp): Promise<void> {
  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: cardName })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
}

/** Picks Hollow Pines on the Landing and waits for the Choice page. */
async function startHollowPines(page: Page): Promise<void> {
  await startSample(page, /Hollow Pines Apartments/);
}

/** From the Choice page, enters the house and proceeds from the Game_Placeholder to /reckoning. */
async function playToReckoning(page: Page): Promise<void> {
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
  await page.getByRole("button", { name: "Proceed to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
}

/** The visible Verdict_Panel (a <section> labelled by its "Verdict" heading). */
function verdictPanel(page: Page) {
  return page.getByRole("region", { name: "Verdict", exact: true });
}

/** Checks the curse score and verdict text in the Verdict_Panel against the level. */
async function expectScoreAndVerdict(page: Page, level: SampleLevel): Promise<void> {
  const panel = verdictPanel(page);
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByTestId("curse-score")).toHaveText(
    new RegExp(`^Curse score\\s*${level.curseScore}\\s*/\\s*100$`),
  );
  await expect(panel.getByTestId("verdict")).toHaveText(level.verdict);
  await expect(panel.getByText(RECKONING_DISCLAIMER, { exact: true })).toBeVisible();
}

/** From the Choice page, follows "Just show me the results" and waits for Lure_One. */
async function openLureOne(page: Page): Promise<void> {
  await page
    .getByRole("link", { name: "Just show me the results" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/lures", { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 2, name: LURE_ONE_LINE })).toBeVisible();
}

test("a sample card goes to Summoning, then to /choice within 1,500 ms with no AI request", async ({
  page,
  apiCalls,
}) => {
  // The dev server compiles a route on its first visit, which can take seconds.
  // Warm both routes up first so the 1,500 ms check measures our redirect, not
  // the compiler. These are page requests, not /api calls.
  await page.request.get("/summoning");
  await page.request.get("/choice");

  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();

  await expect(page).toHaveURL("/summoning");
  await expect(page).toHaveURL("/choice", { timeout: 1_500 });
  expect(apiCalls).toEqual([]);
});

test("the Hollow Pines Choice page shows the title, rooms, play time, headphones note and both choices", async ({
  page,
}) => {
  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });

  await expect(
    page.getByRole("heading", { level: 2, name: HOLLOW_PINES.documentTitle }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: new RegExp(`^${HOLLOW_PINES.rooms.length} rooms,`) }),
  ).toBeVisible();
  expect(HOLLOW_PINES.rooms.length).toBe(3);
  await expect(
    page
      .getByText(`Play time: ${expectedPlayTime(HOLLOW_PINES.estimatedDurationSec)}`, { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Headphones recommended").filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Enter the house… if you dare" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Just show me the results" }).filter({ visible: true }),
  ).toBeVisible();

  await page.screenshot({ path: "screenshots/choice-hollow-pines.png", fullPage: true });
});

test("opening /choice in a fresh context shows the Recovery_Screen", async ({ page }) => {
  await page.goto("/choice");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the start" }).filter({ visible: true }),
  ).toBeVisible();
});

test("opening /summoning in a fresh context shows the Recovery_Screen", async ({ page }) => {
  // Playwright gives every test a new browser context, so the session is empty.
  await page.goto("/summoning");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the start" }).filter({ visible: true }),
  ).toBeVisible();
});

test("the results path shows Lure_One, Lure_Two, the leaving line, then The Reckoning with the verdict above the fold", async ({
  page,
}) => {
  // Requirement 14.5 is checked on a 1024×768 screen (Desktop Chrome defaults to 1280×720).
  await page.setViewportSize({ width: 1024, height: 768 });

  // Warm up the routes so the 2,500 ms redirect check measures our timer, not
  // the dev compiler.
  await page.request.get("/lures");
  await page.request.get("/reckoning");

  await startHollowPines(page);
  await openLureOne(page);

  // Lure_One: sad ghost, line, two buttons.
  await expect(page.getByRole("img", { name: "A sad little ghost" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Fine, I'll play" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Still no" })).toBeVisible();
  await page.screenshot({ path: "screenshots/lure-one.png", fullPage: true });

  // Lure_Two.
  await page.getByRole("button", { name: "Still no" }).click();
  const lureTwoHeading = page.getByRole("heading", { level: 2, name: LURE_TWO_LINE });
  await expect(lureTwoHeading).toBeVisible();
  await expect(lureTwoHeading).toBeFocused();
  await expect(
    page.getByRole("link", { name: "Okay, okay" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me the results" })).toBeVisible();
  await page.screenshot({ path: "screenshots/lure-two.png", fullPage: true });

  // Leaving line, then The Reckoning on its own.
  await page.getByRole("button", { name: "Show me the results" }).click();
  const leaving = page.getByRole("status").filter({ hasText: LEAVING_LINE }).filter({ visible: true });
  await expect(leaving).toBeVisible();
  await expect(page).toHaveURL("/reckoning", { timeout: 2_500 });

  // The Reckoning: score and verdict from level.json, and the disclaimer.
  await expect(
    page.getByRole("heading", { level: 1, name: "The Reckoning" }),
  ).toBeVisible();
  await expectScoreAndVerdict(page, HOLLOW_PINES);
  expect(HOLLOW_PINES.curseScore).toBe(100);

  // The disclaimer is inside the 1024×768 viewport with the page unscrolled.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const box = await verdictPanel(page)
    .getByText(RECKONING_DISCLAIMER, { exact: true })
    .boundingBox();
  expect(box, "disclaimer bounding box").not.toBeNull();
  if (box !== null) {
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(768);
    expect(box.x + box.width).toBeLessThanOrEqual(1024);
  }

  // Skipped the game, so no playthrough summary (Requirement 14.3).
  await expect(verdictPanel(page).getByText(SUMMARY_PATTERN)).toHaveCount(0);
});

test('"Fine, I\'ll play" on Lure_One goes to /game', async ({ page }) => {
  await startHollowPines(page);
  await openLureOne(page);
  await page.getByRole("link", { name: "Fine, I'll play" }).filter({ visible: true }).click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
});

test("the game path lists the rooms in Level order, records playedGame and shows the playthrough summary on The Reckoning", async ({
  page,
}) => {
  await startHollowPines(page);
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });

  // Rooms in Level order, each with its monster name and boss curse line.
  const rooms = page
    .getByRole("region", { name: "Rooms waiting for you" })
    .filter({ visible: true })
    .getByRole("listitem");
  await expect(rooms).toHaveCount(HOLLOW_PINES.rooms.length);
  expect(HOLLOW_PINES.rooms.length).toBe(3);
  for (const [i, room] of HOLLOW_PINES.rooms.entries()) {
    const item = rooms.nth(i);
    await expect(item).toContainText(`${i + 1}.`);
    await expect(item).toContainText(room.monsterType);
    await expect(item).toContainText(room.bossFinding.curseLine);
  }
  await page.screenshot({ path: "screenshots/game-placeholder-hollow-pines.png", fullPage: true });

  await page.getByRole("button", { name: "Proceed to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });

  const playedGame = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem("cursed-contracts:session");
    if (raw === null) return null;
    return (JSON.parse(raw) as { state: { playedGame: boolean } }).state.playedGame;
  });
  expect(playedGame).toBe(true);

  // The placeholder records no ghost choices, so both counts are 0 (Requirement 14.2).
  await expectScoreAndVerdict(page, HOLLOW_PINES);
  await expect(
    verdictPanel(page).getByText("You banished 0 ghosts. 0 still follow you.", { exact: true }),
  ).toBeVisible();
});

test('the Sunny Side sample reaches a Reckoning that shows "No curses found"', async ({ page }) => {
  await startSample(page, /Sunny Side Studio/);
  await playToReckoning(page);

  expect(SUNNY_SIDE.path).toBe("sunrise");
  await expectScoreAndVerdict(page, SUNNY_SIDE);
  await expect(verdictPanel(page).getByText("No curses found")).toBeVisible();
  // Sunrise path: no playthrough summary even though the game was "played".
  await expect(verdictPanel(page).getByText(SUMMARY_PATTERN)).toHaveCount(0);
});

test("opening /reckoning in a fresh context shows the Recovery_Screen", async ({ page }) => {
  await page.goto("/reckoning");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the start" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(verdictPanel(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try another contract" })).toHaveCount(0);
});

test('"Try another contract" clears the session and returns to the Landing_Page', async ({
  page,
}) => {
  await startHollowPines(page);
  await playToReckoning(page);
  await expect(verdictPanel(page)).toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: "Try another contract" }).click();
  await expect(page).toHaveURL("/", { timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Pick a cursed contract" })).toBeVisible();

  // The contract, Level and choices are gone from the stored session (Requirement 13.4).
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = window.sessionStorage.getItem("cursed-contracts:session");
        if (raw === null) return null;
        const { state } = JSON.parse(raw) as {
          state: {
            contractText: string;
            level: unknown;
            sampleSlug: string | null;
            playedGame: boolean;
            banishedChoices: Record<string, number>;
            ignoredIndices: number[];
          };
        };
        return {
          contractText: state.contractText,
          level: state.level,
          sampleSlug: state.sampleSlug,
          playedGame: state.playedGame,
          banished: Object.keys(state.banishedChoices).length,
          ignored: state.ignoredIndices.length,
        };
      }),
    )
    .toEqual({
      contractText: "",
      level: null,
      sampleSlug: null,
      playedGame: false,
      banished: 0,
      ignored: 0,
    });

  // Reloading The Reckoning in the same tab now finds no Active_Session.
  await page.goto("/reckoning");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
});

test("opening /game in a fresh context shows the Recovery_Screen", async ({ page }) => {
  await page.goto("/game");
  await expect(page.getByRole("heading", { level: 2, name: RECOVERY_LINE })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Back to the start" }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Proceed to The Reckoning" })).toHaveCount(0);
});

test("leaving /lures from Lure_Two and coming back starts at Lure_One and does not redirect", async ({
  page,
}) => {
  await startHollowPines(page);
  await openLureOne(page);
  await page.getByRole("button", { name: "Still no" }).click();
  await expect(page.getByRole("heading", { level: 2, name: LURE_TWO_LINE })).toBeVisible();

  // Browser back: the Lures page is hidden (kept in the document), not unmounted.
  await page.goBack();
  await expect(page).toHaveURL("/choice");
  await expect(
    page.getByRole("link", { name: "Just show me the results" }).filter({ visible: true }),
  ).toBeVisible();

  await openLureOne(page);
  await expect(page.getByRole("heading", { level: 2, name: LURE_TWO_LINE })).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: LEAVING_LINE }).filter({ visible: true }),
  ).toHaveCount(0);

  // Longer than the 2,500 ms redirect limit: the page must stay on Lure_One.
  await page.waitForTimeout(3_000);
  await expect(page).toHaveURL("/lures");
  await expect(page.getByRole("heading", { level: 2, name: LURE_ONE_LINE })).toBeVisible();
});

// ---------------------------------------------------------------------------
// Glowing_Document, Curse_List and Exorcism_Kit (task 17.6).
// ---------------------------------------------------------------------------

/** Same whitespace rule as the kit text: every run of whitespace → one space, trimmed. */
function collapse(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Hollow Pines Finding_Indexes in document order (its spans do not overlap). */
const HOLLOW_PINES_DOC_ORDER = HOLLOW_PINES.allFindings
  .map((f, i) => ({ i, start: f.startIndex }))
  .sort((a, b) => a.start - b.start)
  .map((x) => x.i);

/** Picks Hollow Pines, plays through the Game_Placeholder and waits for The Reckoning. */
async function openHollowPinesReckoning(page: Page): Promise<void> {
  await startHollowPines(page);
  await playToReckoning(page);
  await expect(verdictPanel(page)).toBeVisible({ timeout: 15_000 });
}

/** The visible Glowing_Document <article>. */
function glowingDocument(page: Page) {
  return page.getByTestId("glowing-document").filter({ visible: true });
}

/** Every highlighted Segment in the document (a <mark role="button">). */
function highlights(page: Page) {
  return glowingDocument(page).getByRole("button");
}

/** The Clause_Cards in the Curse_List, in allFindings order (filter "All"). */
function clauseCards(page: Page) {
  return page.getByRole("region", { name: "The curse list" }).getByRole("article");
}

function exorcismKit(page: Page) {
  return page.getByRole("region", { name: "Exorcism Kit" });
}

/** Number of 👻 Perched_Ghosts in the document text. */
async function perchedGhostCount(page: Page): Promise<number> {
  return glowingDocument(page).evaluate(
    (el) => (el.textContent ?? "").split("\u{1F47B}").length - 1,
  );
}

/** Computed animation-name and box-shadow of an element. */
async function glowStyle(
  locator: Locator,
): Promise<{ animationName: string; boxShadow: string }> {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return { animationName: style.animationName, boxShadow: style.boxShadow };
  });
}

test("Hollow Pines shows one Clause_Card per Finding, and Enter on a highlight opens and focuses its card", async ({
  page,
}) => {
  await openHollowPinesReckoning(page);

  const findings = HOLLOW_PINES.allFindings;
  expect(findings.length).toBe(8);
  await expect(clauseCards(page)).toHaveCount(findings.length);
  await expect(highlights(page)).toHaveCount(findings.length);

  // Every Real_Finding starts not banished, so each has a Perched_Ghost (15.6).
  expect(await perchedGhostCount(page)).toBe(findings.length);

  // The last highlight in the document belongs to the last Finding in text order.
  const target = HOLLOW_PINES_DOC_ORDER[HOLLOW_PINES_DOC_ORDER.length - 1];
  const card = clauseCards(page).nth(target);
  await expect(card.getByRole("button", { name: "Read the curse" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );

  const mark = highlights(page).last();
  await expect(mark).toHaveAccessibleName(
    new RegExp(`^${findings[target].monsterType} ${findings[target].severity}, ghost still perched: `),
  );
  await mark.focus();
  await page.keyboard.press("Enter");

  // The card opens and its disclosure button takes focus (15.7).
  const toggle = card.getByRole("button", { name: "Hide" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toBeFocused();
  await expect(card.getByRole("heading", { level: 4, name: "The Curse" })).toBeVisible();
  await expect(card).toBeInViewport();

  await page.screenshot({ path: "screenshots/reckoning-hollow-pines.png", fullPage: true });
});

test("picking a rewrite fills the kit and banishes one ghost; \"Keep it as written\" undoes it", async ({
  page,
}) => {
  await openHollowPinesReckoning(page);

  const kit = exorcismKit(page);
  const hint = kit.getByText("Pick a fairer rewrite in the curse list above to fill your kit.");
  await expect(hint).toBeVisible();
  await expect(kit.getByRole("textbox", { name: "Your rewrites" })).toHaveCount(0);
  await expect(kit.getByRole("textbox", { name: "Negotiation email" })).toHaveCount(0);
  const ghostsBefore = await perchedGhostCount(page);
  expect(ghostsBefore).toBe(HOLLOW_PINES.allFindings.length);

  // Open the first card and pick its first rewrite (18.9).
  const finding = HOLLOW_PINES.allFindings[0];
  const rewrite = collapse(finding.rewrites[0]);
  const card = clauseCards(page).nth(0);
  await card.getByRole("button", { name: "Read the curse" }).click();
  const keep = card.getByRole("radio", { name: "Keep it as written" });
  await expect(keep).toBeChecked();
  await card.getByRole("radio", { name: rewrite, exact: true }).check();

  // The kit updates at once (20.1, 20.2) and one ghost leaves the document (15.6).
  const rewritesBox = kit.getByRole("textbox", { name: "Your rewrites" });
  const emailBox = kit.getByRole("textbox", { name: "Negotiation email" });
  await expect(rewritesBox).toHaveValue(
    new RegExp(`Original: "${escapeRegExp(collapse(finding.quote))}"\\n\\s+Fairer version: "${escapeRegExp(rewrite)}"`),
  );
  await expect(emailBox).toHaveValue(new RegExp(`I propose: "${escapeRegExp(rewrite)}"`));
  await expect(hint).toHaveCount(0);
  await expect.poll(() => perchedGhostCount(page)).toBe(ghostsBefore - 1);

  await kit.screenshot({ path: "screenshots/exorcism-kit-filled.png" });

  // "Keep it as written" clears the choice again (18.10).
  await keep.check();
  await expect(keep).toBeChecked();
  await expect.poll(() => perchedGhostCount(page)).toBe(ghostsBefore);
  await expect(hint).toBeVisible();
  await expect(rewritesBox).toHaveCount(0);
  await expect(emailBox).toHaveCount(0);
});

test('"Copy" in the Exorcism_Kit puts the text on the clipboard and says "Copied"', async ({
  page,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openHollowPinesReckoning(page);

  // "Before you sign" always shows, even with no rewrites picked.
  const checklist = exorcismKit(page).getByRole("region", { name: "Before you sign" });
  const text = await checklist.getByRole("textbox", { name: "Before you sign" }).inputValue();
  expect(text).toMatch(/^\[ \] /);

  await checklist.getByRole("button", { name: "Copy" }).click();
  // Several role="status" regions exist (route announcer, hidden pages), so match by text (20.8).
  await expect(
    page.getByRole("status").filter({ hasText: "Copied" }).filter({ visible: true }),
  ).toBeVisible();
  // The Windows clipboard stores line breaks as \r\n, so compare with \n.
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replace(/\r\n/g, "\n")).toBe(text);
});

test('"Reduced scares" stops the Killer pulse but keeps a steady glow', async ({ page }) => {
  await openHollowPinesReckoning(page);

  const killer = glowingDocument(page).locator("mark.cc-hl--Killer").first();
  await expect(killer).toBeVisible();
  expect((await glowStyle(killer)).animationName).toBe("cc-pulse");

  const reduced = page.getByRole("button", { name: "Reduced scares" });
  await expect(reduced).toHaveAttribute("aria-pressed", "false");
  await reduced.click();
  await expect(reduced).toHaveAttribute("aria-pressed", "true");

  // Calm_Mode: no animation, glow still there (7.4, 15.4).
  await expect.poll(async () => (await glowStyle(killer)).animationName).toBe("none");
  expect((await glowStyle(killer)).boxShadow).not.toBe("none");
  const ghost = glowingDocument(page).locator(".cc-ghost").first();
  expect((await glowStyle(ghost)).animationName).toBe("none");
});

test('"Reading mode" toggles aria-pressed and removes every glow from the document', async ({
  page,
}) => {
  await openHollowPinesReckoning(page);

  const killer = glowingDocument(page).locator("mark.cc-hl--Killer").first();
  await expect(killer).toBeVisible();
  const before = await glowStyle(killer);
  expect(before.animationName).toBe("cc-pulse");
  expect(before.boxShadow).not.toBe("none");

  const reading = page.getByRole("button", { name: "Reading mode" });
  await expect(reading).toHaveAttribute("aria-pressed", "false");
  await reading.click();
  await expect(reading).toHaveAttribute("aria-pressed", "true");

  // Reading_Mode: no glow and no animation on any highlight (17.1, 17.5).
  const allStyles = () =>
    highlights(page).evaluateAll((els) =>
      els.map((el) => {
        const style = getComputedStyle(el);
        return { animationName: style.animationName, boxShadow: style.boxShadow };
      }),
    );
  await expect
    .poll(async () =>
      (await allStyles()).every((s) => s.animationName === "none" && s.boxShadow === "none"),
    )
    .toBe(true);
  expect((await allStyles()).length).toBe(HOLLOW_PINES.allFindings.length);

  await page.screenshot({ path: "screenshots/reckoning-reading-mode.png", fullPage: true });

  // Pressing it again brings the glow back.
  await reading.click();
  await expect(reading).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await glowStyle(killer)).animationName).toBe("cc-pulse");
});

test("The Reckoning has no horizontal scroll at 1024×768 and 1920×1080", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openHollowPinesReckoning(page);

  // Worst case: every card open and the kit filled with a long rewrite.
  const cards = clauseCards(page);
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    await cards.nth(i).getByRole("button", { name: "Read the curse" }).click();
  }
  await cards
    .nth(0)
    .getByRole("radio", { name: collapse(HOLLOW_PINES.allFindings[0].rewrites[0]), exact: true })
    .check();
  await expect(exorcismKit(page).getByRole("textbox", { name: "Negotiation email" })).toBeVisible();

  const overflow = () =>
    page.evaluate(() => {
      const el = document.documentElement;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });

  for (const size of [
    { width: 1024, height: 768 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(size);
    const { scrollWidth, clientWidth } = await overflow();
    expect(scrollWidth, `scrollWidth at ${size.width}×${size.height}`).toBeLessThanOrEqual(
      clientWidth,
    );
  }
});
