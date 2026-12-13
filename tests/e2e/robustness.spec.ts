import type { Page } from "@playwright/test";
import {
  ART_GLOB,
  cardName,
  chooseEdition,
  expect,
  INJECTS_FAILURES,
  PACK_GLOB,
  ready,
  test,
} from "./support/quiz";

/** Fake the page being hidden or shown, as a tab switch or app switch would. */
function setHidden(page: Page, hidden: boolean) {
  return page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("a failed edition download offers a retry that recovers", { tag: INJECTS_FAILURES }, async ({
  page,
}) => {
  await ready(page);
  const action = page.locator("#ActionBtn");
  let fail = true;
  // Registered after the fixture's pack route, so it runs first.
  await page.route("**/alpha-*.json", async (route) => {
    if (fail) await route.fulfill({ status: 500, body: "" });
    else await route.fallback();
  });
  await chooseEdition(page, "Limited Edition Beta");
  await expect(action).toHaveText("Play");
  await expect(action).toBeEnabled();
  await chooseEdition(page, "Limited Edition Alpha");
  await expect(action).toHaveText("Play");
  await expect(action).toBeEnabled();
  await page.unroute("**/alpha-*.json");
  await page.route("**/limited-edition-beta-*.json", (route) => route.fulfill({ status: 500, body: "" }));
  await chooseEdition(page, "Limited Edition Beta");
  await expect(action).toHaveText("Retry");
  await expect(page.getByRole("status")).toContainText("Couldn’t load this edition");
  await expect(page.locator("#EditionBox")).toBeEnabled();
  fail = false;
  await page.unroute("**/limited-edition-beta-*.json");
  await action.click();
  await expect(action).toHaveText("Play");
  await expect(action).toBeEnabled();
});

test("a slow edition that finishes late doesn't replace the newer choice", async ({ page }) => {
  await ready(page);
  let release!: (value?: unknown) => void;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/limited-edition-beta-*.json", async (route) => {
    await hold;
    await route.fallback();
  });
  await chooseEdition(page, "Limited Edition Beta");
  // While Beta is still loading, the player switches back to Alpha.
  await expect(page.locator("#ActionBtn")).toBeDisabled();
  await chooseEdition(page, "Limited Edition Alpha");
  await expect(page.locator("#ActionBtn")).toHaveText("Play");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  release();
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.keyboard.type(cardName);
  await expect(page.getByRole("status")).toHaveText(`Correct! ${cardName}`);
});

