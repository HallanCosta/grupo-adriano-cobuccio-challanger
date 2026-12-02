import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/globalSetup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      grepInvert: /@external-cash-isolation/,
    },
    // Runs alone after the parallel suite so a concurrent credit to
    // EXTERNAL_CASH cannot make "current balance + 1" succeed and drain the pool.
    {
      name: "chromium-system-cash",
      use: { ...devices["Desktop Chrome"] },
      grep: /@external-cash-isolation/,
      dependencies: ["chromium"],
      workers: 1,
    },
  ],
});
