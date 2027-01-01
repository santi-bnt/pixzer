import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "sameboy-audio-signal.spec.mjs",
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  outputDir: "test-results/sameboy-audio-signal",
  use: { baseURL: "http://127.0.0.1:3102", browserName: "chromium", headless: true },
  webServer: [
    {
      command: "node player-origin/dev-server.mjs",
      url: "http://127.0.0.1:3101/sameboy-frame.html",
      reuseExistingServer: true,
      timeout: 10_000,
      env: { PIXZER_PLAYER_PORT: "3101" },
    },
    {
      command: "node player-origin/sameboy-build/serve.mjs",
      url: "http://127.0.0.1:3102/harness.html",
      reuseExistingServer: true,
      timeout: 10_000,
      env: {},
    },
  ],
});
