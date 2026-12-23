import { expect, test } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the demo opens in one click, looks around and cannot change anything", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto("/login?next=/directory");
  const options = await (await page.request.get("/api/v1/auth/options")).json();
  test.skip(!options.demo, "Set DEMO_LOGIN_ENABLED=true to test the demo");
  const demo = page.getByTestId("try-demo");
  await expect(demo).toBeVisible({ timeout: 20_000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/demo-login-${info.project.name}.png` });
  await demo.click();

  await expect(page).toHaveURL(/\/directory/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /add business/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByText("Shared demo, view only")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/demo-in-${info.project.name}.png` });

  const write = await page.request.post("/api/v1/research/projects", {
    headers: { "x-mm-csrf": "1" }, data: { title: "Not allowed", objective: "The demo must not be able to save this" },
  });
  expect(write.status()).toBe(403);
});
