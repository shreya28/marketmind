import { expect, test } from "@playwright/test";

test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");

test("a dropped connection does not sign the user out", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/auth/me", (r) => (++calls === 1 ? r.abort("connectionreset") : r.continue()));
  await page.goto("/directory");
  await expect(page.getByTestId("region-picker")).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/directory/);
  expect(calls).toBeGreaterThan(1);
});

test("choosing a district changes every page and is remembered", async ({ page }) => {
  await page.goto("/");
  const picker = page.getByTestId("region-picker");
  await expect(picker).toHaveText("All Tamil Nadu", { timeout: 20_000 });

  await picker.click();
  await expect(page.getByRole("listbox", { name: "Study areas" }).getByRole("option")).toHaveCount(39);
  await page.getByLabel("Find a district").fill("madurai");
  await page.keyboard.press("Enter");
  await expect(picker).toHaveText("Madurai district");
  await expect(page.getByText(/What the platform knows about Madurai district/)).toBeVisible();

  await page.reload();
  await expect(picker).toHaveText("Madurai district", { timeout: 20_000 });

  await page.goto("/geo");
  await expect(page.getByText(/businesses mapped/)).toBeVisible({ timeout: 20_000 });
  const district = await page.getByText(/businesses mapped/).textContent();
  await page.getByRole("button", { name: "Show all Tamil Nadu" }).click();
  await expect(picker).toHaveText("All Tamil Nadu");
  await expect(page.getByText(/businesses mapped/)).not.toHaveText(district!, { timeout: 20_000 });
});
