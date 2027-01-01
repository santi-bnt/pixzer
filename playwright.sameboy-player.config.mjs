import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/sameboy-player-integration.spec.mjs",
  workers: 1,
  timeout: 90_000,
  reporter: "list",
  outputDir: "test-results/sameboy-player-integration",
  use: { baseURL: "http://localhost:3000", browserName: "chromium", headless: true, hasTouch: true },
  webServer: [
    { command: "node player-origin/dev-server.mjs", url: "http://127.0.0.1:3101/player-frame.html", reuseExistingServer: true, timeout: 10_000, env: { PIXZER_PLAYER_PORT: "3101" } },
    { command: "npm run dev -- --hostname 0.0.0.0 --port 3000", url: "http://localhost:3000", reuseExistingServer: true, timeout: 60_000, env: { PIXZER_EMULATOR_TEST_UI: "1", PIXZER_EMULATOR_PLAYER_ORIGIN: "http://127.0.0.1:3102", PIXZER_SAMEBOY_PLAYER_ORIGIN: "http://127.0.0.1:3101", PIXZER_GB_ENGINE: "sameboy-direct" } },
  ],
});
