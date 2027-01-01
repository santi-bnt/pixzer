import { defineConfig } from "@playwright/test";

const fixtureDirectory =
  process.env.PIXZER_TEST_ROM_DIR ??
  `${process.env.TEMP ?? "/tmp"}/pixzer-emulator-test-fixtures`;
const useExistingServers = process.env.PIXZER_CONTROLS_USE_EXISTING_SERVERS === "1";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["**/player-controls.spec.mjs", "**/n64-player-routing.spec.mjs", "**/player-view.spec.mjs", "**/dmg-photo-prototype.spec.mjs", "**/input-manager-regression.spec.mjs", "**/gameboy-visual-polish.spec.mjs", "**/gameboy-control-layout.spec.mjs"],
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? "line" : "list",
  outputDir: "test-results/player-controls",
  use: {
    baseURL: process.env.PIXZER_CONTROLS_BASE_URL ?? "http://localhost:3200",
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: useExistingServers ? undefined : [
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3200",
      url: "http://127.0.0.1:3200/dev-test/emulator-controls",
      env: {
        PIXZER_EMULATOR_TEST_UI: "1",
        PIXZER_EMULATOR_PLAYER_ORIGIN: "http://127.0.0.1:3201",
        PIXZER_TEST_ROM_DIR: fixtureDirectory,
        NEXT_PUBLIC_SITE_URL: "http://localhost:3200",
        NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL: "",
        NEXT_PUBLIC_PIXZER_TEST_SUPABASE_PUBLISHABLE_KEY: "",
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
