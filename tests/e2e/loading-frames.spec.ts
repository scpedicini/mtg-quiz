import { ART_GLOB, checkSpinner, chooseEdition, expect, ready, test } from "./support/quiz";

test("the loading wheel stays in each blank frame’s white opening through rotation", async ({ page }) => {
  await ready(page);
  const action = page.locator("#ActionBtn");
  await expect(page.locator("#edition-list [role=option]", { hasText: "Mystery Booster" })).toHaveCount(0);
  for (const edition of ["Lorwyn", "Kaladesh", "War of the Spark"]) {
    await chooseEdition(page, edition);
    await expect(action).toHaveText("Play");
    await expect(action).toBeEnabled();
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
    await action.tap();
    try {
      await checkSpinner(page);
      await page.setViewportSize({ width: 667, height: 375 });
      await checkSpinner(page);
    } finally {
      release();
    }
    await expect(action).toHaveText("Give Up");
    await expect(action).toBeEnabled();
    await expect(page.locator("#spinner")).toBeHidden();
    await action.tap();
    await page.setViewportSize({ width: 393, height: 852 });
  }
});
