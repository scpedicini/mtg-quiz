import { chooseEdition, expect, guessValue, ready, test } from "./support/quiz";

test("the picker opens, holds the round clock, and abandons the round on a new edition", async ({
  page,
}, info) => {
  const touch = info.project.use.hasTouch;
  const press = touch ? "tap" : "click";
  await page.clock.install();
  await ready(page);
  const trigger = page.getByRole("button", { name: "Edition: Limited Edition Alpha" });
  const dialog = page.getByRole("dialog", { name: "Choose an Edition" });
  const action = page.locator("#ActionBtn");
  await action[press]();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  await page.clock.runFor(2000);

  await trigger[press]();
  await expect(dialog).toBeVisible();
  // The current edition is selected and in view.
  const selected = dialog.getByRole("option", { name: "Limited Edition Alpha (1993)" });
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await expect(selected).toBeInViewport();
  await expect(dialog.getByRole("group", { name: "Core Sets" })).toBeAttached();
  // The clock waits while the picker is open, and keys don't reach the guess.
  await page.clock.runFor(30_000);
  await page.keyboard.press("x");
  expect(await guessValue(page)).toBe("");
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  // With a filter box the x went there: the first Escape clears it, the next closes.
  if (!touch) {
    await expect(dialog.getByRole("combobox")).toHaveValue("x");
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("combobox")).toHaveValue("");
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();

  // A click on the backdrop closes it too.
  await trigger[press]();
  await expect(dialog).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(dialog).toBeHidden();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();

  // Choosing another edition abandons the round without scoring it.
  await chooseEdition(page, "Limited Edition Beta");
  await expect(page.getByRole("button", { name: "Edition: Limited Edition Beta" })).toBeVisible();
  await expect(action).toHaveText("Play");
  await expect(action).toBeEnabled();
  await expect(page.locator("#reset-score")).toBeHidden();
  await expect(page.locator("#ranking-desc")).toHaveText("Play 8 more rounds to earn your first rank.");
});

