import { expect, test } from "@playwright/test";

const passwordCases = [
  "#login-password",
  "#invite-password",
  "#invite-password-confirm",
  "#new-password",
  "#confirm-new-password",
];

test("password visibility toggles preserve value, focus, and form state", async ({
  page,
}) => {
  await page.goto("/test-password-visibility");

  const submitCount = await page.evaluate(() => {
    window.__passwordInputSubmitCount = 0;
    document.querySelectorAll("form").forEach((form) => {
      form.addEventListener("submit", () => {
        window.__passwordInputSubmitCount += 1;
      });
    });
    return window.__passwordInputSubmitCount;
  });
  expect(submitCount).toBe(0);

  for (const [index, selector] of passwordCases.entries()) {
    const input = page.locator(selector);
    const value = `fictional-browser-test-${index}-secret`;
    const toggle = input.locator("xpath=..")
      .getByRole("button", { name: "Show password" });

    await expect(input).toHaveAttribute("type", "password");
    await input.fill(value);
    await expect(input).toHaveValue(value);
    await toggle.click();
    await expect(input).toHaveAttribute("type", "text");
    await expect(input).toHaveValue(value);
    await expect(input).toBeFocused();
    await expect(
      input.locator("xpath=..").getByRole("button", { name: "Hide password" }),
    ).toHaveAttribute("aria-pressed", "true");

    // Each PasswordInput owns its own visibility state.
    for (const otherSelector of passwordCases) {
      if (otherSelector !== selector) {
        await expect(page.locator(otherSelector)).toHaveAttribute(
          "type",
          "password",
        );
      }
    }

    await input.locator("xpath=..")
      .getByRole("button", { name: "Hide password" }).click();
    await expect(input).toHaveAttribute("type", "password");
    await expect(input).toHaveValue(value);
    await expect(input).toBeFocused();
  }

  expect(
    await page.evaluate(() => window.__passwordInputSubmitCount),
  ).toBe(0);
});

test("keyboard activation toggles visibility without submitting a form", async ({
  page,
}) => {
  await page.goto("/test-password-visibility");
  const input = page.locator("#new-password");
  await input.fill("fictional-keyboard-test-password");
  await input.press("Tab");
  const toggle = input.locator("xpath=..").locator("button");
  await expect(toggle).toHaveAccessibleName("Show password");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(input).toHaveAttribute("type", "text");
  await expect(input).toHaveValue("fictional-keyboard-test-password");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAccessibleName("Hide password");
  await page.keyboard.press("Space");
  await expect(input).toHaveAttribute("type", "password");
  await expect(input).toHaveValue("fictional-keyboard-test-password");
});
