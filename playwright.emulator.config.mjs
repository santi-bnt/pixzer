import { defineConfig } from "@playwright/test";

const fixtureDirectory =
  process.env.PIXZER_TEST_ROM_DIR ??
  `${process.env.TEMP ?? "/tmp"}/pixzer-emulator-test-fixtures`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/emulator.spec.mjs",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? "line" : "list",
  outputDir: "test-results/emulator-e2e",
  use: {
    baseURL: "http://127.0.0.1:3100",
    browserName: "chromium",
    hasTouch: true,
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node tests/e2e/player-harness/server.mjs",
      url: "http://127.0.0.1:3100",
      env: {
        PIXZER_TEST_ROM_DIR: fixtureDirectory,
        PIXZER_E2E_PARENT_PORT: "3100",
        PIXZER_PLAYER_PORT: "3101",
      },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "node player-origin/dev-server.mjs",
      url: "http://127.0.0.1:3101/player-frame.html",
      env: {
        PIXZER_PLAYER_PORT: "3101",
        PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS: "http://127.0.0.1:3100",
      },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
