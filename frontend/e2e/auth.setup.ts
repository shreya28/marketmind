import { expect, test as setup } from "@playwright/test";

/** Sign in once per project and save the session, so the suite stays under the login rate limit. */
setup("sign in", async ({ page }, info) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  setup.skip(!email || !password, "Set E2E_EMAIL and E2E_PASSWORD to run end-to-end tests");
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible({ timeout: 20_000 });
  await page.context().storageState({ path: `e2e/.auth/${info.project.name.replace("setup-", "")}.json` });
});
