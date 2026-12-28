import { expect, test } from "@playwright/test";

const responsiveViewports = [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 844, height: 390 },
  { width: 932, height: 430 },
  { width: 1440, height: 900 },
];

test("launch card is responsive and small 2048 fixture sizes are readable", async ({ page }, testInfo) => {
  await page.goto("/dev-test/emulator-controls?console=gb");
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  const launchPanel = page.getByTestId("player-launch-panel");
  await expect(launchPanel).toBeVisible();
  await expect(page.getByRole("heading", { name: "2048" })).toBeVisible();
  await expect(launchPanel.getByText("32 KB", { exact: true })).toBeVisible();
  await expect(launchPanel.getByRole("button", { name: "Play" })).toBeEnabled();

  for (const viewport of responsiveViewports) {
    await page.setViewportSize(viewport);
    await expect(launchPanel).toBeVisible();
    const metrics = await launchPanel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      };
    });
    expect(metrics.left).toBeGreaterThanOrEqual(0);
    expect(metrics.right).toBeLessThanOrEqual(viewport.width);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth);
    if (viewport.height <= 500) expect(metrics.bottom).toBeLessThanOrEqual(viewport.height);
    await page.screenshot({
      path: testInfo.outputPath(`player-launch-${viewport.width}x${viewport.height}.png`),
      fullPage: false,
      animations: "disabled",
    });
  }
});

test("missing player origin explains the failure without starting a download", async ({ page }) => {
  const gameRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/games/")) gameRequests.push(request.url());
  });

  await page.goto("/dev-test/emulator-controls?console=gb");
  const launchPanel = page.getByTestId("player-launch-panel");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(launchPanel.getByRole("alert")).toContainText("missing its isolated emulator player");
  await launchPanel.getByTestId("player-technical-details").locator("summary").click();
  await expect(page.getByText(/PIXZER_EMULATOR_PLAYER_ORIGIN is empty or invalid/)).toBeVisible();
  await expect(page.getByText("Game running", { exact: false })).toHaveCount(0);
  expect(gameRequests).toEqual([]);
});
