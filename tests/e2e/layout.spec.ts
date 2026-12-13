import type { Page } from "@playwright/test";
import { cardName, expect, finishAnimations, layout, PACK_GLOB, ready, test } from "./support/quiz";

/** Minimum painted sizes (plan 4.1): the revealed card, and the art while guessing on phones. */
const targets: Record<string, { card: [number, number]; art: number }> = {
  pixel8: { card: [335, 465], art: 360 },
  "pixel8-chrome": { card: [280, 390], art: 360 },
  iphone: { card: [310, 430], art: 345 },
};

/** @returns Bounding box of a selector, rounded to 0.1 px. */
function box(page: Page, selector: string) {
  return page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error(`missing ${s}`);
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom, right: r.right };
  }, selector);
}

/** Start a round and wait for the clue. */
async function play(page: Page, touch: boolean | undefined) {
  await page.locator("#ActionBtn")[touch ? "tap" : "click"]();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await expect(page.locator("#card .art")).toBeVisible();
}

/** Give up and wait for the full card. */
async function giveUp(page: Page) {
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#card .full")).toBeVisible();
  await finishAnimations(page);
}

test("the first rank fits in place and closing it leaves the eighth answer on screen", async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 7, correct: 1 })),
  );
  await ready(page);
  const press = info.project.use.hasTouch ? "tap" : "click";
  const action = page.locator("#ActionBtn");
  await action[press]();
  await expect(action).toBeEnabled();
  const before = await page.evaluate(() => scrollY);
  await action[press]();
  const dialog = page.getByRole("dialog", { name: "Your Rank Chimney Imp" });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => {
    for (const animation of el.getAnimations({ subtree: true })) animation.finish();
  });
  expect(await page.evaluate(() => scrollY)).toBe(before);
  await expect(dialog.locator("#earned-description")).toHaveText(
    (await page.locator("#ranking-desc").textContent()) ?? "",
  );
  await expect(dialog.locator("#earned-tally")).toHaveText("1 of 8 correct");
  await expect(dialog.getByRole("button", { name: "Play Again" })).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole("button", { name: "Play Forever" })).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0);
  await dialog.getByRole("button", { name: "Close" })[press]();
  await expect(dialog).toBeHidden();
  await expect(action).toHaveText("Next Card");
  await expect(page.locator("#ranking-position")).toHaveText("Chimney Imp");
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test("the game fits the screen: no overflow, keyboard at the bottom, controls reachable", async ({
  page,
}, info) => {
  const touch = info.project.use.hasTouch;
  const { width, height } = info.project.use.viewport!;
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if (!touch) return;

  // Measured before anything is scrolled: the screen as the player first sees it.
  const scrolls = await page.evaluate(() => {
    const game = document.querySelector(".game") as HTMLElement;
    return {
      game: game.scrollHeight > game.clientHeight + 1,
      page: document.scrollingElement!.scrollHeight > innerHeight + 1,
    };
  });
  expect(scrolls).toEqual({ game: false, page: false });
  const keyboard = await box(page, "#guess-keyboard");
  const lastRow = await box(page, "#guess-keyboard .key-row:last-child");
  const strip = await box(page, "#suggestions");
  // The keyboard's background reaches the bottom edge, its last row sits the clearance above it,
  // and the suggestion strip sits directly on top of it.
  expect(Math.abs(keyboard.bottom - height)).toBeLessThanOrEqual(1);
  expect(Math.abs(height - lastRow.bottom - 12)).toBeLessThanOrEqual(2);
  expect(keyboard.y - strip.bottom).toBeGreaterThanOrEqual(0);
  expect(keyboard.y - strip.bottom).toBeLessThanOrEqual(1);
  for (const selector of [
    "#EditionBox",
    "#info-btn",
    "#ActionBtn",
    "#guess-keyboard [data-key='Backspace']",
  ]) {
    const b = (await page.locator(selector).boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(height + 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
  }
  // The info button's touch target reaches 44 px around its 36 px circle.
  const hit = await page.locator("#info-btn").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.left - 3, r.top + r.height / 2) === el;
  });
  expect(hit).toBe(true);
});

