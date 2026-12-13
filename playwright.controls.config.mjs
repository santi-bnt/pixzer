import { defineConfig } from "@playwright/test";

const fixtureDirectory =
  process.env.PIXZER_TEST_ROM_DIR ??
  `${process.env.TEMP ?? "/tmp"}/pixzer-emulator-test-fixtures`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["**/player-controls.spec.mjs", "**/n64-player-routing.spec.mjs", "**/player-view.spec.mjs"],
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? "line" : "list",
  outputDir: "test-results/player-controls",
  use: {
    baseURL: "http://127.0.0.1:3200",
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3200",
      url: "http://127.0.0.1:3200/dev-test/emulator-controls",
      env: {
        PIXZER_EMULATOR_TEST_UI: "1",
        PIXZER_TEST_ROM_DIR: fixtureDirectory,
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: "node player-origin/dev-server.mjs",
      url: "http://127.0.0.1:3201/player-frame.html",
      env: {
        PIXZER_PLAYER_PORT: "3201",
        PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS: "http://127.0.0.1:3200",
      },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
