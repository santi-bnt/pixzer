import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/player-frame-timeout.spec.mjs",
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 40_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? "line" : "list",
  outputDir: "test-results/player-frame-timeout",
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
      PIXZER_EMULATOR_PLAYER_ORIGIN: "http://127.0.0.1:3201",
      PIXZER_GB_ENGINE: "sameboy-direct",
    },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