test("an unavailable reveal image still shows the answer and the next round", {
  tag: INJECTS_FAILURES,
}, async ({ page }) => {
  await ready(page);
  await page.route("https://cards.scryfall.io/large/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.locator("#ActionBtn").click();
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
  await expect(page.locator("#guess-display .guess-text")).toHaveText(cardName);
  await expect(page.locator("#ActionBtn")).toHaveText("Next Card");
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
});

test("the round clock stops while the page is hidden", async ({ page }) => {
  await page.clock.install();
  await ready(page);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(3000);
  await setHidden(page, true);
  await page.clock.runFor(60_000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await setHidden(page, false);
  await page.clock.runFor(8000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(1500);
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
});

test("the game loads the edition pack from a hashed file and makes no Scryfall API calls", async ({
  page,
}) => {
  const packs: string[] = [];
  page.on("request", (r) => {
    if (/\.json$/.test(new URL(r.url()).pathname)) packs.push(r.url());
  });
  await ready(page);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  expect(packs.some((u) => /limited-edition-alpha-[\w-]+\.json$/.test(u))).toBe(true);
});

test("a page hidden while the artwork loads starts the round paused", async ({ page }) => {
  await page.clock.install();
  await ready(page);
  let release!: (value?: unknown) => void;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(ART_GLOB, async (route) => {
    await hold;
    await route.fallback();
  });
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toBeDisabled();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await setHidden(page, true);
  release();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(60_000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await setHidden(page, false);
  await page.clock.runFor(11_000);
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await page.clock.runFor(1500);
  await expect(page.getByRole("status")).toHaveText(`Answer: ${cardName}`);
});

/**
 * Serve Limited Edition Alpha as only the named cards, in order. With `Math.random` pinned
 * near 1 the shuffle leaves the order alone and the last card is dealt first.
 */
async function dealFrom(page: Page, cards: (string | { from: string; name: string; layout: string })[]) {
  await page.addInitScript(() => {
    Math.random = () => 0.999;
  });
  await page.route(PACK_GLOB, async (route) => {
    const pack = await (await route.fetch()).json();
    const byName = (name: string) => pack.cards.find((c: { name: string }) => c.name === name);
    pack.cards = cards.map((c) => (typeof c === "string" ? byName(c) : { ...byName(c.from), ...c }));
    await route.fulfill({ json: pack });
  });
}

test("Tab completes once, then moves on instead of trapping focus", async ({ page, browserName }, info) => {
  test.skip(!info.project.name.endsWith("-desktop"), "hardware keyboard behaviour");
  await dealFrom(page, ["Island", "Island Sanctuary", cardName]);
  await ready(page);
  await page.locator("#ActionBtn").click();
  const input = page.locator("#UserInput");
  await expect(input).toBeFocused();
  await input.pressSequentially("isl");
  await expect(page.locator("#suggestions button")).toHaveCount(2);
  await page.keyboard.press("Tab");
  await expect(input).toHaveValue("Island");
  await expect(input).toBeFocused();
  // "Island" is still the top suggestion (above "Island Sanctuary"), so Tab must not stick.
  // Safari's Tab skips buttons unless Full Keyboard Access is on; Option+Tab reaches them.
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(page.locator("#ActionBtn")).toBeFocused();
  await expect(input).toHaveValue("Island");
});

test("suggestions never offer a back face that wouldn't score", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-desktop"), "hardware keyboard behaviour");
  const name = `${cardName} // Aerial Form`;
  await dealFrom(page, [{ from: cardName, name, layout: "transform" }]);
  await ready(page);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  const input = page.locator("#UserInput");
  await input.pressSequentially("aerial");
  await expect(page.locator("#suggestions button")).toHaveCount(0);
  await input.fill("air el");
  await expect(page.locator("#suggestions button")).toHaveText([cardName]);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("status")).toHaveText(`Correct! ${name}`);
});

test("a swipe across the suggestion strip doesn't pick a name; a tap does", async ({ page }, info) => {
  test.skip(!info.project.name.endsWith("-iphone"), "touch behaviour");
  await ready(page);
  await page.getByRole("button", { name: "Play", exact: true }).tap();
  const keyboard = page.getByRole("group", { name: "Card name keyboard" });
  for (const letter of ["A", "I"]) await keyboard.getByRole("button", { name: letter, exact: true }).tap();
  const chip = page.locator("#suggestions button", { hasText: cardName });
  await expect(chip).toBeVisible();
  // A swipe: the finger lands on the chip, moves, and the browser cancels the press (no click).
  await chip.dispatchEvent("pointerdown", { pointerType: "touch", pointerId: 7, button: 0, isPrimary: true });
  await chip.dispatchEvent("pointermove", { pointerType: "touch", pointerId: 7, isPrimary: true });
  await chip.dispatchEvent("pointercancel", { pointerType: "touch", pointerId: 7, isPrimary: true });
  await expect(page.locator("#UserInput")).toHaveValue("ai");
  await chip.tap();
  await expect(page.getByRole("status")).toHaveText(`Correct! ${cardName}`);
});

test("a failed frame stops the pack download it was waiting with", { tag: INJECTS_FAILURES }, async ({
  page,
}) => {
  let packAborted = false;
  // Commander Legends uses the LargeCard frame. Route before loading, so the random starting
  // edition can't put that frame in the image cache first.
  await page.route("**/commander-legends-*.json", () => {
    // Never answered: the pack stays in flight until the page aborts it.
  });
  await page.route("**/LargeCard-*.svg", (route) => route.fulfill({ status: 404, body: "" }));
  page.on("requestfailed", (request) => {
    if (/commander-legends-[\w-]+\.json$/.test(request.url())) packAborted = true;
  });
  await page.goto("/");
  // The random starting edition may itself use the failing frame and land on Retry.
  await expect(page.locator("#ActionBtn")).toHaveText(/^(Play|Retry)$/);
  await chooseEdition(page, "Limited Edition Alpha");
  await expect(page.locator("#ActionBtn")).toHaveText("Play");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  packAborted = false;
  await chooseEdition(page, "Commander Legends");
  await expect(page.locator("#ActionBtn")).toHaveText("Retry");
  await expect.poll(() => packAborted).toBe(true);
});

test("each image is downloaded once: the decoded copy is the one shown", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith("https://cards.scryfall.io/")) requests.push(r.url());
  });
  await ready(page);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#ActionBtn")).toHaveText("Give Up");
  await expect(page.locator("#ActionBtn")).toBeEnabled();
  await expect(page.locator("#card .art")).toBeVisible();
  expect(
    await page.locator("#card .art").evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await page.locator("#ActionBtn").click();
  await expect(page.locator("#card .full")).toBeVisible();
  expect(requests.filter((u) => u.includes("/art_crop/"))).toHaveLength(1);
  expect(requests.filter((u) => u.includes("/large/"))).toHaveLength(1);
});