test("at 200% text every control stays on screen", async ({ page }, info) => {
  const touch = info.project.use.hasTouch;
  // Desktop: the narrowest two-column window is the tightest fit.
  if (!touch) await page.setViewportSize({ width: 1024, height: 1024 });
  const { width, height } = touch ? info.project.use.viewport! : { width: 1024, height: 1024 };
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.fontSize = "32px";
    });
  });
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const selectors = ["#EditionBox", "#ActionBtn", ...(touch ? ["#guess-keyboard [data-key='p']"] : [])];
  for (const selector of selectors) {
    const control = page.locator(selector);
    await control.scrollIntoViewIfNeeded();
    const b = (await control.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
    expect(b.y + b.height).toBeLessThanOrEqual(height + 0.5);
  }
  await page.locator("#ActionBtn")[touch ? "tap" : "click"]();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  // The guess itself keeps room for a few large characters.
  const room = await page.locator(touch ? "#guess-display" : "#UserInput").evaluate((el) => {
    const s = getComputedStyle(el);
    return el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
  });
  expect(room).toBeGreaterThanOrEqual(96);
  // The current edition's name keeps room too.
  expect((await page.locator("#edition-name").boundingBox())!.width).toBeGreaterThanOrEqual(64);
  // Giving up shows the whole answer: it fits, or it scrolls and the keyboard can reach it.
  await page.locator("#ActionBtn")[touch ? "tap" : "click"]();
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
  const answer = await page.locator("#guess-display").evaluate((el) => ({
    fits: el.scrollHeight <= el.clientHeight + 1,
    reachable: el.tabIndex === 0 && getComputedStyle(el).overflowY === "auto",
  }));
  expect(answer.fits || answer.reachable).toBe(true);
});

test("a long typed guess keeps its newest letters in view", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "touch display only");
  await ready(page);
  await page.locator("#ActionBtn").tap();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  const keyboard = page.getByRole("group", { name: "Card name keyboard" });
  for (const letter of "SWORDSTOPLOWSHARZS") {
    await keyboard.getByRole("button", { name: letter, exact: true }).tap();
  }
  const view = await page.locator("#guess-display .guess-text").evaluate((el) => ({
    overflowing: el.scrollWidth > el.clientWidth,
    atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
  }));
  expect(view.atEnd).toBe(true);
});

test("landscape controls stay clear of an uneven safe area", async ({ page, browserName }, info) => {
  const { width, height } = info.project.use.viewport!;
  test.skip(
    browserName !== "chromium" || !info.project.use.hasTouch || width < height,
    "Chromium landscape only",
  );
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { left: 0, right: 47, top: 0, bottom: 21, rightMax: 47, bottomMax: 21 },
  });
  await ready(page);
  for (const selector of ["#info-btn", "#ActionBtn", "#guess-keyboard [data-key='p']", ".suggestions"]) {
    const b = (await page.locator(selector).boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(width - 47 + 0.5);
  }
  const lastRow = await box(page, "#guess-keyboard .key-row:last-child");
  expect(Math.abs(height - lastRow.bottom - 21)).toBeLessThanOrEqual(2);
});

test("forced colours keep the timer and the focused field visible", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium", "forced-colors emulation is Chromium-only");
  await page.emulateMedia({ forcedColors: "active" });
  await ready(page);
  await play(page, info.project.use.hasTouch);
  const colours = await page.evaluate(() => ({
    track: getComputedStyle(document.querySelector(".timer")!).borderTopColor,
    bar: getComputedStyle(document.querySelector("#timer-bar")!).backgroundColor,
    // Every colour band of the live timer uses the system Highlight colour.
    bands: ["ok", "warn", "low"].map((level) => {
      const bar = document.querySelector<HTMLElement>("#timer-bar")!;
      bar.dataset.level = level;
      return getComputedStyle(bar).backgroundColor;
    }),
    highlight: (() => {
      const probe = document.createElement("div");
      probe.style.cssText = "forced-color-adjust: none; background: Highlight";
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    })(),
    page: getComputedStyle(document.body).backgroundColor,
  }));
  expect(colours.bar).not.toBe(colours.page);
  expect(colours.bands).toEqual([colours.highlight, colours.highlight, colours.highlight]);
  expect(colours.track).not.toBe(colours.page);
  if (!info.project.use.hasTouch) {
    await expect(page.locator("#UserInput")).toBeFocused();
    await expect(page.locator("#field")).toHaveCSS("outline-style", "solid");
    await expect(page.locator("#field")).toHaveCSS("outline-width", "3px");
  }
});

