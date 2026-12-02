// E2E tests for the sample flow: Landing → Summoning → Choice → Lures → The
// Reckoning, and Choice → Fine Print Manor (driven through its HUD buttons)
// → The Reckoning.
// Requirements 8.3, 9.1, 9.2, 9.4, 9.5, 10.1–10.5, 11.2, 11.4, 11.5, 12.1, 12.2,
// 13.4, 14.1–14.5, 26.5, 32.3, 32.4, 32.5, 32.8, 32.10, 32.11, 32.12; and for
// the Glowing_Document, Curse_List and Exorcism_Kit: 7.4, 15.4, 15.6, 15.7,
// 17.1, 17.5, 18.1, 18.9, 18.10, 20.1, 20.2, 20.8, 32.9; and for keyboard
// use, comfort controls, viewport widths and the e2e request budget: 7.3,
// 27.1, 27.2, 27.3, 33.4, 32.11, 32.13.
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
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Locator, type Page } from "@playwright/test";

/** The fields of a sample level that the Choice, Game and Reckoning pages show. */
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

/** From the Choice page, follows "Enter the house… if you dare" to /game. */
async function enterHouse(page: Page): Promise<void> {
  await page
    .getByRole("link", { name: "Enter the house… if you dare" })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
}

/**
 * On /game, leaves through the HUD buttons and waits for /reckoning.
 * Haunted house: "Skip intro" → "Leave house early" → "Skip to The Reckoning".
 * Sunrise: the run starts in the bedroom; "Skip to The Reckoning" is there in every sunrise beat.
 * getByRole skips hidden elements, so pages kept by <Activity> never match.
 */
async function leaveHouseThroughHud(
  page: Page,
  levelPath: SampleLevel["path"] = "haunted-house",
): Promise<void> {
  if (levelPath === "haunted-house") {
    await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
    await page.getByRole("button", { name: "Leave house early" }).click();
  }
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click({ timeout: 15_000 });
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
}

/** From the Choice page, enters the house and leaves through the HUD to /reckoning. */
async function playToReckoning(
  page: Page,
  levelPath: SampleLevel["path"] = "haunted-house",
): Promise<void> {
  await enterHouse(page);
  await leaveHouseThroughHud(page, levelPath);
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
  // The dev server compiles a route on its first visit, which can take seconds:
  // the server render on the first request, and the route's browser chunks on
  // the first visit in a browser. Warm both routes up first, in the browser,
  // so the 1,500 ms check measures our redirect, not the compiler (without a
  // session both pages show their Recovery_Screen). These are page loads, not
  // /api calls.
  for (const route of ["/summoning", "/choice"]) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
  }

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

test("the game path shows one hallway door per room in Level order, records playedGame and shows the playthrough summary on The Reckoning", async ({
  page,
}) => {
  await startHollowPines(page);
  await enterHouse(page);

  // Hallway: one "Enter the {monster} room" HUD button per room, in Level order.
  await page.getByRole("button", { name: "Skip intro" }).click({ timeout: 15_000 });
  const doors = page
    .getByRole("region", { name: "Game controls" })
    .getByRole("button", { name: /^Enter the .+ room$/ });
  expect(HOLLOW_PINES.rooms.length).toBe(3);
  await expect(doors).toHaveCount(HOLLOW_PINES.rooms.length);
  for (const [i, room] of HOLLOW_PINES.rooms.entries()) {
    await expect(doors.nth(i)).toHaveAccessibleName(`Enter the ${room.monsterType} room`);
  }

  await page.getByRole("button", { name: "Leave house early" }).click();
  await page.getByRole("button", { name: "Skip to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });

  const playedGame = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem("cursed-contracts:session");
    if (raw === null) return null;
    return (JSON.parse(raw) as { state: { playedGame: boolean } }).state.playedGame;
  });
  expect(playedGame).toBe(true);

  // Leaving early records no ghost choices, so both counts are 0 (Requirement 14.2).
  await expectScoreAndVerdict(page, HOLLOW_PINES);
  await expect(
    verdictPanel(page).getByText("You banished 0 ghosts. 0 still follow you.", { exact: true }),
  ).toBeVisible();
});

