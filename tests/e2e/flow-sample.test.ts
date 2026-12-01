// E2E tests for the sample flow: Landing → Summoning → Choice → Lures, and
// Choice → Game_Placeholder (a later task adds The Reckoning).
// Requirements 8.3, 9.1, 9.2, 9.4, 9.5, 10.1–10.5, 11.2, 11.4, 11.5, 12.1, 12.2,
// 26.5, 32.3, 32.4, 32.10, 32.11, 32.12.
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
import { expect, test as base, type Page } from "@playwright/test";

/** The fields of the Hollow Pines level the Choice and Game_Placeholder pages show. */
type HollowPinesLevel = {
  documentTitle: string;
  rooms: { monsterType: string; bossFinding: { curseLine: string } }[];
  estimatedDurationSec: number;
};

const HOLLOW_PINES = JSON.parse(
  readFileSync(path.join(process.cwd(), "src", "samples", "hollow-pines", "level.json"), "utf8"),
) as HollowPinesLevel;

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

/** Picks Hollow Pines on the Landing and waits for the Choice page. */
async function startHollowPines(page: Page): Promise<void> {
  await openLanding(page);
  await page
    .getByRole("region", { name: "Pick a cursed contract" })
    .getByRole("button", { name: /Hollow Pines Apartments/ })
    .click();
  await expect(page).toHaveURL("/choice", { timeout: 15_000 });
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

test("the results path shows Lure_One, Lure_Two, the leaving line, then /reckoning with no further click", async ({
  page,
}) => {
  // Warm up the routes so the 2,500 ms redirect check measures our timer, not
  // the dev compiler. /reckoning is a 404 until its page exists; only the URL
  // is checked.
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
});

test('"Fine, I\'ll play" on Lure_One goes to /game', async ({ page }) => {
  await startHollowPines(page);
  await openLureOne(page);
  await page.getByRole("link", { name: "Fine, I'll play" }).filter({ visible: true }).click();
  await expect(page).toHaveURL("/game", { timeout: 15_000 });
});

test("the game path lists the rooms in Level order, records playedGame and proceeds to /reckoning", async ({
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

  // /reckoning is a 404 until its page exists; only the URL is checked.
  await page.getByRole("button", { name: "Proceed to The Reckoning" }).click();
  await expect(page).toHaveURL("/reckoning", { timeout: 15_000 });

  const playedGame = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem("cursed-contracts:session");
    if (raw === null) return null;
    return (JSON.parse(raw) as { state: { playedGame: boolean } }).state.playedGame;
  });
  expect(playedGame).toBe(true);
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
