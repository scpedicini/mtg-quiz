import {
  ART_GLOB,
  cardName,
  checkSpinner,
  expect,
  finishAnimations,
  guessValue,
  layout,
  ready,
  shownText,
  test,
} from "./support/quiz";

test("a complete round keeps the card, answer, keyboard and page in place", async ({ page }, info) => {
  const touch = info.project.use.hasTouch;
  const viewport = info.project.use.viewport!;
  await ready(page);
  const keyboard = page.getByRole("group", { name: "Card name keyboard" });
  const action = page.locator("#ActionBtn");
  const display = page.locator("#guess-display");
  const key = (name: string) => keyboard.getByRole("button", { name, exact: true });
  if (!touch) await action.scrollIntoViewIfNeeded();
  const before = await layout(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

  let release!: (value?: unknown) => void;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    ART_GLOB,
    async (route) => {
      await pending;
      await route.fallback();
    },
    { times: 1 },
  );
  await action[touch ? "tap" : "click"]();
  try {
    await checkSpinner(page);
    await page.screenshot({ path: info.outputPath("loading.png"), scale: "css" });
  } finally {
    release();
  }
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  expect(await layout(page)).toEqual(before);
  await page.screenshot({ path: info.outputPath("round.png"), scale: "css" });

  if (touch) {
    await expect(keyboard).toBeVisible();
    // The field is a display: a tap focuses nothing, so no system keyboard can open.
    await display.tap();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await expect(display).toHaveAttribute("aria-readonly", "true");
    for (const btn of await keyboard.getByRole("button").all()) {
      const rect = (await btn.boundingBox())!;
      expect(rect.width).toBeGreaterThanOrEqual(24);
      // Only short landscape screens may drop key height below 44 px (to 24 px, WCAG 2.5.8).
      const shortLandscape = viewport.width > viewport.height && viewport.height <= 600;
      expect(rect.height).toBeGreaterThanOrEqual(shortLandscape ? 24 : 44);
    }
    await key("A").tap();
    await key("Show numbers and symbols").tap();
    await key("4").tap();
    await key("_").tap();
    expect(await guessValue(page)).toBe("a4_");
    await expect(shownText(page)).toHaveText("a4_");
    await key("Show letters").tap();
    await key("Backspace").tap();
    await key("Backspace").tap();
    await key("I").tap();
    await key("Space").tap();
    await key("Backspace").tap();
    await key("R").tap();
    expect(await guessValue(page)).toBe("air");
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    const suggestion = page.locator("#suggestions button").filter({ hasText: cardName });
    await expect(suggestion).toBeVisible();
    expect(await layout(page)).toEqual(before);
    await suggestion.tap();
  } else {
    await expect(keyboard).toBeHidden();
    await expect(page.locator("#UserInput")).toBeFocused();
    await page.keyboard.type("Air");
    await page.keyboard.press("Tab");
  }
  await expect(action).toHaveText("Next Card");
  await expect(page.getByRole("status")).toHaveText(`Correct! ${cardName}`);
  await expect(shownText(page)).toHaveText(cardName);
  await expect(page.locator("#field")).toHaveAttribute("data-result", "correct");
  await finishAnimations(page);
  expect(await layout(page)).toEqual(before);
  await expect(action).toBeFocused();
  await action.press("Enter");
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  expect(await guessValue(page)).toBe("");

  // A hardware keyboard works from the first key, on touch devices too.
  await page.keyboard.type("Ait");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("r");
  expect(await guessValue(page)).toBe("Air");
  await expect(page.locator("#UserInput")).toBeFocused();
  await expect(keyboard).toBeHidden();
  if (touch) {
    // A finger on the field brings the touch keyboard back.
    await page.locator("#field").tap();
    await expect(keyboard).toBeVisible();
    await key("Backspace").tap();
    expect(await guessValue(page)).toBe("Ai");
  }
  await action.click();
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
  await expect(shownText(page)).toHaveText(cardName);
  await expect(page.locator("#field")).toHaveAttribute("data-result", "wrong");
  await finishAnimations(page);
  expect(await layout(page)).toEqual(before);
  if (info.project.use.browserName === "chromium") {
    expect(await page.evaluate(() => window.quizLayoutShift)).toBe(0);
  }
});
