import { expect, test } from "@playwright/test";

test("reports an isolated player that loads but never completes its startup handshake", async ({ page }) => {
  const rom = Buffer.alloc(32_768, 0);
  let downloadCount = 0;

  await page.route("**/api/games/local-controls-fixture/download", async (route) => {
    downloadCount += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(rom.byteLength),
        "cache-control": "no-store",
      },
      body: rom,
    });
  });
  await page.route("http://127.0.0.1:3201/sameboy-frame.html", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>unresponsive isolated frame</title>",
    });
  });

  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.locator('iframe[src$="sameboy-frame.html"]')).toBeVisible();
  await expect(page.getByTestId("player-launch-panel").getByRole("alert")).toContainText(
    "The game file was downloaded and verified, but the isolated emulator did not start.",
  );
  await page.getByTestId("player-technical-details").locator("summary").click();
  await expect(page.getByTestId("player-technical-details")).toContainText(
    "No emulator status message was received from http://127.0.0.1:3201 within 12 seconds.",
  );
  expect(downloadCount).toBe(1);
  await expect(page.getByText("Game running", { exact: false })).toHaveCount(0);
});
