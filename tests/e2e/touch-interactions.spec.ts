import {
  ART_GLOB,
  cardName,
  expect,
  guessValue,
  INJECTS_FAILURES,
  layout,
  ready,
  shownText,
  test,
} from "./support/quiz";

test("rotate mid-answer and type with overlapping fingers", async ({ page, browserName }) => {
  await ready(page);
  await page.getByRole("button", { name: "Play", exact: true }).tap();
  const keyboard = page.getByRole("group", { name: "Card name keyboard" });
  const key = (name: string) => keyboard.getByRole("button", { name, exact: true });
  const input = page.locator("#UserInput");
  await expect(key("S")).toBeEnabled();
  if (browserName === "chromium") {
    const client = await page.context().newCDPSession(page);
    const points: { x: number; y: number; id: number }[] = [];
    for (const letter of ["S", "H"]) {
      const { x, y, width, height } = (await key(letter).boundingBox())!;
      points.push({ x: x + width / 2, y: y + height / 2, id: points.length + 1 });
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    for (const [letter, id] of [
      ["S", 1],
      ["H", 2],
    ] as const) {
      await key(letter).dispatchEvent("pointerdown", { pointerType: "touch", pointerId: id, button: 0 });
    }
    for (const [letter, id] of [
      ["H", 2],
      ["S", 1],
    ] as const) {
      await key(letter).dispatchEvent("pointerup", { pointerType: "touch", pointerId: id, button: 0 });
    }
  }
  await expect(input).toHaveValue("sh");
  for (const [width, height] of [
    [568, 320],
    [1024, 768],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await key("A").scrollIntoViewIfNeeded();
    await key("A").tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Typing on the keys never focuses the field (the system keyboard must stay closed).
    await expect(input).not.toBeFocused();
  }
  await expect(input).toHaveValue("shaaa");
  await expect(shownText(page)).toHaveText("shaaa");
});

test("loading, failed artwork, timeout and retry preserve the controls", { tag: INJECTS_FAILURES }, async ({
  page,
}) => {
  await ready(page);
  const initial = await layout(page);
  const action = page.locator("#ActionBtn");
  const input = page.locator("#UserInput");
  const key = page.getByRole("button", { name: "A", exact: true });
  let release!: (value?: unknown) => void;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(
    ART_GLOB,
    async (route) => {
      await hold;
      await route.fulfill({ status: 503, body: "" });
    },
    { times: 1 },
  );
  await action.tap();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeDisabled();
  await expect(page.locator("#spinner")).toBeVisible();
  await expect(key).toBeDisabled();
  expect(await layout(page)).toEqual(initial);
  release();
  await expect(action).toHaveText("Try Again");
  expect(await layout(page)).toEqual(initial);
  await page.clock.install();
  await action.tap();
  await expect(key).toBeEnabled();
  await key.tap();
  await expect(input).toHaveValue("a");
  await page.clock.fastForward(13000);
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
  await expect(page.locator("#timer-bar")).toHaveAttribute("aria-valuenow", "0");
  await expect(key).toBeDisabled();
  expect(await layout(page)).toEqual(initial);
});

test("keyboard activation, shortcuts and held backspace", async ({ page, browserName }) => {
  await ready(page);
  await page.getByRole("button", { name: "Play", exact: true }).tap();
  const keyboard = page.locator("#guess-keyboard");
  const key = (name: string) => keyboard.getByRole("button", { name, exact: true });
  await expect(key("Show numbers and symbols")).toBeEnabled();
  // A finger on the display doesn't take focus away from a focused key.
  await key("A").focus();
  await page.locator("#guess-display").tap();
  await expect(key("A")).toBeFocused();
  // Switch access and screen readers activate keys without a pointer.
  await key("Show numbers and symbols").focus();
  await page.keyboard.press("Space");
  await expect(key("Show letters")).toBeFocused();
  await key("_").focus();
  await page.keyboard.press("Enter");
  expect(await guessValue(page)).toBe("_");
  await key("Show letters").tap();
  for (const letter of ["E", "T", "H", "E", "R"]) await key(letter).tap();
  expect(await guessValue(page)).toBe("_ether");
  // Shortcuts never type, and leave touch mode alone.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ControlOrMeta+a");
  expect(await guessValue(page)).toBe("_ether");
  await expect(keyboard).toBeVisible();
  await page.clock.install();
  const backspace = key("Backspace");
  // Firefox's mobile emulation drops mouse events. Exercise its touch pointer path.
  if (browserName === "firefox") {
    await backspace.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 1, button: 0 });
    await page.clock.runFor(620);
    await backspace.dispatchEvent("pointerup", { pointerType: "touch", pointerId: 1, button: 0 });
  } else {
    const { x, y, width, height } = (await backspace.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.clock.runFor(620);
    await page.mouse.up();
  }
  const remaining = await guessValue(page);
  expect(remaining.length).toBeLessThan(5);
  expect(remaining.length).toBeGreaterThan(0);
  await page.clock.runFor(300);
  expect(await guessValue(page)).toBe(remaining);
});

test("rotating a revealed rank keeps its frame and cards in place without replaying the deal", async ({
  page,
}) => {
  await ready(page);
  await page.evaluate(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 7, correct: 6 })),
  );
  const action = page.locator("#ActionBtn");
  await action.tap();
  await expect(action).toBeEnabled();
  await action.tap();
  const result = page.locator("#rank-dialog");
  await expect(result).toBeVisible();
  await result.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  for (const viewport of [
    { width: 667, height: 375 },
    { width: 393, height: 852 },
  ]) {
    await page.setViewportSize(viewport);
    const running = await result.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => a instanceof CSSAnimation)
        .map((a) => a.animationName),
    );
    expect(running).toEqual([]);
    await expect(result.locator("#earned-rank")).toBeInViewport();
  }
});

test("the info panel opens in a dialog and holds the round clock", async ({ page }) => {
  await page.clock.install();
  await ready(page);
  await expect(page.locator("#info")).toBeHidden();
  await page.locator("#ActionBtn").tap();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(2000);
  await page.getByRole("button", { name: "About and accuracy" }).tap();
  const dialog = page.getByRole("dialog", { name: "About and accuracy" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("article")).toHaveCount(2);
  await expect(dialog.getByRole("heading", { name: "About" })).toBeVisible();
  await expect(dialog.locator("#ranking-header")).toBeVisible();
  await page.clock.runFor(60_000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await dialog.getByRole("button", { name: "Close" }).tap();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#info")).toBeHidden();
  // The close event arrives as its own task; its handler puts the panel back, then resumes the clock.
  await expect(page.locator(".app > #info")).toHaveCount(1);
  await page.clock.runFor(9000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(1500);
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
});
