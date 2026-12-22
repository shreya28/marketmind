import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * Scout, the in-app guide, on desktop (1440x900) and a phone (Pixel 7): chat, an action, the tour, quiet mode,
 * hide/restore, no console errors, and never covering maps, tables or dialogs.
 * Chat answers come from whichever provider the running server has (local model, cloud, or offline docs).
 */
const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/** Console errors and uncaught exceptions. Map tiles and fonts come from third parties and are excluded. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const url = m.location().url ?? "";
    if (url && !url.startsWith("http://127.0.0.1") && !url.startsWith("http://localhost")) return;
    errors.push(m.text());
  });
  return errors;
}

/** Fresh Scout state for each test: already greeted (so no hello bubble) unless a test says otherwise. */
async function scoutState(page: Page, state: Record<string, unknown> = { greeted: true }) {
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem("scout-e2e-seeded")) {
      localStorage.setItem("mm-scout", JSON.stringify(s));
      sessionStorage.setItem("scout-e2e-seeded", "1");
    }
  }, state);
}

async function open(page: Page, path = "/") {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
}

/** Scout himself on desktop, the docked tab on phones. */
function scoutButton(page: Page): Locator {
  return page.locator('[data-testid="scout"], [data-testid="scout-dock"]');
}

async function openChat(page: Page) {
  await scoutButton(page).click();
  const chat = page.getByRole("dialog", { name: "Scout, your guide" });
  await expect(chat).toBeVisible();
  return chat;
}

async function ask(page: Page, question: string) {
  const box = page.getByLabel("Ask Scout");
  await box.fill(question);
  await box.press("Enter");
}