test("slow fonts and frames keep their first-paint positions", async ({ page }) => {
  // Start on a known edition and hold every frame image and the title font.
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  let release!: (value?: unknown) => void;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  for (const resource of ["**/*.woff2", "**/assets/*Card*-*.svg"]) {
    await page.route(resource, async (route) => {
      await hold;
      await route.continue();
    });
  }
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // Browsers don't paint before <head> stylesheets load, so the first paint is the first styled layout.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].every((l) => l.sheet),
  );
  const before = await layout(page);
  release();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await expect(page.locator("#card .frame")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await layout(page)).toEqual(before);
});

test("phones show the art first, then the card pulls back to its full size", async ({ page }, info) => {
  const size = String(info.project.metadata.size);
  const zoomed = await (async () => {
    await ready(page);
    return page.evaluate(
      () =>
        document.documentElement.classList.contains("touch-layout") &&
        matchMedia("(max-width: 767px), (orientation: landscape) and (max-height: 600px)").matches,
    );
  })();
  test.skip(!zoomed, "framed layout");
  await play(page, info.project.use.hasTouch);
  await expect(page.locator("#card-stage")).toHaveClass(/zoomed/);
  await expect(page.locator("#card .full")).toBeHidden();
  const art = await box(page, "#card .art");
  const stage = await box(page, "#card-stage");
  // The art window fills the stage (less its border margin), centred.
  expect(Math.abs(art.x + art.width / 2 - (stage.x + stage.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(art.y + art.height / 2 - (stage.y + stage.height / 2))).toBeLessThanOrEqual(1);
  expect(Math.min(stage.width - art.width, stage.height - art.height)).toBeLessThanOrEqual(13);
  const target = targets[size];
  if (target) expect(art.width).toBeGreaterThanOrEqual(target.art);

  await giveUp(page);
  await expect(page.locator("#card-stage")).not.toHaveClass(/zoomed/);
  const card = await box(page, "#card");
  const ratio = await page.evaluate(() => {
    const frame = document.querySelector<HTMLImageElement>("#card .frame")!;
    return frame.naturalWidth / frame.naturalHeight;
  });
  // The full card ends exactly at its contained rectangle in the stage.
  const fitWidth = Math.min(stage.width, stage.height * ratio);
  expect(Math.abs(card.width - fitWidth)).toBeLessThanOrEqual(1);
  expect(Math.abs(card.x + card.width / 2 - (stage.x + stage.width / 2))).toBeLessThanOrEqual(1);
  expect(await page.locator("#card").evaluate((el) => getComputedStyle(el).clipPath)).toBe("none");
  expect(await page.locator("#card .full").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  if (target) {
    expect(card.width).toBeGreaterThanOrEqual(target.card[0]);
    expect(card.height).toBeGreaterThanOrEqual(target.card[1]);
  }
  await expect(page.getByRole("img", { name: `Revealed card: ${cardName}` })).toBeVisible();
});

test("larger screens frame the art in the card, then fade the full card in", async ({ page }, info) => {
  await ready(page);
  const zoomed = await page.evaluate(
    () =>
      document.documentElement.classList.contains("touch-layout") &&
      matchMedia("(max-width: 767px), (orientation: landscape) and (max-height: 600px)").matches,
  );
  test.skip(zoomed, "art-first layout");
  await play(page, info.project.use.hasTouch);
  await expect(page.locator("#card-stage")).not.toHaveClass(/zoomed/);
  await expect(page.locator("#card .frame")).toBeVisible();
  const frame = await box(page, "#card .frame");
  const art = await box(page, "#card .art");
  expect(art.x).toBeGreaterThan(frame.x);
  expect(art.right).toBeLessThan(frame.right);
  expect(frame.height).toBeGreaterThanOrEqual(310);
  await giveUp(page);
  expect(await page.locator("#card .full").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
});

test("Next Card during the reveal finishes it and starts the round", async ({ page }, info) => {
  await ready(page);
  await play(page, info.project.use.hasTouch);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#card .full")).toBeVisible();
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await expect(page.locator("#card .full")).toBeHidden();
  // No reveal animation is left running (CSS animations and transitions are the page's own).
  const running = await page.evaluate(
    () =>
      document.getAnimations().filter((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition))
        .length,
  );
  expect(running).toBe(0);
});

test("a reveal interrupted by rotation finishes and lands on the new layout", async ({ page }, info) => {
  await ready(page);
  const zoomed = await page.evaluate(() =>
    document.querySelector("#card-stage")?.classList.contains("zoomed"),
  );
  test.skip(!zoomed, "framed layout");
  await play(page, info.project.use.hasTouch);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#card .full")).toBeVisible();
  // Freeze the pull-back part-way: the card is between the art window and its full size.
  const mid = await page.evaluate(() => {
    const animations = document
      .getAnimations()
      .filter((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition));
    for (const a of animations) {
      a.pause();
      a.currentTime = 100;
    }
    return {
      count: animations.length,
      frame: Number(getComputedStyle(document.querySelector("#card .frame")!).opacity),
      clue: Number(getComputedStyle(document.querySelector("#card .art")!).opacity),
      border: getComputedStyle(document.querySelector("#card-stage")!, "::after").opacity,
      transform: getComputedStyle(document.querySelector("#card")!).transform,
      opacity: Number(getComputedStyle(document.querySelector("#card .full")!).opacity),
    };
  });
  // Only the clue fades. The real card is opaque throughout the pull-back.
  expect(mid.count).toBe(2);
  expect(mid.transform).not.toBe("none");
  expect(mid.transform).not.toBe("matrix(1, 0, 0, 1, 0, 0)");
  expect(mid.opacity).toBe(1);
  expect(mid.clue).toBeGreaterThan(0);
  expect(mid.clue).toBeLessThan(1);
  expect(mid.frame).toBe(0);
  expect(mid.border).toBe("0");
  const { width, height } = info.project.use.viewport!;
  await page.setViewportSize({ width: height, height: width });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.getAnimations().filter((a) => !(a instanceof CSSAnimation || a instanceof CSSTransition))
            .length,
      ),
    )
    .toBe(0);
  const stage = await box(page, "#card-stage");
  const card = await box(page, "#card");
  const ratio = await page.evaluate(() => {
    const frame = document.querySelector<HTMLImageElement>("#card .frame")!;
    return frame.naturalWidth / frame.naturalHeight;
  });
  expect(Math.abs(card.width - Math.min(stage.width, stage.height * ratio))).toBeLessThanOrEqual(1);
  expect(await page.locator("#card .full").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  // The frame stays hidden through the interrupted reveal and returns for the next clue.
  const frameOpacity = () => page.locator("#card .frame").evaluate((el) => getComputedStyle(el).opacity);
  expect(await frameOpacity()).toBe("0");
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#card .full")).toBeHidden();
  expect(await frameOpacity()).toBe("1");
});

test("a 141-character answer can be read in full inside the reserved field", async ({ page }, info) => {
  const longName =
    "Our Market Research Shows That Players Like Really Long Card Names So We Made this Card to Have the Absolute Longest Card Name Ever Elemental";
  expect(longName).toHaveLength(141);
  await page.route(PACK_GLOB, async (route) => {
    const pack = await (await route.fetch()).json();
    const card = pack.cards.find((c: { name: string }) => c.name === cardName);
    pack.cards = [{ ...card, name: longName }];
    await route.fulfill({ json: pack });
  });
  await ready(page);
  const before = await layout(page);
  await play(page, info.project.use.hasTouch);
  await page.locator("#ActionBtn").click();
  await expect(page.getByRole("status")).toHaveText(`Answer: ${longName}`);
  await finishAnimations(page);
  expect(await layout(page)).toEqual(before);
  // The field keeps its size; the answer can be scrolled within it to read every word.
  const display = page.locator("#guess-display");
  await expect(display.locator(".guess-text")).toHaveText(longName);
  const scroll = await display.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    const text = el.querySelector(".guess-text")!.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    return { overflow: getComputedStyle(el).overflowY, lastLineVisible: text.bottom <= view.bottom + 1 };
  });
  expect(scroll.overflow).toBe("auto");
  expect(scroll.lastLineVisible).toBe(true);
  // If it scrolls, keyboard users can reach it too.
  const fits = await display.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  if (!fits) await expect(display).toHaveAttribute("tabindex", "0");
});

test("desktop: every row is the card's width, evenly spaced, and the strip stays on screen", async ({
  page,
}, info) => {
  test.skip(!!info.project.use.hasTouch, "desktop layout");
  for (const viewport of [
    { width: 1366, height: 600 },
    { width: 1366, height: 640 },
    { width: 1440, height: 900 },
    { width: 2560, height: 1300 },
  ]) {
    await page.setViewportSize(viewport);
    await ready(page);
    await play(page, false);
    await page.keyboard.type("ai");
    await expect(page.locator("#suggestions .suggestion").first()).toBeVisible();
    const toolbar = await box(page, "#EditionBox");
    const stage = await box(page, "#card-stage");
    const timer = await box(page, ".timer");
    const guess = await box(page, ".guess-row");
    const strip = await box(page, "#suggestions");
    const panels = await box(page, ".info-panels");
    await expect(page.locator(".info-panels").getByRole("article")).toHaveCount(2);
    // The edition button, card, timer and guess row share both edges.
    for (const row of [toolbar, timer, guess, strip]) {
      expect(Math.abs(row.x - stage.x), JSON.stringify(viewport)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(row.right - stage.right), JSON.stringify(viewport)).toBeLessThanOrEqual(0.5);
    }
    // One gap between the rows.
    const gaps = [stage.y - toolbar.bottom, timer.y - stage.bottom, guess.y - timer.bottom];
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
    // The suggestion strip floats under the field, on screen, without covering the panels.
    expect(strip.y).toBeGreaterThan(guess.bottom);
    expect(strip.bottom).toBeLessThanOrEqual(viewport.height + 0.5);
    expect(strip.bottom).toBeLessThanOrEqual(panels.y);
    // No dead band: the panels start one strip's height below the field.
    expect(panels.y - guess.bottom).toBeLessThanOrEqual(64);
  }
});

test("text waits for its fonts, then shows in them; a font past the deadline commits to its fallback", async ({
  page,
}) => {
  // Fonts that arrive in time: text is hidden while they load, then drawn in them.
  let release!: (value?: unknown) => void;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/*.woff2", async (route) => {
    await hold;
    await route.fallback();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const title = page.locator(".title");
  await expect(page.locator("html")).toHaveClass(/fonts-wait/);
  await expect(title).toBeHidden();
  release();
  await expect(page.locator("html")).not.toHaveClass(/fonts-wait/);
  await expect(title).toBeVisible();
  expect(await page.locator("html").getAttribute("class")).not.toMatch(/font-fallback/);

  // Fonts that never arrive: after 3 s the text shows in the fallback stack, for good.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/*.woff2", () => {});
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(title).toBeHidden();
  await expect(title).toBeVisible({ timeout: 6000 });
  const classes = await page.locator("html").getAttribute("class");
  expect(classes).toMatch(/font-fallback-title/);
  expect(classes).toMatch(/font-fallback-text/);
  expect(await title.evaluate((el) => getComputedStyle(el).fontFamily)).not.toContain("Satans");
});
