import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/player-launch-page.spec.mjs",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "line" : "list",
  outputDir: "test-results/player-launch-page",
  use: {
    baseURL: "http://localhost:3000",
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run dev -- --hostname 0.0.0.0 --port 3000",
    url: "http://localhost:3000",
    env: {
      NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
      PIXZER_EMULATOR_TEST_UI: "1",
      PIXZER_EMULATOR_PLAYER_ORIGIN: "",
    },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