test("Next Card reuses the decoded clue and Give Up reveals only one card border", async ({ page }) => {
  await dealFrom(page, ["Black Lotus", "Island", cardName]);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/art_crop/")) requests.push(r.url());
  });
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      if (this.closest("#card-stage")) {
        a.pause();
        a.currentTime = 80;
      }
      return a;
    };
  });
  await ready(page);
  const action = page.locator("#ActionBtn");
  await action.click();
  await expect.poll(() => requests.length).toBe(2);
  await action.click();
  await expect(page.locator(".full")).toBeVisible();
  await action.click();
  await expect(page.locator(".full")).toBeHidden();
  await expect(page.locator(".art")).toHaveAttribute("src", requests[1]!);
  await expect.poll(() => requests.length).toBe(3);
  expect(new Set(requests).size).toBe(3);
  await action.click();
  await expect(page.getByRole("status")).toHaveText("Answer: Island");
  await expect(page.locator(".full")).toBeVisible();
  const phase = await page.locator("#card-stage").evaluate((stage) => {
    const full = stage.querySelector(".full")!;
    const frame = stage.querySelector(".frame")!;
    return {
      zoom: getComputedStyle(stage.querySelector("#card")!).transform !== "none",
      delta: Math.abs(full.getBoundingClientRect().width - frame.getBoundingClientRect().width),
      opacity: Number(getComputedStyle(full).opacity),
      backing: Number(getComputedStyle(frame).opacity),
      rim: getComputedStyle(stage, "::after").opacity,
    };
  });
  expect(phase.delta).toBeLessThan(0.1);
  expect(phase.rim).toBe("0");
  if (phase.zoom) {
    expect(phase.opacity).toBe(1);
    expect(phase.backing).toBe(0);
  } else {
    expect(phase.opacity).toBeGreaterThan(0);
    expect(phase.opacity).toBeLessThan(1);
    expect(phase.backing).toBe(1);
  }
});

