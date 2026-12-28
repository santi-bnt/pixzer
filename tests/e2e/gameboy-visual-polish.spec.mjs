import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const outputDirectory = path.resolve("artifacts/gameboy-press-feedback-review-20261226");
const previousOutputDirectory = "../gameboy-definitive-polish-20261226";
const fixturePath = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ?? path.join(process.env.TEMP ?? "/tmp", "pixzer-emulator-test-fixtures"),
  "gb-2048.gb",
);
const viewports = [
  { name: "desktop-1920x1080", width: 1920, height: 1080, touch: false, desktop: true },
  { name: "laptop-1366x768", width: 1366, height: 768, touch: false },
  { name: "ultrawide-2560x1080", width: 2560, height: 1080, touch: false },
  { name: "tablet-portrait-768x1024", width: 768, height: 1024, touch: true },
  { name: "tablet-landscape-1024x768", width: 1024, height: 768, touch: true },
  { name: "iphone-portrait-390x844", width: 390, height: 844, touch: true },
  { name: "iphone-landscape-844x390", width: 844, height: 390, touch: true },
  { name: "android-portrait-430x932", width: 430, height: 932, touch: true },
  { name: "android-landscape-932x430", width: 932, height: 430, touch: true },
  { name: "compact-320x568", width: 320, height: 568, touch: true },
  { name: "compact-375x667", width: 375, height: 667, touch: true },
];
const modes = ["modern", "classic", "transparent", "solo"];

async function configureMode(page, mode) {
  const activeMode = await page.locator("[data-skin-stage]").getAttribute("data-skin-stage");
  if (activeMode === mode) return;
  await page.getByTestId("immersive-game-menu-toggle").click();
  await page.getByLabel("Game Boy skin").selectOption(mode);
  await expect(page.locator(`[data-skin-stage="${mode}"]`)).toBeVisible();
}

