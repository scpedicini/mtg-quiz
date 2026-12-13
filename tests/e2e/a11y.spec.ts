import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, ready, test } from "./support/quiz";

/**
 * Run axe on the page as it is now and fail on any violation.
 * @param page - The page.
 * @param state - Name of the state, for the failure message.
 */
async function check(page: Page, state: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect(summary, `axe violations while ${state}`).toEqual([]);
}

test("the rank reveal is accessible", async ({ page }, info) => {
  await ready(page);
  await page.evaluate(() =>
    localStorage.setItem("mtg-quiz:score:v1", JSON.stringify({ answered: 7, correct: 5 })),
  );
  const action = page.locator("#ActionBtn");
  const press = info.project.use.hasTouch ? "tap" : "click";
  await action[press]();
  await expect(action).toBeEnabled();
  await action[press]();
  const result = page.getByRole("dialog", { name: "Your Rank Prodigal Sorcerer" });
  await expect(result).toBeVisible();
  await result.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  await check(page, "rank reveal");
});

test("no axe violations in any game state", async ({ page }, info) => {
  const press = info.project.use.hasTouch ? "tap" : "click";
  await ready(page);
  await check(page, "ready");

  const action = page.locator("#ActionBtn");
  await action[press]();
  await expect(action).toHaveText("Give Up");
  await expect(action).toBeEnabled();
  await check(page, "guessing");

  await page.locator("#EditionBox")[press]();
  await expect(page.locator("#edition-dialog")).toBeVisible();
  // Let the sheet finish sliding in: axe measures contrast through its opacity.
  await page
    .locator("#edition-dialog")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await check(page, "the picker is open");
  await page.keyboard.press("Escape");
  await expect(page.locator("#edition-dialog")).toBeHidden();

  await action[press]();
  await expect(page.getByRole("status")).toHaveText(/^Answer: /);
  // The full card arrives after the answer; check once its reveal has finished.
  await expect(page.locator("#card .full")).toBeVisible();
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSAnimation)) a.finish();
  });
  await check(page, "revealed");

  if (await page.locator("#info-btn").isVisible()) {
    await page.locator("#info-btn")[press]();
    await expect(page.locator("#info-dialog")).toBeVisible();
    await check(page, "the info dialog is open");
  }
});