test("the accuracy panel restores the rank and resets only after confirmation", async ({ page }, info) => {
  await ready(page);
  const header = page.locator("#ranking-header");
  await expect(header).toHaveText("Your Rank");
  await page.evaluate(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 3, correct: 2 })),
  );
  await ready(page);
  await expect(header).toHaveText("Your Rank");
  await expect(page.locator("#ranking-desc")).toHaveText("Play 5 more rounds to earn your first rank.");
  await page.evaluate(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 7, correct: 7 })),
  );
  await ready(page);
  await expect(header).toHaveText("Your Rank");
  await expect(page.locator("#ranking-desc")).toHaveText("Play 1 more round to earn your first rank.");
  const action = page.locator("#ActionBtn");
  await action.click();
  await expect(action).toBeEnabled();
  await page.keyboard.type(cardName);
  await expect(page.locator("#ranking-position")).toHaveText("Planeswalker");
  const result = page.getByRole("dialog", { name: "Your Rank Planeswalker" });
  await expect(result).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(result).toBeHidden();
  await expect(action).toBeFocused();
  await page.reload();
  await expect(page.locator("#rank-dialog")).toBeHidden();
  if (info.project.use.hasTouch) await page.locator("#info-btn").tap();
  await expect(header).toContainText("8 of 8 correct");
  await expect(page.locator("#ranking-position")).toHaveText("Planeswalker");
  const reset = page.getByRole("button", { name: "Reset score" });
  page.once("dialog", (d) => d.dismiss());
  await reset.click();
  await expect(reset).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await reset.click();
  await expect(reset).toBeHidden();
  await expect(header).toHaveText("Your Rank");
  await page.reload();
  await expect(page.locator("#ranking-position")).toHaveText("Unknown");
});

test("Play Again starts a fresh run and Play Forever keeps scoring without another reveal", async ({
  page,
}, info) => {
  await ready(page);
  await page.evaluate(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 7, correct: 6 })),
  );
  const press = info.project.use.hasTouch ? "tap" : "click";
  const action = page.locator("#ActionBtn");
  const result = page.locator("#rank-dialog");
  await action[press]();
  await expect(action).toBeEnabled();
  await action[press]();
  await expect(result.locator("#earned-rank")).toHaveText("Akroma");
  await expect(result.locator("#earned-accuracy")).toHaveText("75%");
  await result.getByRole("button", { name: "Play Again" })[press]();
  await expect(result).toBeHidden();
  await expect(page.locator("#ranking-position")).toHaveText("Unknown");
  expect(await page.evaluate(() => localStorage.getItem("mtg-quiz:score:v1"))).toBeNull();
  for (let round = 1; round <= 8; round++) {
    await expect(action).toHaveText("Give Up");
    await expect(action).toBeEnabled();
    await action[press]();
    if (round < 8) {
      await expect(result).toBeHidden();
      await action[press]();
    }
  }
  await expect(result.locator("#earned-tally")).toHaveText("0 of 8 correct");
  await result.getByRole("button", { name: "Play Forever" })[press]();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  await page.keyboard.type(cardName);
  await expect(page.locator("#ranking-header")).toContainText("1 of 9 correct");
  await expect(result).toBeHidden();
  await ready(page);
  await expect(page.locator("#ranking-header")).toContainText("1 of 9 correct");
  await expect(result).toBeHidden();
});

test("the decoded frame determines the clue window when its size differs from the manifest", async ({
  page,
}) => {
  await page.route("**/BlankCard-Smaller-*.svg", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="229" height="320"><rect width="229" height="320" fill="black"/></svg>',
    }),
  );
  await ready(page);
  await page.locator("#ActionBtn").click();
  await expect(page.locator(".art")).toBeVisible();
  const ratio = await page.locator("#card").evaluate((card) => {
    const box = card.getBoundingClientRect();
    const art = card.querySelector(".art")!.getBoundingClientRect();
    return { card: box.width / box.height, art: art.width / box.width };
  });
  expect(ratio.card).toBeCloseTo(229 / 320, 3);
  expect(ratio.art).toBeCloseTo(169 / 229, 3);
});

for (const width of [320, 480]) {
  test.describe(`At ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("the title reserves its final height at 200% text while fonts load", async ({ page }, info) => {
      test.skip(!info.project.use.hasTouch, "touch layout");
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.fontSize = "32px";
        });
      });
      let release!: () => void;
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/*.woff2", async (route) => {
        await hold;
        await route.continue();
      });
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveClass(/fonts-wait/);
      const height = () => page.locator(".banner").evaluate((el) => el.getBoundingClientRect().height);
      const before = await height();
      release();
      await expect(page.locator(".title")).toBeVisible();
      await expect(page.locator("html")).not.toHaveClass(/font-fallback-title/);
      expect(await height()).toBeCloseTo(before, 0);
    });
  });
}