async function measureViewport(page, mode, viewport, visibleGameRect) {
  return page.evaluate(({ mode, viewport, visibleGameRect }) => {
    const within = (box) => box.left >= -0.5 && box.top >= -0.5 && box.right <= viewport.width + 0.5 && box.bottom <= viewport.height + 0.5;
    const stage = document.querySelector(`[data-skin-stage="${mode}"]`);
    const screen = stage?.querySelector('[data-console-screen="gb"]');
    const controls = Array.from(document.querySelectorAll(`[data-skin-stage="${mode}"] [data-directional-pad], [data-skin-stage="${mode}"] button[data-control-action]`))
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { action: element.getAttribute("data-control-action") ?? element.getAttribute("data-directional-pad"), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, insideViewport: within(rect) };
      });
    const screenRect = screen?.getBoundingClientRect();
    const screenBox = screenRect ? { left: screenRect.left, top: screenRect.top, right: screenRect.right, bottom: screenRect.bottom, width: screenRect.width, height: screenRect.height } : null;
    const outsideGame = visibleGameRect ? controls.filter((control) => control.right > visibleGameRect.left + 0.5 && control.left < visibleGameRect.right - 0.5 && control.bottom > visibleGameRect.top + 0.5 && control.top < visibleGameRect.bottom - 0.5) : [];
    const labels = Array.from(document.querySelectorAll(`[data-skin-stage="${mode}"] button[data-control-action]`)).map((button) => {
      const primary = button.querySelector('[class*="buttonPrint"]');
      const secondary = button.querySelector('[class*="assignedKey"]');
      if (!primary || !secondary) return { action: button.getAttribute("data-control-action"), hasLabels: false };
      const buttonRect = button.getBoundingClientRect();
      const primaryRect = primary.getBoundingClientRect();
      const secondaryRect = secondary.getBoundingClientRect();
      const primaryStyle = getComputedStyle(primary);
      const secondaryVisible = getComputedStyle(secondary).display !== "none" && getComputedStyle(secondary).visibility !== "hidden";
      const centered = Math.abs(primaryRect.left + primaryRect.width / 2 - (buttonRect.left + buttonRect.width / 2)) <= buttonRect.width * 0.3 && (!secondaryVisible || Math.abs(secondaryRect.left + secondaryRect.width / 2 - (buttonRect.left + buttonRect.width / 2)) <= buttonRect.width * 0.3);
      return { action: button.getAttribute("data-control-action"), primary: primary.textContent?.trim(), secondary: secondary.textContent?.trim(), primaryVisible: primaryStyle.display !== "none" && primaryStyle.visibility !== "hidden" && Number(primaryStyle.opacity) > 0, secondaryVisible, centered, secondaryBelow: !secondaryVisible || secondaryRect.top >= primaryRect.bottom - 1, secondaryInside: !secondaryVisible || (secondaryRect.left >= buttonRect.left - 0.5 && secondaryRect.right <= buttonRect.right + 0.5 && secondaryRect.bottom <= buttonRect.bottom + 1) };
    });
    const classicArtwork = stage?.querySelector('[class*="classicVectorArt"]');
    const classicPhoto = stage?.querySelector('img[src*="game-boy-dmg-01-front"]');
    const directionArrows = Array.from(stage?.querySelectorAll('[class*="directionalArrow"]') ?? []).map((arrow) => {
      const arm = arrow.parentElement?.parentElement;
      if (!arm) return { centered: false, visible: false };
      const arrowRect = arrow.getBoundingClientRect();
      const armRect = arm.getBoundingClientRect();
      const centered = Math.abs(arrowRect.left + arrowRect.width / 2 - (armRect.left + armRect.width / 2)) < armRect.width * 0.12 && Math.abs(arrowRect.top + arrowRect.height / 2 - (armRect.top + armRect.height / 2)) < armRect.height * 0.3;
      return { centered, visible: getComputedStyle(arrow).display !== "none" && getComputedStyle(arrow).visibility !== "hidden" && arrowRect.width > 0 && arrowRect.height > 0 };
    });
    const directionalCross = stage?.querySelector('[class*="directionalCross"]');
    const directionalCenter = stage?.querySelector('[class*="directionalCenter"]');
    const landscapeUtilityAlignment = viewport.width > viewport.height && (mode === "modern" || mode === "transparent") ? (() => {
      const padElement = stage?.querySelector('[data-directional-pad]');
      const pad = padElement?.getBoundingClientRect();
      const select = stage?.querySelector('button[data-control-action="select"]')?.getBoundingClientRect();
      const start = stage?.querySelector('button[data-control-action="start"]')?.getBoundingClientRect();
      const a = stage?.querySelector('button[data-control-action="a"]')?.getBoundingClientRect();
      const b = stage?.querySelector('button[data-control-action="b"]')?.getBoundingClientRect();
      if (!pad || !select || !start || !a || !b) return null;
      const mainBottom = Math.max(pad.bottom, a.bottom, b.bottom);
      const intersects = (first, second) => first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
      return {
        dpadSelectCenterDelta: Math.abs((pad.left + pad.width / 2) - (select.left + select.width / 2)),
        abStartCenterDelta: Math.abs(((a.left + a.width / 2 + b.left + b.width / 2) / 2) - (start.left + start.width / 2)),
        rowDelta: Math.abs(select.top - start.top),
        selectGap: select.top - mainBottom,
        startGap: start.top - mainBottom,
        overlapsMainControls: [pad, a, b].some((control) => intersects(select, control) || intersects(start, control)),
        boxes: Object.fromEntries([["pad", pad], ["a", a], ["b", b], ["select", select], ["start", start]].map(([name, rect]) => [name, { left: rect.left, top: rect.top, width: rect.width, height: rect.height }])),
      };
    })() : null;
    const classicUtilityAlignment = classicArtwork ? ["select", "start"].map((action, index) => {
      const button = stage.querySelector(`span[class*="photoControl"] button[data-control-action="${action}"]`);
      const shapes = Array.from(classicArtwork.querySelectorAll("rect")).slice(-2);
      const buttonRect = button?.getBoundingClientRect();
      const artworkRect = shapes[index]?.getBoundingClientRect();
      return buttonRect && artworkRect ? {
        action,
        centerDeltaX: Math.abs(buttonRect.left + buttonRect.width / 2 - artworkRect.left - artworkRect.width / 2),
        centerDeltaY: Math.abs(buttonRect.top + buttonRect.height / 2 - artworkRect.top - artworkRect.height / 2),
        widthDelta: Math.abs(buttonRect.width - artworkRect.width),
        heightDelta: Math.abs(buttonRect.height - artworkRect.height),
      } : null;
    }) : [];
    const classicLedAligned = classicArtwork ? (() => {
      const led = stage.querySelector('[class*="photoPowerLed"]');
      const base = classicArtwork.querySelector("circle");
      if (!led || !base) return false;
      const ledRect = led.getBoundingClientRect();
      const baseRect = base.getBoundingClientRect();
      return Math.abs(ledRect.left + ledRect.width / 2 - baseRect.left - baseRect.width / 2) < 1.5
        && Math.abs(ledRect.top + ledRect.height / 2 - baseRect.top - baseRect.height / 2) < 1.5;
    })() : false;
    const classicBrandClear = classicArtwork ? Array.from(classicArtwork.querySelectorAll("text")).every((brand) => {
      const a = brand.getBoundingClientRect();
      const b = screen?.getBoundingClientRect();
      return !b || a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
    }) : false;
    return {
      mode,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      stage: stage ? (() => { const rect = stage.getBoundingClientRect(); return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height, insideViewport: within(rect) }; })() : null,
      screen: screenBox,
      screenAspect: screenBox ? Number((screenBox.width / screenBox.height).toFixed(4)) : null,
      visibleGame: visibleGameRect,
      controls,
      outsideGame,
      labels,
      directionArrows,
      defaultDirectionLabelCount: stage?.querySelectorAll('[class*="directionalKey"]').length ?? 0,
      directionalPathCount: directionalCross?.querySelectorAll("path").length ?? 0,
      directionalCenterVisible: Boolean(directionalCenter && getComputedStyle(directionalCenter).display !== "none"),
      landscapeUtilityAlignment,
      classicUtilityAlignment,
      classicLedAligned,
      classicBrandClear,
      classicVectorVisible: Boolean(classicArtwork && getComputedStyle(classicArtwork).display !== "none"),
      classicPhotoPresent: Boolean(classicPhoto),
    };
  }, { mode, viewport, visibleGameRect });
}