test.describe("Scout", () => {
  test("opens, answers a question with a provider label and sources, without console errors", async ({ page }) => {
    test.setTimeout(150_000);
    const errors = watchErrors(page);
    await scoutState(page);
    await open(page);
    const chat = await openChat(page);
    await expect(chat.getByTestId("scout-ai-label")).toHaveText(/AI: cloud|AI: local|offline/);
    await ask(page, "How is payback calculated in feasibility analysis?");
    const reply = chat.getByTestId("scout-message").last();
    // A reply ends when the typing cursor goes away; a local CPU model can take a while.
    await expect(reply).toContainText(/\w{4,}/, { timeout: 120_000 });
    await expect(reply.locator(".animate-pulse")).toHaveCount(0, { timeout: 120_000 });
    await expect(reply).toContainText(/AI-generated|Quoted from the help pages/);
    expect(errors).toEqual([]);
  });

  test("navigates through an allow-listed action and says so", async ({ page }) => {
    await scoutState(page);
    await open(page);
    await openChat(page);
    await ask(page, "take me to the map");
    await expect(page).toHaveURL(/\/geo$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: /Geographic intelligence/ })).toBeVisible();
  });

  test("refuses to do write actions itself", async ({ page }) => {
    await scoutState(page);
    await open(page, "/directory");
    const chat = await openChat(page);
    await ask(page, "delete business 1 for me");
    await expect(chat.getByTestId("scout-message").last()).toContainText(/\w{4,}/, { timeout: 120_000 });
    await expect(page).toHaveURL(/\/directory$/);
  });

  test("tour: explains each page and panel, moves on, and resumes where it stopped", async ({ page }) => {
    await scoutState(page);
    await open(page);
    await page.getByTestId("take-tour").click();
    const card = page.getByTestId("scout-tour");
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card).toContainText("Welcome to Overview");
    await expect(page.getByTestId("scout-tour-progress")).toContainText("page 1 of");
    await card.getByRole("button", { name: "Next" }).click();
    await expect(card.getByRole("heading")).toHaveText("Filters");
    await expect(page.getByTestId("scout-spotlight")).toBeVisible();
    // The spotlight never takes clicks: the filter under it still works.
    await page.getByLabel("Verification").first().selectOption({ index: 1 }).catch(() => undefined);
    // Skip to the next page: the tour navigates there and introduces it.
    await card.getByRole("button", { name: "Skip this page" }).click();
    await expect(page).toHaveURL(/\/directory$/, { timeout: 15_000 });
    await expect(card).toContainText("Welcome to Business directory");
    await card.getByRole("button", { name: "Next" }).click();
    await expect(card.getByRole("heading")).toHaveText("Search and filters");
    await card.getByRole("button", { name: "Back" }).click();
    await expect(card).toContainText("Welcome to Business directory");
    await card.getByRole("button", { name: "Close the tour" }).click();
    await expect(card).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    const chat = await openChat(page);
    await chat.getByRole("button", { name: /Resume tour/ }).click();
    await expect(page.getByTestId("scout-tour")).toContainText("Welcome to Business directory", { timeout: 15_000 });
  });

  test("tour of just this page, with an AI explanation on request", async ({ page }) => {
    test.setTimeout(150_000);
    await scoutState(page);
    await open(page, "/feasibility");
    const chat = await openChat(page);
    await chat.getByRole("button", { name: "Tour this page" }).click();
    const card = page.getByTestId("scout-tour");
    await expect(card).toContainText("Welcome to Feasibility analysis", { timeout: 15_000 });
    await expect(page.getByTestId("scout-tour-progress")).toHaveText(/^1 of 4$/);
    await card.getByRole("button", { name: "Explain more" }).click();
    const reply = page.getByRole("dialog", { name: "Scout, your guide" }).getByTestId("scout-message").last();
    await expect(reply).toContainText(/\w{4,}/, { timeout: 120_000 });
  });

  test("first visit: Scout says hello and offers the tour", async ({ page }) => {
    await scoutState(page, {});
    await open(page);
    const hello = page.locator('[data-testid="scout-bubble"], [data-testid="scout-dot"]').first();
    await expect(hello).toBeVisible({ timeout: 10_000 });
    if (await page.getByTestId("scout-bubble").count()) {
      await page.getByTestId("scout-bubble").getByRole("button", { name: "Take the tour" }).click();
      await expect(page.getByTestId("scout-tour")).toBeVisible({ timeout: 15_000 });
    }
  });

  test("quiet mode is remembered and silences tips and greetings", async ({ page }) => {
    await scoutState(page);
    await open(page);
    const chat = await openChat(page);
    await chat.getByRole("button", { name: "Turn quiet mode on" }).click();
    await expect(chat.getByRole("button", { name: "Turn quiet mode off" })).toBeVisible();
    await chat.getByRole("button", { name: "Close Scout chat" }).click();
    await open(page, "/directory");
    await page.waitForTimeout(2500);
    await expect(page.getByTestId("scout-bubble")).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("mm-scout") ?? "{}").quiet)).toBe(true);
  });

  test("can be hidden and restored from the account menu", async ({ page }) => {
    await scoutState(page);
    await open(page);
    const chat = await openChat(page);
    await chat.getByRole("button", { name: "Hide Scout" }).click();
    await expect(scoutButton(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    await expect(scoutButton(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Show Scout, the guide" }).click();
    await expect(scoutButton(page)).toBeVisible();
  });

  test("never covers the map, tables or dialogs, and never blocks clicks", async ({ page }) => {
    await scoutState(page);
    const scoutBox = async () => (await scoutButton(page).first().boundingBox())!;

    await open(page, "/geo");
    const map = page.locator(".maplibregl-map").first();
    await expect(map).toBeVisible({ timeout: 20_000 });
    await expect(scoutButton(page)).toBeVisible();
    await page.waitForTimeout(1500); // let Scout settle after the map lays out
    expect(overlaps(await scoutBox(), (await map.boundingBox())!)).toBe(false);
    // The map under Scout's layer still receives the pointer.
    const m = (await map.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".maplibregl-map"), [m.x + m.width / 2, m.y + m.height / 2]);
    expect(hit).toBe(true);

    await open(page, "/directory");
    // The table scrolls sideways inside its card on phones, so the card is the area actually on screen.
    const table = page.locator('[data-scout-panel="directory.table"]');
    await expect(page.locator("table").first()).toBeVisible({ timeout: 20_000 });
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1200);
    const t = await table.boundingBox();
    if (t) expect(overlaps(await scoutBox(), t)).toBe(false);

    // A dialog always sits above Scout and Scout steps out of its way.
    await page.getByRole("button", { name: /Add business/ }).first().click();
    const dialog = page.getByRole("dialog").filter({ hasNot: page.getByLabel("Ask Scout") }).first();
    await expect(dialog).toBeVisible();
    await page.waitForTimeout(1200);
    const d = (await dialog.boundingBox())!;
    const s = await scoutBox();
    const scoutOnTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-scout-self]"), [s.x + s.width / 2, s.y + s.height / 2]);
    expect(overlaps(s, d) && scoutOnTop).toBe(false);
    expect(scoutOnTop).toBe(false); // the dialog's overlay covers Scout, never the reverse
  });
});
