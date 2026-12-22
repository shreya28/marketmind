import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a stack that is already up (API on 8030, web on 3030).
 * Credentials come from the environment, never from the repository:
 *   E2E_EMAIL=... E2E_PASSWORD=... npx playwright test
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3030",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup-desktop", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"] } },
    { name: "setup-mobile", testMatch: /auth\.setup\.ts/, use: { ...devices["Pixel 7"] } },
    {
      name: "desktop",
      dependencies: ["setup-desktop"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, storageState: "e2e/.auth/desktop.json" },
    },
    {
      name: "mobile",
      dependencies: ["setup-mobile"],
      use: { ...devices["Pixel 7"], storageState: "e2e/.auth/mobile.json" },
    },
  ],
});