test("the keyboard drives the picker: filter, arrows, type-ahead and Enter", async ({ page }, info) => {
  test.skip(!!info.project.use.hasTouch, "hardware keyboard layout");
  await ready(page);
  const trigger = page.locator("#EditionBox");
  const dialog = page.getByRole("dialog", { name: "Choose an Edition" });
  const filter = dialog.getByRole("combobox", { name: "Filter editions" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(filter).toBeFocused();
  const active = () => filter.getAttribute("aria-activedescendant");
  expect(await active()).toBe("edition-option-limited-edition-alpha");

  // The filter matches names, set codes and years, ignoring accents.
  await page.keyboard.type("aer");
  await expect(dialog.getByRole("option", { name: /^Aether Revolt/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /^Limited Edition Alpha/ })).toBeHidden();
  // The page behind doesn't scroll while the picker is open.
  const scrollBefore = await page.evaluate(() => scrollY);
  await page.mouse.move(5, 300);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
  // Escape from any control clears a filter before it closes the picker.
  await filter.fill("alpha");
  // (Safari's Tab skips buttons by default, so focus Close directly.)
  await dialog.getByRole("button", { name: "Close" }).focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(filter).toHaveValue("");
  await filter.focus();
  // Clearing the filter keeps the active row in view.
  await filter.fill("beta");
  await page.keyboard.press("Escape");
  await expect(filter).toHaveValue("");
  await expect(dialog.getByRole("option", { name: /^Limited Edition Beta/ })).toBeInViewport();
  // Selecting filter text by dragging out of the panel doesn't dismiss it.
  await filter.fill("limited edition");
  const field = (await filter.boundingBox())!;
  await page.mouse.move(field.x + field.width - 10, field.y + field.height / 2);
  await page.mouse.down();
  await page.mouse.move(field.x + field.width + 200, field.y + field.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await filter.fill("zzzz");
  await expect(dialog.getByText("No editions match.")).toBeVisible();
  await filter.fill("1993");
  await expect(dialog.getByRole("option").filter({ visible: true })).toHaveText([
    /Arabian Nights/,
    /Unlimited Edition/,
    /Limited Edition Beta/,
    /Limited Edition Alpha/,
  ]);
  // The filter emptied the old position, so the first match is active.
  expect(await active()).toBe("edition-option-arabian-nights");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await active()).toBe("edition-option-limited-edition-beta");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Edition: Limited Edition Beta" })).toBeFocused();
  await expect(page.locator("#ActionBtn")).toHaveText("Play");
  await expect(page.locator("#ActionBtn")).toBeEnabled();

  // Without the filter: type-ahead on the list, then Home and End.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const list = dialog.getByRole("listbox");
  await expect(list).toBeFocused();
  await page.keyboard.type("lim");
  expect(await list.getAttribute("aria-activedescendant")).toMatch(/^edition-option-limited-edition-/);
  // Spaces belong to the name being typed.
  await page.waitForTimeout(700);
  await page.keyboard.type("limited edition a");
  expect(await list.getAttribute("aria-activedescendant")).toBe("edition-option-limited-edition-alpha");
  await page.keyboard.press("Home");
  expect(await list.getAttribute("aria-activedescendant")).toBe("edition-option-random");
  await page.keyboard.press("End");
  const last = await list.getAttribute("aria-activedescendant");
  await expect(page.locator(`#${last}`)).toBeInViewport();
  // Walking up the list, the active row is never hidden under a sticky group heading.
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("ArrowUp");
    const covered = await list.evaluate((el) => {
      const row = document
        .getElementById(el.getAttribute("aria-activedescendant") ?? "")!
        .getBoundingClientRect();
      const x = row.left + row.width / 2;
      const y = row.top + row.height / 2;
      return !document.elementFromPoint(x, y)?.closest(".option");
    });
    expect(covered).toBe(false);
  }
  // A click in the gap above the filter (the dialog itself, not the backdrop) doesn't dismiss it.
  const box = (await filter.boundingBox())!;
  await page.mouse.click(box.x + 20, box.y - 3);
  await expect(dialog).toBeVisible();
  // Shrinking the window keeps the popup on screen.
  await page.setViewportSize({ width: 800, height: 600 });
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  await expect(page.locator(`#${await list.getAttribute("aria-activedescendant")}`)).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("on touch the picker is a sheet with group chips and no text box", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "touch layout");
  await ready(page);
  // The trigger's touch target reaches 44 px tall.
  const reach = await page.locator("#EditionBox").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const top = r.top + r.height / 2 - 22;
    return [top + 0.5, top + 43.5].every(
      (y) => document.elementFromPoint(x, y)?.closest("#EditionBox") === el,
    );
  });
  expect(reach).toBe(true);
  await page.locator("#EditionBox").tap();
  const dialog = page.getByRole("dialog", { name: "Choose an Edition" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox")).toBeHidden();
  // Nothing that would open the system keyboard has focus.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT");
  const viewport = info.project.use.viewport!;
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const sheet = (await dialog.boundingBox())!;
  expect(Math.abs(sheet.y + sheet.height - viewport.height)).toBeLessThanOrEqual(1);
  await dialog.getByRole("button", { name: "Commander", exact: true }).tap();
  const heading = dialog.locator("#edition-group-commander");
  await expect(heading).toBeInViewport();
  // The list takes focus, so arrows carry on from the group.
  await expect(dialog.getByRole("listbox")).toBeFocused();
  await dialog.getByRole("option", { name: /^Commander Legends/ }).tap();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Edition: Commander Legends" })).toBeVisible();
});

test("Random edition picks a different edition", async ({ page }, info) => {
  await ready(page);
  const press = info.project.use.hasTouch ? "tap" : "click";
  await page.locator("#EditionBox")[press]();
  await page.getByRole("option", { name: "Random edition" })[press]();
  await expect(page.locator("#edition-dialog")).toBeHidden();
  await expect(page.locator("#EditionBox")).not.toHaveAccessibleName("Edition: Limited Edition Alpha");
  await expect(page.locator("#ActionBtn")).toHaveText("Play");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
});

test("in forced colours the active option and set symbols stay visible", async ({
  page,
  browserName,
}, info) => {
  test.skip(browserName !== "chromium", "forced-colors emulation is Chromium-only");
  await page.emulateMedia({ forcedColors: "active" });
  await ready(page);
  await page.locator("#EditionBox")[info.project.use.hasTouch ? "tap" : "click"]();
  const active = page.locator("#edition-list .option.active");
  await expect(active).toHaveCount(1);
  const styles = await active.evaluate((el) => ({
    outline: getComputedStyle(el).outlineStyle,
    icon: getComputedStyle(el.querySelector(".set-icon")!).backgroundColor,
    canvas: getComputedStyle(document.body).backgroundColor,
  }));
  expect(styles.outline).toBe("solid");
  expect(styles.icon).not.toBe(styles.canvas);
});

test("a quick close and reopen keeps the clock held; the pulse ends with the round", async ({
  page,
}, info) => {
  test.skip(!!info.project.use.hasTouch, "hardware keyboard");
  await page.clock.install();
  await ready(page);
  const action = page.locator("#ActionBtn");
  const timer = page.locator("#timer-bar");
  await action.click();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  await page.locator("#EditionBox").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // keeps the current edition: closes
  await page.keyboard.press("Enter"); // reopens at once
  await expect(page.locator("#edition-dialog")).toBeVisible();
  await page.clock.runFor(5000);
  await expect(timer).toHaveAttribute("aria-valuenow", "12");
  await page.keyboard.press("Escape");
  await expect(page.locator("#edition-dialog")).toBeHidden();
  // The close event (which releases the clock) arrives as its own task.
  await expect(page.locator("#EditionBox")).toHaveAttribute("aria-expanded", "false");
  await page.clock.runFor(10_000);
  await expect(timer).toHaveAttribute("data-urgent", "");
  await action.click();
  await expect(page.getByRole("status")).toHaveText(/^Answer: /);
  await expect(timer).not.toHaveAttribute("data-urgent");
});

test("the landscape sheet stays clear of the side safe areas", async ({ page, browserName }, info) => {
  const { width, height } = info.project.use.viewport!;
  test.skip(
    browserName !== "chromium" || !info.project.use.hasTouch || width < height,
    "Chromium landscape only",
  );
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { left: 30, right: 47, top: 0, bottom: 21, leftMax: 30, rightMax: 47, bottomMax: 21 },
  });
  await ready(page);
  await page.locator("#EditionBox").tap();
  const dialog = page.getByRole("dialog", { name: "Choose an Edition" });
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  for (const control of [dialog.getByRole("button", { name: "Close" }), dialog.getByRole("option").first()]) {
    const b = (await control.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(30 - 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(width - 47 + 0.5);
  }
});
