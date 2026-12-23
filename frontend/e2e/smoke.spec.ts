import { expect, type Page, test } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

test.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

/** The session comes from auth.setup.ts; this just opens the app and waits for it. */
async function signIn(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible({ timeout: 20_000 });
}

const signedOut = { storageState: { cookies: [], origins: [] } };

test.describe("signed out", () => {
  test.use(signedOut);

test("rejects a wrong password with a clear message", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill("definitely-not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(/don’t match an active account|Too many attempts/)).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/directory");
  await expect(page).toHaveURL(/\/login/);
});

});

test("every module page loads without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await signIn(page);
  const pages: [string, RegExp][] = [
    ["/directory", /Business directory/],
    ["/geo", /Geographic intelligence/],
    ["/research", /Market research/],
    ["/competitors", /Competitor intelligence/],
    ["/feasibility", /Feasibility analysis/],
    ["/predictive", /Predictive analytics/],
    ["/assistant", /AI research assistant/],
    ["/agents", /Agent workspace/],
    ["/pipelines", /Data pipelines/],
    ["/reports", /Report studio/i],
    ["/admin", /Administration/],
    ["/settings", /Settings/],
  ];
  for (const [path, heading] of pages) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("This couldn’t be loaded.")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("directory search filters the list and opens a record", async ({ page }) => {
  await signIn(page);
  await page.goto("/directory");
  await page.getByLabel("Search businesses").fill("hospital");
  await expect(page).toHaveURL(/q=hospital/);
  const first = page.locator("tbody tr").first();
  await expect(first).toContainText(/hospital/i, { timeout: 20_000 });
  await first.click();
  await expect(page.getByText("Where this record came from")).toBeVisible({ timeout: 20_000 });
});

test("feasibility calculates three scenarios on the server", async ({ page }) => {
  await signIn(page);
  await page.goto("/feasibility");
  await page.getByLabel(/Location label/).fill("E2E test site");
  await page.getByRole("button", { name: "Calculate" }).first().click();
  await expect(page.getByText("Pessimistic").first()).toBeVisible();
  await expect(page.getByText("Optimistic").first()).toBeVisible();
});

test.describe("deep links", () => {
  test.use(signedOut);

  test("a deep link survives signing in and seeds feasibility from the map", async ({ page }) => {
    await page.goto("/feasibility?lat=8.9594&lon=77.3152&category=supermarket");
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/feasibility\?lat=8\.9594&lon=77\.3152&category=supermarket/, { timeout: 20_000 });
    await expect(page.getByText("Point picked on the map")).toBeVisible();
    await expect(page.getByLabel(/Business type/)).toHaveValue("Supermarket");
  });
});

test("agent runs can be linked by id", async ({ page }) => {
  await signIn(page);
  await page.goto("/agents");
  const runButtons = page.locator("ul li > button");
  await page.waitForLoadState("networkidle");
  test.skip((await runButtons.count()) === 0, "No agent runs exist in this database");
  await runButtons.first().click();
  await expect(page).toHaveURL(/\/agents\?id=\d+/);
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(page.getByText("Steps", { exact: true })).toBeVisible();
});

test.describe("narrow screens", () => {
  // Without mobile emulation the layout viewport cannot quietly widen to fit, so overflow shows up.
  test.use({ viewport: { width: 360, height: 800 }, isMobile: false, hasTouch: false });

  test("no page scrolls sideways at 360 px", async ({ page }) => {
    test.setTimeout(240_000);
    const paths = ["/", "/directory", "/geo", "/competitors", "/feasibility", "/predictive", "/pipelines", "/admin", "/assistant"];
    const wide: string[] = [];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
      // Measure with the data on screen: a page that is still loading is never too wide. Map tiles may keep going.
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(1000);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 0) wide.push(`${path} +${extra}px`);
    }
    expect(wide).toEqual([]);
  });
});