test('the Sunny Side sample reaches a Reckoning that shows "No curses found"', async ({ page }) => {
  await startSample(page, /Sunny Side Studio/);
  await playToReckoning(page, "sunrise");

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
  await expect(page.getByTestId("game-root")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Skip intro" })).toHaveCount(0);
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

/** Picks Hollow Pines, leaves the house through the HUD and waits for The Reckoning. */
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

// ---------------------------------------------------------------------------
// Viewport widths, comfort controls, keyboard-only run and request budget
// (task 21.2).
// ---------------------------------------------------------------------------

/** The two desktop sizes at the ends of the supported range (Requirement 33.4). */
const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 1920, height: 1080 },
] as const;

/**
 * Checks there is no horizontal scroll at 1024 and at 1920 pixels wide, then
 * goes back to 1024×768 so the next step starts from the same size.
 */
async function expectNoHorizontalScroll(page: Page, label: string): Promise<void> {
  for (const size of VIEWPORTS) {
    await page.setViewportSize(size);
    const { scrollWidth, clientWidth } = await page.evaluate(() => {
      const el = document.documentElement;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(scrollWidth, `${label}: scrollWidth at ${size.width}×${size.height}`).toBeLessThanOrEqual(
      clientWidth,
    );
  }
  await page.setViewportSize(VIEWPORTS[0]);
}

test("Landing, Choice, Lures and The Reckoning have no horizontal scroll at 1024 and 1920 wide", async ({
  page,
}) => {
  await page.setViewportSize(VIEWPORTS[0]);

  await openLanding(page);
  await expectNoHorizontalScroll(page, "Landing");

  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await expect(
    page.getByRole("link", { name: "Just show me the results" }).filter({ visible: true }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page, "Choice");

  await openLureOne(page);
  await expectNoHorizontalScroll(page, "Lure_One");
  await page.getByRole("button", { name: "Still no" }).click();
  await expect(page.getByRole("heading", { level: 2, name: LURE_TWO_LINE })).toBeVisible();
  await expectNoHorizontalScroll(page, "Lure_Two");

  await page.getByRole("button", { name: "Show me the results" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expect(verdictPanel(page)).toBeVisible({ timeout: 15_000 });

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
  await expectNoHorizontalScroll(page, "The Reckoning");
});

/** Checks the three Comfort_Controls in the site header are visible and enabled. */
async function expectComfortControls(page: Page, label: string): Promise<void> {
  const group = page.getByRole("group", { name: "Comfort controls" });
  for (const control of [
    group.getByRole("button", { name: "Reduced scares" }),
    group.getByRole("button", { name: "Mute" }),
    group.getByRole("slider", { name: "Volume" }),
  ]) {
    await expect(control, `${label}: comfort control`).toBeVisible();
    await expect(control, `${label}: comfort control`).toBeEnabled();
  }
}

test("the Comfort_Controls are present and enabled on every Later_Page", async ({ page }) => {
  // Warm up the routes so the Summoning check runs before its 900 ms redirect,
  // not after a slow first compile.
  for (const route of ["/summoning", "/choice", "/lures", "/game", "/reckoning"]) {
    await page.request.get(route);
  }

  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/summoning");
  await expectComfortControls(page, "Summoning");

  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await expectComfortControls(page, "Choice");

  await openLureOne(page);
  await expectComfortControls(page, "Lures");

  await page.getByRole("link", { name: "Fine, I'll play" }).filter({ visible: true }).click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
  await expectComfortControls(page, "Game");

  await leaveHouseThroughHud(page);
  await expect(verdictPanel(page)).toBeVisible({ timeout: 15_000 });
  await expectComfortControls(page, "The Reckoning");
});

/** Upper bound for one tabTo() call, so a missing target fails fast instead of looping. */
const MAX_TAB_PRESSES = 40;

/**
 * Presses `key` (Tab or Shift+Tab) until `target` is document.activeElement,
 * at most MAX_TAB_PRESSES times. Then checks the focus outline is visible
 * (Requirement 27.2). The target must resolve to one visible element.
 */
async function tabTo(page: Page, target: Locator, key: "Tab" | "Shift+Tab" = "Tab"): Promise<void> {
  await expect(target).toBeVisible();
  const isFocused = () => target.evaluate((el) => el === document.activeElement);
  let presses = 0;
  while (!(await isFocused())) {
    if (presses >= MAX_TAB_PRESSES) {
      const active = await page.evaluate(
        () => document.activeElement?.outerHTML.slice(0, 120) ?? "(none)",
      );
      throw new Error(`target not focused after ${MAX_TAB_PRESSES} × ${key}; focus is on ${active}`);
    }
    await page.keyboard.press(key);
    presses += 1;
  }
  const outline = await target.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline, "focus outline style").not.toBe("none");
}

/** The page's main heading (<h1 id="page-heading">) must hold keyboard focus (Requirement 27.3). */
async function expectHeadingFocused(page: Page, name: string): Promise<void> {
  const heading = page.getByRole("heading", { level: 1, name, exact: true });
  await expect(heading).toBeVisible({ timeout: 15_000 });
  await expect(heading).toHaveAttribute("id", "page-heading");
  await expect(heading).toBeFocused();
}

test("a keyboard-only run goes from the Landing_Page to The Reckoning with focus on each main heading", async ({
  page,
}) => {
  // Warm up the routes so the Summoning focus check runs before its 900 ms
  // redirect, not after a slow first compile.
  for (const route of ["/summoning", "/choice", "/lures", "/reckoning"]) {
    await page.request.get(route);
  }

  // Landing: focus starts on the heading. Tab past Hollow Pines to the next
  // card, then Shift+Tab back, and press Enter.
  await openLanding(page);
  await expectHeadingFocused(page, "Cursed Contracts");
  const cards = page.getByRole("region", { name: "Pick a cursed contract" });
  const hollowPines = cards.getByRole("button", { name: /Hollow Pines Apartments/ });
  await tabTo(page, cards.getByRole("button", { name: /Bloodbank Fitness/ }));
  await tabTo(page, hollowPines, "Shift+Tab");
  await page.keyboard.press("Enter");

  // Summoning, then the automatic move to Choice.
  await expect(page).toHaveURL("/summoning");
  await expectHeadingFocused(page, "The Summoning");
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
  await expectHeadingFocused(page, "The house awaits");

  // Choice: Tab to "Just show me the results" and press Enter.
  await tabTo(
    page,
    page.getByRole("link", { name: "Just show me the results" }).filter({ visible: true }),
  );
  await page.keyboard.press("Enter");

  // Lure_One: Tab to "Still no" and press Space.
  await expect(page).toHaveURL("/lures", { timeout: 15_000 });
  await expectHeadingFocused(page, "Wait! Don't go yet");
  await expect(page.getByRole("heading", { level: 2, name: LURE_ONE_LINE })).toBeVisible();
  await tabTo(page, page.getByRole("button", { name: "Still no" }));
  await page.keyboard.press("Space");

  // Lure_Two: focus moves to the new line; Tab to "Show me the results", Enter.
  await expect(page.getByRole("heading", { level: 2, name: LURE_TWO_LINE })).toBeFocused();
  await tabTo(page, page.getByRole("button", { name: "Show me the results" }));
  await page.keyboard.press("Enter");

  // The Reckoning: focus on its heading, and a toggle works with Space.
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });
  await expectHeadingFocused(page, "The Reckoning");
  await expect(verdictPanel(page)).toBeVisible({ timeout: 15_000 });
  const reading = page.getByRole("button", { name: "Reading mode" });
  await tabTo(page, reading);
  await expect(reading).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Space");
  await expect(reading).toHaveAttribute("aria-pressed", "true");
});

// The request-budget check reads files only, so it uses the base test (no
// `apiCalls` fixture, which would open a browser page).
base("the request-budget comments of all e2e files add up to at most 10 per endpoint", () => {
  const dir = path.join(process.cwd(), "tests", "e2e");
  const files = readdirSync(dir)
    .filter((name) => name.endsWith(".test.ts"))
    .sort();
  expect(files.length).toBeGreaterThan(0);

  // Agreed phrasing, one per file header (case-insensitive, "exactly" optional):
  // "this file sends N request(s) to /api/analyze and M to /api/madame-clause"
  const BUDGET =
    /this file sends (?:exactly )?(\d+) requests? to \/api\/analyze and (?:exactly )?(\d+) to \/api\/madame-clause/gi;

  const totals = { analyze: 0, madame: 0 };
  const perFile: string[] = [];
  for (const name of files) {
    const lines = readFileSync(path.join(dir, name), "utf8").split(/\r?\n/);
    const header: string[] = [];
    for (const line of lines) {
      if (!line.trimStart().startsWith("//")) break;
      header.push(line.replace(/^\s*\/\/\s?/, ""));
    }
    const text = header.join(" ").replace(/\s+/g, " ");
    const matches = [...text.matchAll(BUDGET)];
    expect(matches, `${name}: one request-budget line in the header comment`).toHaveLength(1);
    const analyze = Number(matches[0][1]);
    const madame = Number(matches[0][2]);
    totals.analyze += analyze;
    totals.madame += madame;
    perFile.push(`${name}: analyze ${analyze}, madame-clause ${madame}`);
  }

  console.log(
    `e2e request budget: /api/analyze ${totals.analyze} of 10, /api/madame-clause ${totals.madame} of 10\n  ` +
      perFile.join("\n  "),
  );
  expect(totals.analyze, "total requests to /api/analyze").toBeLessThanOrEqual(10);
  expect(totals.madame, "total requests to /api/madame-clause").toBeLessThanOrEqual(10);
});