test("capture and inspect polished Game Boy skins across desktop, tablet, and mobile", async ({ browser }) => {
  test.setTimeout(240_000);
  await mkdir(outputDirectory, { recursive: true });
  const fixture = await readFile(fixturePath);
  const report = [];
  const consoleErrors = [];
  const pageErrors = [];

  for (const profile of viewports) {
    const context = await browser.newContext({
      viewport: { width: profile.width, height: profile.height },
      deviceScaleFactor: 1,
      isMobile: profile.touch,
      hasTouch: profile.touch,
    });
    const page = await context.newPage();
    let downloads = 0;
    page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(`${profile.name}: ${message.text()}`); });
    page.on("pageerror", (error) => pageErrors.push(`${profile.name}: ${error.message}`));
    await page.addInitScript(() => {
      if (sessionStorage.getItem("pixzer-visual-test-storage-cleared") !== "1") {
        localStorage.clear();
        sessionStorage.setItem("pixzer-visual-test-storage-cleared", "1");
      }
    });
    await page.route("**/api/games/local-controls-fixture/download", async (route) => {
      downloads += 1;
      await route.fulfill({ status: 200, headers: { "content-type": "application/octet-stream", "content-length": String(fixture.byteLength), "cache-control": "no-store" }, body: fixture });
    });
    const baseURL = process.env.PIXZER_CONTROLS_BASE_URL ?? "http://127.0.0.1:3200";
    await page.goto(`${baseURL}/dev-test/emulator-controls?console=gb`);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    await page.getByRole("button", { name: "Play", exact: true }).click();
    const iframe = page.locator('iframe[title]');
    await expect(iframe).toBeVisible({ timeout: 90_000 });
    await expect.poll(() => page.frames().some((candidate) => /player-frame\.html/.test(candidate.url()))).toBe(true);
    const frame = page.frame({ url: /player-frame\.html/ });
    expect(frame).toBeTruthy();
    await frame.waitForFunction(() => Boolean(window.EJS_emulator?.gameManager), null, { timeout: 90_000 });
    await frame.evaluate(() => { window.__labelTestCore = window.EJS_emulator; });
    const canvas = page.frameLocator('iframe[title]').locator("#game canvas");
    await expect(canvas).toBeVisible();
    const beforeStart = createHash("sha256").update(await canvas.screenshot()).digest("hex");
    await page.keyboard.down("Enter");
    await page.waitForTimeout(500);
    const afterStart = createHash("sha256").update(await canvas.screenshot()).digest("hex");
    await page.keyboard.up("Enter");
    expect(afterStart).not.toBe(beforeStart);

    let modernLandscapeGeometry = null;
    for (const mode of modes) {
      await configureMode(page, mode);
      if (mode === "solo") {
        const menuToggle = page.getByTestId("immersive-game-menu-toggle");
        if (await menuToggle.getAttribute("aria-expanded") !== "true") await menuToggle.click();
        await page.getByRole("button", { name: "Mostrar controles táctiles", exact: true }).click();
        if (await menuToggle.getAttribute("aria-expanded") === "true") {
          await page.locator('[data-testid="immersive-game-menu"] button[aria-label="Close game menu"]').click();
        }
      }
      const canvasBox = await canvas.boundingBox();
      expect(canvasBox).toBeTruthy();
      const visibleGameRect = canvasBox ? { left: canvasBox.x, top: canvasBox.y, right: canvasBox.x + canvasBox.width, bottom: canvasBox.y + canvasBox.height } : null;
      const measurements = await measureViewport(page, mode, profile, visibleGameRect);
      expect(await frame.evaluate(() => window.__labelTestCore === window.EJS_emulator)).toBe(true);
      expect(measurements.scroll).toEqual({ width: profile.width, height: profile.height });
      expect(measurements.stage?.insideViewport).toBe(true);
      expect(measurements.screenAspect).not.toBeNull();
      expect(Math.abs(measurements.screenAspect - 10 / 9), `${profile.name}/${mode}: ${JSON.stringify(measurements.screen)}`).toBeLessThan(0.025);
      expect(measurements.controls.every((control) => control.insideViewport), `${profile.name}/${mode} controls outside viewport: ${JSON.stringify(measurements.controls)}`).toBe(true);
      if (mode === "transparent") expect(measurements.outsideGame, JSON.stringify({ screen: measurements.screen, controls: measurements.outsideGame })).toEqual([]);
      if (mode === "modern") {
        const nonDpadOverlaps = measurements.outsideGame.filter((control) => control.action !== "modern");
        expect(nonDpadOverlaps, JSON.stringify({ screen: measurements.screen, controls: nonDpadOverlaps })).toEqual([]);
        for (const dpad of measurements.outsideGame) {
          const overlap = measurements.visibleGame ? Math.min(dpad.right, measurements.visibleGame.right) - Math.max(dpad.left, measurements.visibleGame.left) : 0;
          expect(overlap, `${profile.name} Modern D-pad overlap matches the shared landscape map`).toBeLessThanOrEqual(16);
        }
      }
      if (mode === "classic") {
        expect(measurements.classicVectorVisible).toBe(true);
        expect(measurements.classicPhotoPresent).toBe(false);
        expect(measurements.labels.filter((label) => label.centered === false)).toEqual([]);
        expect(measurements.directionArrows).toHaveLength(4);
        expect(measurements.directionArrows.every((arrow) => arrow.visible && arrow.centered)).toBe(true);
        expect(measurements.directionalPathCount).toBe(1);
        expect(measurements.directionalCenterVisible).toBe(false);
        expect(measurements.classicUtilityAlignment).toHaveLength(2);
        expect(measurements.classicUtilityAlignment.every((item) => item && item.centerDeltaX < 1.5 && item.centerDeltaY < 1.5 && item.widthDelta < 1.5 && item.heightDelta < 1.5), `${profile.name}: ${JSON.stringify(measurements.classicUtilityAlignment)}`).toBe(true);
        expect(measurements.classicLedAligned).toBe(true);
        expect(measurements.classicBrandClear).toBe(true);
      }
      if (mode === "transparent") {
        expect(measurements.directionArrows.every((arrow) => arrow.visible && arrow.centered)).toBe(true);
        expect(measurements.directionalPathCount).toBe(1);
        expect(measurements.directionalCenterVisible).toBe(false);
      }
      if (profile.width > profile.height && (mode === "modern" || mode === "transparent")) {
        const alignment = measurements.landscapeUtilityAlignment;
        expect(alignment, `${profile.name}/${mode} utility alignment exists`).not.toBeNull();
        expect(alignment.dpadSelectCenterDelta, `${profile.name}/${mode} SELECT centered below D-pad`).toBeLessThan(2);
        expect(alignment.abStartCenterDelta, `${profile.name}/${mode} START centered below A/B`).toBeLessThan(2);
        expect(alignment.rowDelta, `${profile.name}/${mode} utility buttons share a baseline`).toBeLessThan(1);
        expect(alignment.overlapsMainControls, `${profile.name}/${mode} utility buttons do not overlap main controls`).toBe(false);
        const gapRange = ["desktop", "laptop", "ultrawide"].some((kind) => profile.name.startsWith(kind)) ? [32, 48] : profile.name.startsWith("tablet") ? [18, 32] : [12, 20];
        expect(alignment.selectGap, `${profile.name}/${mode} SELECT gap`).toBeGreaterThanOrEqual(gapRange[0] - 1);
        expect(alignment.selectGap, `${profile.name}/${mode} SELECT gap`).toBeLessThanOrEqual(gapRange[1] + 1);
        expect(alignment.startGap, `${profile.name}/${mode} START gap`).toBeGreaterThanOrEqual(gapRange[0] - 1);
        expect(alignment.startGap, `${profile.name}/${mode} START gap`).toBeLessThanOrEqual(gapRange[1] + 1);
        if (mode === "modern") modernLandscapeGeometry = alignment.boxes;
        if (mode === "transparent") {
          expect(modernLandscapeGeometry, `${profile.name} Modern geometry was measured`).not.toBeNull();
          for (const control of ["pad", "a", "b", "select", "start"]) {
            for (const dimension of ["left", "top", "width", "height"]) {
              expect(Math.abs(alignment.boxes[control][dimension] - modernLandscapeGeometry[control][dimension]), `${profile.name} ${control} ${dimension} matches between skins`).toBeLessThan(0.5);
            }
          }
        }
      }
      if (profile.touch) {
        expect(measurements.labels.filter((label) => label.secondaryVisible)).toEqual([]);
        if (mode !== "solo") expect(measurements.labels.every((label) => label.primaryVisible)).toBe(true);
      } else if (mode === "modern" || mode === "transparent") {
        for (const action of ["a", "b", "select", "start"]) {
          const label = measurements.labels.find((item) => item.action === action);
          expect(label?.centered, `${mode} ${action} labels centered`).toBe(true);
          expect(label?.secondaryBelow, `${mode} ${action} key below primary`).toBe(true);
          expect(label?.secondaryInside, `${mode} ${action} key inside button`).toBe(true);
        }
        expect(measurements.labels.map((label) => [label.action, label.primary, label.secondaryVisible ? label.secondary : null])).toEqual(expect.arrayContaining([
          ["a", "A", "Z"], ["b", "B", "X"], ["select", "SELECT", "Shift"], ["start", "START", "Enter"],
        ]));
        expect(measurements.defaultDirectionLabelCount).toBe(0);
      }
      const filename = `${profile.name}-${mode}.png`;
      await page.screenshot({ path: path.join(outputDirectory, filename), fullPage: false, animations: "disabled" });
      report.push({ profile: profile.name, mode, filename, measurements, framebufferChangedOnStart: beforeStart !== afterStart, downloadCount: downloads });

      const pressedActions = [
        ["a", "z"], ["b", "x"], ["select", "Shift"], ["start", "Enter"],
        ["up", "ArrowUp"], ["right", "ArrowRight"],
      ];
      for (const [, key] of pressedActions) await page.keyboard.down(key);
      const stage = page.locator(`[data-skin-stage="${mode}"]`);
      for (const [action] of pressedActions.slice(0, 4)) {
        await expect(stage.locator(`button[data-control-action="${action}"]`), `${profile.name}/${mode}/${action} should follow held input`).toHaveAttribute("data-pressed", "true");
      }
      for (const action of ["up", "right"]) {
        await expect(stage.locator(`[class*="directional${action[0].toUpperCase()}${action.slice(1)}"]`), `${profile.name}/${mode}/${action} direction should follow held input`).toHaveAttribute("data-pressed", "true");
      }
      const activeFeedback = await stage.evaluate((element) => {
        const a = element.querySelector('button[data-control-action="a"]');
        const start = element.querySelector('button[data-control-action="start"]');
        const up = element.querySelector('[class*="directionalUp"]');
        const cross = element.querySelector('[class*="directionalCross"]');
        const artwork = element.querySelector('[class*="directionalArtwork"]');
        const pad = element.querySelector('[data-directional-pad]');
        const upStyle = up ? getComputedStyle(up, "::before") : null;
        const padRect = pad?.getBoundingClientRect();
        const arrowStates = Array.from(element.querySelectorAll('[class*="directionalArm"]')).map((arm) => {
          const glyph = arm.querySelector('[class*="directionalGlyph"]');
          if (!glyph) return { visible: false, centeredInArm: false, centerInsidePad: false };
          const armRect = arm.getBoundingClientRect();
          const rect = glyph.getBoundingClientRect();
          const style = getComputedStyle(glyph);
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          return {
            visible: style.visibility === "visible" && style.display !== "none" && Number(style.opacity) > 0,
            centeredInArm: Math.abs(centerX - (armRect.left + armRect.width / 2)) < 1.5 && Math.abs(centerY - (armRect.top + armRect.height / 2)) < 1.5,
            centerInsidePad: Boolean(padRect && centerX >= padRect.left - 3 && centerX <= padRect.right + 3 && centerY >= padRect.top - 3 && centerY <= padRect.bottom + 3),
          };
        });
        return {
          aFilter: a ? getComputedStyle(a).filter : "none",
          aShadow: a ? getComputedStyle(a).boxShadow : "none",
          aTransition: a ? getComputedStyle(a).transitionDuration : "0s",
          startFilter: start ? getComputedStyle(start).filter : "none",
          startShadow: start ? getComputedStyle(start).boxShadow : "none",
          artworkTransform: artwork ? getComputedStyle(artwork).transform : "none",
          crossTransform: cross ? getComputedStyle(cross).transform : "none",
          crossFilter: cross ? getComputedStyle(cross).filter : "none",
          arrowStates,
          upOverlayDisplay: upStyle?.display ?? "none",
          tilt: element.querySelector("[data-directional-pad]")?.getAttribute("data-tilt") ?? "neutral",
        };
      });
      expect(activeFeedback.aFilter).toContain("brightness");
      expect(activeFeedback.aShadow).toContain("inset");
      expect(activeFeedback.aTransition).toContain("0.08s");
      expect(activeFeedback.startFilter).toContain("brightness");
      expect(activeFeedback.startShadow).toContain("inset");
      expect(activeFeedback.artworkTransform).not.toBe("none");
      expect(activeFeedback.crossTransform).toBe("none");
      expect(activeFeedback.crossFilter).toContain("url(");
      expect(activeFeedback.arrowStates).toHaveLength(4);
      expect(activeFeedback.arrowStates.every((arrow) => arrow.visible && arrow.centeredInArm && arrow.centerInsidePad), JSON.stringify(activeFeedback.arrowStates)).toBe(true);
      expect(activeFeedback.tilt).toBe("up-right");
      expect(activeFeedback.upOverlayDisplay).toBe("none");
      await page.waitForTimeout(90);
      const pressedFilename = `${profile.name}-${mode}-pressed.png`;
      await page.screenshot({ path: path.join(outputDirectory, pressedFilename), fullPage: false, animations: "disabled" });
      report.push({ profile: profile.name, mode: `${mode}-pressed`, filename: pressedFilename, heldActions: pressedActions.map(([action]) => action), downloadCount: downloads });
      for (const [, key] of [...pressedActions].reverse()) await page.keyboard.up(key);
      for (const [action] of pressedActions.slice(0, 4)) {
        await expect(stage.locator(`button[data-control-action="${action}"]`), `${profile.name}/${mode}/${action} should release`).toHaveAttribute("data-pressed", "false");
      }
      for (const action of ["up", "right"]) {
        await expect(stage.locator(`[class*="directional${action[0].toUpperCase()}${action.slice(1)}"]`), `${profile.name}/${mode}/${action} direction should release`).toHaveAttribute("data-pressed", "false");
      }

      if (profile.desktop) {
        const heldControls = [
          ["a", "z"], ["b", "x"], ["select", "Shift"], ["start", "Enter"],
          ["up", "ArrowUp"], ["right", "ArrowRight"], ["down", "ArrowDown"], ["left", "ArrowLeft"],
        ];
        for (const [action, key] of heldControls) {
          const directional = ["up", "right", "down", "left"].includes(action);
          const button = stage.locator(`button[data-control-action="${action}"]`);
          const arm = stage.locator(`[class*="directional${action[0].toUpperCase()}${action.slice(1)}"]`);
          const feedbackSurface = directional ? stage.locator("[data-directional-pad]") : button;
          const target = directional ? arm : button;
          const boundsBefore = await feedbackSurface.boundingBox();
          expect(boundsBefore, `${mode}/${action} feedback surface is visible`).toBeTruthy();
          const clip = boundsBefore ? { x: boundsBefore.x, y: boundsBefore.y, width: boundsBefore.width, height: boundsBefore.height } : undefined;
          const restingPixels = await page.screenshot({ clip, animations: "disabled" });
          await page.keyboard.down(key);
          await expect(target, `${mode}/${action} stays visibly held`).toHaveAttribute("data-pressed", "true");
          await page.waitForTimeout(100);
          const pressedStyle = await stage.evaluate((element, actionId) => {
            const directionalId = ["up", "right", "down", "left"].includes(actionId);
            const item = directionalId
              ? element.querySelector(`[class*="directional${actionId[0].toUpperCase()}${actionId.slice(1)}"]`)
              : element.querySelector(`button[data-control-action="${actionId}"]`);
            const cross = element.querySelector('[class*="directionalCross"]');
            const artwork = element.querySelector('[class*="directionalArtwork"]');
            const style = item ? getComputedStyle(item) : null;
            return {
              filter: style?.filter ?? "none",
              shadow: style?.boxShadow ?? "none",
              background: style?.backgroundColor ?? "transparent",
              armOverlay: directionalId && item ? getComputedStyle(item, "::before").display : "none",
              tilt: artwork ? getComputedStyle(artwork).transform : "none",
              crossTransform: cross ? getComputedStyle(cross).transform : "none",
              relief: cross ? getComputedStyle(cross).filter : "none",
              padTilt: element.querySelector("[data-directional-pad]")?.getAttribute("data-tilt") ?? "neutral",
            };
          }, action);
          if (directional) {
            expect(pressedStyle.armOverlay, `${mode}/${action} has no rectangular arm overlay`).toBe("none");
            expect(pressedStyle.tilt, `${mode}/${action} tilts the cross`).not.toBe("none");
            expect(pressedStyle.crossTransform, `${mode}/${action} uses one aligned artwork transform`).toBe("none");
            expect(pressedStyle.padTilt).toBe(action);
            expect(pressedStyle.relief, `${mode}/${action} shades the clipped SVG silhouette`).toContain("url(");
          } else {
            expect(pressedStyle.filter, `${mode}/${action} visibly darkens`).toContain("brightness");
            expect(pressedStyle.shadow, `${mode}/${action} sinks into its surface`).toContain("inset");
          }
          const pressedPixels = await page.screenshot({ clip, animations: "disabled" });
          expect(createHash("sha256").update(pressedPixels).digest("hex"), `${mode}/${action} press feedback is visible above the shell`).not.toBe(createHash("sha256").update(restingPixels).digest("hex"));
          const boundsHeld = await feedbackSurface.boundingBox();
          expect(boundsHeld, `${mode}/${action} hit area remains stationary`).toEqual(boundsBefore);
          const heldFilename = `desktop-1920x1080-${mode}-${action}-held.png`;
          await page.screenshot({ path: path.join(outputDirectory, heldFilename), fullPage: false, animations: "disabled" });
          report.push({ profile: profile.name, mode: `${mode}-${action}-held`, filename: heldFilename, heldAction: action, hitAreaStayedFixed: true, downloadCount: downloads });
          await page.keyboard.up(key);
          await expect(target, `${mode}/${action} releases cleanly`).toHaveAttribute("data-pressed", "false");
        }
        const diagonalInputs = [
          ["up-right", ["ArrowUp", "ArrowRight"]],
          ["right-down", ["ArrowRight", "ArrowDown"]],
          ["down-left", ["ArrowDown", "ArrowLeft"]],
          ["up-left", ["ArrowUp", "ArrowLeft"]],
        ];
        const dpad = stage.locator("[data-directional-pad]");
        const stableDpadBounds = await dpad.boundingBox();
        for (const [diagonal, keys] of diagonalInputs) {
          for (const key of keys) await page.keyboard.down(key);
          await expect(dpad).toHaveAttribute("data-tilt", diagonal);
          const reliefFilter = await dpad.locator("svg[class*=directionalCross]").evaluate((element) => getComputedStyle(element).filter);
          expect(reliefFilter, `${mode}/${diagonal} has a clipped directional relief`).toContain("url(");
          await page.waitForTimeout(100);
          const diagonalFilename = `desktop-1920x1080-${mode}-${diagonal}-held.png`;
          await page.screenshot({ path: path.join(outputDirectory, diagonalFilename), fullPage: false, animations: "disabled" });
          report.push({ profile: profile.name, mode: `${mode}-${diagonal}-held`, filename: diagonalFilename, heldActions: diagonal, hitAreaStayedFixed: true, downloadCount: downloads });
          expect(await dpad.boundingBox(), `${mode}/${diagonal} keeps the hitbox fixed`).toEqual(stableDpadBounds);
          for (const key of [...keys].reverse()) await page.keyboard.up(key);
          await expect(dpad).toHaveAttribute("data-tilt", "neutral");
        }
      }
    }

    if (profile.desktop) {
      await configureMode(page, "modern");
      await page.getByTestId("immersive-game-menu-toggle").click();
      await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Configure controls" });
      const upRow = dialog.locator('div[class*="actionRow"]').filter({ hasText: "Up" }).first();
      await upRow.getByRole("button", { name: "Edit", exact: true }).click();
      await page.keyboard.press("w");
      await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(page.locator('[data-skin-stage="modern"] [class*="directionalKey"]')).toHaveText("W");
      const menuToggle = page.getByTestId("immersive-game-menu-toggle");
      if (await menuToggle.getAttribute("aria-expanded") === "true") await menuToggle.click();
      const remappedFilename = `${profile.name}-modern-remapped-w.png`;
      await page.screenshot({ path: path.join(outputDirectory, remappedFilename), fullPage: false, animations: "disabled" });
      const canvasBox = await canvas.boundingBox();
      expect(canvasBox).toBeTruthy();
      const visibleGameRect = canvasBox ? { left: canvasBox.x, top: canvasBox.y, right: canvasBox.x + canvasBox.width, bottom: canvasBox.y + canvasBox.height } : null;
      const remapped = await measureViewport(page, "modern", profile, visibleGameRect);
      const upLabel = page.locator('[data-skin-stage="modern"] [class*="directionalUp"] [class*="directionalKey"]');
      const up = await upLabel.boundingBox();
      const pad = await page.locator('[data-skin-stage="modern"] [class*="directionalUp"]').boundingBox();
      expect(up && pad && up.x >= pad.x && up.x + up.width <= pad.x + pad.width && up.y >= pad.y && up.y + up.height <= pad.y + pad.height).toBe(true);
      report.push({ profile: profile.name, mode: "modern-remapped-w", filename: remappedFilename, measurements: remapped, framebufferChangedOnStart: beforeStart !== afterStart, downloadCount: downloads });

      await menuToggle.click();
      await page.getByRole("button", { name: "Configurar controles", exact: true }).click();
      const remapDialog = page.getByRole("dialog", { name: "Configure controls" });
      const actionARow = remapDialog.locator('div[class*="actionRow"]').nth(4);
      await actionARow.getByRole("button", { name: "Edit", exact: true }).click();
      await page.keyboard.press("c");
      await remapDialog.getByRole("button", { name: "Save changes", exact: true }).click();
      const modeToggle = page.getByTestId("immersive-game-menu-toggle");
      if (await modeToggle.getAttribute("aria-expanded") !== "true") await modeToggle.click();
      const labels = page.getByTestId("control-label-mode");
      const captures = [
        { value: "console", file: `${profile.name}-label-console.png`, primary: "block", secondary: "none" },
        { value: "keys", file: `${profile.name}-label-keys-remapped-c.png`, primary: "none", secondary: "block" },
        { value: "both", file: `${profile.name}-label-both-remapped-c.png`, primary: "block", secondary: "block" },
        { value: "none", file: `${profile.name}-label-none.png`, primary: "none", secondary: "none" },
      ];
      const noExtraLabelDownloads = downloads;
      const unchangedAHitbox = await page.locator('button[data-control-action="a"]').evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      });
      for (const item of captures) {
        if (await modeToggle.getAttribute("aria-expanded") !== "true") await modeToggle.click();
        await labels.selectOption(item.value);
        await expect(page.locator('button[data-control-action="a"]')).toHaveAttribute("data-label-mode", item.value);
        const primaryDisplay = await page.locator('button[data-control-action="a"] [class*="buttonPrint"]').evaluate((element) => getComputedStyle(element).display);
        const secondaryDisplay = await page.locator('button[data-control-action="a"] [class*="assignedKey"]').evaluate((element) => getComputedStyle(element).display);
        expect(primaryDisplay).toBe(item.primary);
        expect(secondaryDisplay).toBe(item.secondary);
        expect(await page.locator('button[data-control-action="a"]').evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        })).toEqual(unchangedAHitbox);
        if (item.value === "keys") await expect(page.locator('button[data-control-action="a"] [class*="assignedKey"]')).toHaveText("C");
        if (item.value === "both") {
          await expect(page.locator('button[data-control-action="a"] [class*="buttonPrint"]')).toHaveText("A");
          await expect(page.locator('button[data-control-action="a"] [class*="assignedKey"]')).toHaveText("C");
        }
        if (item.value === "both") {
          const primaryBox = await page.locator('button[data-control-action="a"] [class*="buttonPrint"]').boundingBox();
          const secondaryBox = await page.locator('button[data-control-action="a"] [class*="assignedKey"]').boundingBox();
          expect(primaryBox && secondaryBox && secondaryBox.y >= primaryBox.y + primaryBox.height - 1).toBe(true);
          expect(Math.abs((primaryBox.x + primaryBox.width / 2) - (secondaryBox.x + secondaryBox.width / 2))).toBeLessThan(2);
        }
        await page.locator('[data-testid="immersive-game-menu"] button[aria-label="Close game menu"]').click();
        await page.screenshot({ path: path.join(outputDirectory, item.file), fullPage: false, animations: "disabled" });
        report.push({ profile: profile.name, mode: `labels-${item.value}`, filename: item.file, remappedAction: "a", remappedKey: "C", downloadCount: downloads });
      }
      expect(downloads).toBe(noExtraLabelDownloads);
      expect(await frame.evaluate(() => window.__labelTestCore === window.EJS_emulator)).toBe(true);
      await modeToggle.click();
      await labels.selectOption("keys");
      await expect(page.locator('button[data-control-action="a"] [class*="assignedKey"]')).toHaveText("C");
      await page.locator('[data-testid="immersive-game-menu"] button[aria-label="Close game menu"]').click();
      await page.reload();
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await expect(page.locator('iframe[title]')).toBeVisible({ timeout: 90_000 });
      await expect.poll(() => page.frames().some((candidate) => /player-frame\.html/.test(candidate.url()))).toBe(true);
      const reopenedFrame = page.frame({ url: /player-frame\.html/ });
      expect(reopenedFrame).toBeTruthy();
      await reopenedFrame.waitForFunction(() => Boolean(window.EJS_emulator?.gameManager), null, { timeout: 90_000 });
      await page.getByTestId("immersive-game-menu-toggle").click();
      await expect(page.getByTestId("control-label-mode")).toHaveValue("keys");
      await expect(page.locator('button[data-control-action="a"] [class*="assignedKey"]')).toHaveText("C");
      expect(await page.locator('button[data-control-action="a"] [class*="buttonPrint"]').evaluate((element) => getComputedStyle(element).display)).toBe("none");
      expect(downloads).toBe(noExtraLabelDownloads + 1);
      await page.locator('[data-testid="immersive-game-menu"] button[aria-label="Close game menu"]').click();
      const reopenedCanvas = page.frameLocator('iframe[title]').locator("#game canvas");
      await expect(reopenedCanvas).toBeVisible();
      expect(await reopenedCanvas.evaluate((element) => element.width * element.height)).toBeGreaterThan(0);
      const persistedFilename = `${profile.name}-label-keys-remapped-c-after-reload.png`;
      await page.screenshot({ path: path.join(outputDirectory, persistedFilename), fullPage: false, animations: "disabled" });
      report.push({ profile: profile.name, mode: "labels-keys-after-reload", filename: persistedFilename, downloadCount: downloads });
    }
    expect(downloads).toBe(profile.desktop ? 2 : 1);
    await context.close();
  }

  const browserPermissionWarnings = pageErrors.filter((message) => /Wake Lock permission request denied/i.test(message));
  expect(pageErrors.filter((message) => !/Wake Lock permission request denied/i.test(message))).toEqual([]);
  expect(consoleErrors).toEqual([]);
  await writeFile(path.join(outputDirectory, "viewport-checks.json"), `${JSON.stringify({ captures: report, browserPermissionWarnings }, null, 2)}\n`, "utf8");
  const beforeAfterCards = modes.map((mode) => {
    const previous = `${previousOutputDirectory}/desktop-1920x1080-${mode}.png`;
    const current = `desktop-1920x1080-${mode}.png`;
    return `<article><h2>${mode}: antes / ahora</h2><div class="pair"><figure><figcaption>Antes</figcaption><a href="${previous}"><img src="${previous}" alt="${mode}, versión anterior"></a></figure><figure><figcaption>Ahora</figcaption><a href="${current}"><img src="${current}" alt="${mode}, pulido actual"></a></figure></div></article>`;
  }).join("\n");
  const heldCards = report.filter(({ mode }) => /-(a|b|select|start|up|right|down|left|up-right|right-down|down-left|up-left)-held$/.test(mode)).map(({ profile, mode, filename }) => `<article><h2>${profile} · ${mode}</h2><a href="${filename}"><img src="${filename}" alt="2048 con ${mode} sostenido en Game Boy ${profile}"></a></article>`).join("\n");
  const responsiveCards = report.filter(({ mode }) => !/-(a|b|select|start|up|right|down|left|up-right|right-down|down-left|up-left)-held$/.test(mode)).map(({ profile, mode, filename }) => `<article><h2>${profile} · ${mode}</h2><a href="${filename}"><img src="${filename}" alt="2048 en el skin Game Boy ${mode}, ${profile}"></a></article>`).join("\n");
  const warningNote = browserPermissionWarnings.length > 0 ? `<p class="note">Chromium de automatización denegó Wake Lock durante el harness; no afectó a la captura del framebuffer ni generó errores de aplicación.</p>` : "";
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>pixzer · Game Boy, feedback de pulsación</title><style>body{margin:0;padding:24px;background:#101114;color:#f4f4f2;font:15px/1.5 system-ui,sans-serif}main{max-width:1900px;margin:auto}p{max-width:88ch;color:#c8cbd1}section{margin:28px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:16px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}figure{min-width:0;margin:0}figcaption{margin:0 0 6px;color:#aeb2bb;font-size:12px}article{min-width:0;padding:12px;border:1px solid #333740;border-radius:14px;background:#191b20}h1{font-size:27px}h2{margin:0 0 10px;font-size:16px;text-transform:capitalize}img{display:block;width:100%;height:auto;max-height:82vh;object-fit:contain;background:#08090b;border-radius:8px}.note{font-size:12px;color:#aeb2bb}@media(max-width:650px){body{padding:12px}.pair{grid-template-columns:1fr}}</style></head><body><main><h1>Game Boy · feedback de pulsación</h1><p>Comparativas antes/ahora en escritorio para los cuatro skins. Las capturas individuales mantienen cada entrada durante 100 ms y comprueban cambio visible en la superficie del botón o del brazo SVG, con el área interactiva inmóvil.</p><p class="note">Los estados usan el gestor de entradas existente. El juego capturado es 2048 desde el harness local; las imágenes no representan una sesión autenticada de My Library. También se conserva la suite de viewports, etiquetas, framebuffer y persistencia.</p>${warningNote}<section><h2>Antes / ahora</h2><div class="grid">${beforeAfterCards}</div></section><section><h2>Reposo y entradas sostenidas individuales</h2><div class="grid">${heldCards}</div></section><section><h2>Cuatro skins por dispositivo y orientación</h2><div class="grid">${responsiveCards}</div></section></main></body></html>`;
  await writeFile(path.join(outputDirectory, "index.html"), html, "utf8");
});
