import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type Page } from "@playwright/test";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const cardName = "Air Elemental";
/** The Limited Edition Alpha pack, served from a hashed URL. */
export const PACK_GLOB = "**/limited-edition-alpha-*.json";
/** Clue artwork requests (Scryfall art crops). */
export const ART_GLOB = "https://cards.scryfall.io/art_crop/**";

declare global {
  interface Window {
    quizLayoutShift?: number;
  }
}

/** Tag for tests that inject failures on purpose (exempt from the error checks). */
export const INJECTS_FAILURES = "@injects-failures";

export const test = base.extend({
  page: async ({ page, baseURL }, use, testInfo) => {
    // Every journey must run without console errors or failed requests to our own origin.
    const problems: string[] = [];
    const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
    page.on("response", (response) => {
      if (response.status() >= 400 && new URL(response.url()).origin === origin) {
        problems.push(`${response.status()} ${response.url()}`);
      }
    });
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(`console: ${message.text()}`);
    });
    page.on("pageerror", (error) => {
      throw error;
    });
    page.on("requestfailed", (request) => {
      if (request.resourceType() === "script" || request.resourceType() === "stylesheet") {
        throw new Error(`${request.url()} ${request.failure()?.errorText}`);
      }
    });
    await page.addInitScript(() => {
      if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) {
        window.quizLayoutShift = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) {
            if (!entry.hadRecentInput) window.quizLayoutShift = (window.quizLayoutShift ?? 0) + entry.value;
          }
        }).observe({ type: "layout-shift", buffered: true });
      }
    });
    // The game must never call the Scryfall API at runtime; image URIs come from the bundled data.
    await page.route("https://api.scryfall.com/**", (route) => {
      throw new Error(`Unexpected Scryfall API request ${route.request().url()}`);
    });
    // Use real edition metadata and a known card. Only the remote artwork is a fixture.
    await page.route(PACK_GLOB, async (route) => {
      const pack = await (await route.fetch()).json();
      pack.cards = pack.cards.filter((card: { name: string }) => card.name === cardName);
      await route.fulfill({ json: pack });
    });
    await page.route("https://cards.scryfall.io/**", (route) =>
      route.fulfill({
        path: route.request().url().includes("/art_crop/")
          ? path.join(root, "src/assets/banner-image.jpg")
          : path.join(root, "tests/fixtures/full-card.png"),
        headers: { "access-control-allow-origin": "*" },
      }),
    );
    await use(page);
    if (!testInfo.tags.includes(INJECTS_FAILURES)) expect(problems).toEqual([]);
  },
});

export { expect };

/** Measure stable geometry even for shifts immediately following player input. */
export async function layout(page: Page) {
  return page.evaluate(() => {
    const selectors = [
      ".toolbar",
      "#EditionBox",
      ".stage",
      ".timer",
      ".guess-row",
      "#ActionBtn",
      ".suggestions",
      "#guess-keyboard",
    ];
    // Positions within the game area, so scrolling it on a very short screen isn't a "shift".
    const gameScroll = document.querySelector(".game")?.scrollTop ?? 0;
    const rects = selectors.map((selector) => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`layout(): missing ${selector}`);
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y + (el.closest(".game") ? gameScroll : 0), width, height].map(Math.round);
    });
    const vv = window.visualViewport;
    return { rects, scroll: [scrollX, scrollY], viewport: [vv?.width, vv?.height] };
  });
}

/** @returns What the guess field holds (the input's value, in every mode). */
export function guessValue(page: Page) {
  return page.locator("#UserInput").inputValue();
}

/** The text the field shows: the guess, or the answer after a round. */
export function shownText(page: Page) {
  return page.locator("#guess-display .guess-text");
}

/** Jump any running reveal animation to its end. */
export async function finishAnimations(page: Page) {
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (!(a instanceof CSSAnimation)) a.finish();
  });
}

/** Where the spinner's dots and the frame's opening are, in screen pixels. */
interface SpinnerSample {
  dots: { x: number; y: number }[];
  /** Dot diameter on screen. */
  dot: number;
  opening: { left: number; right: number; top: number; bottom: number };
}

/**
 * Check the mana spinner against the opening actually drawn in the blank frame:
 * at several moments the five dots sit on one circle, 72° apart without overlapping, and the
 * circle's centre stays put, centred in the opening (within 1.5 px) and entirely inside it.
 */
export async function checkSpinner(page: Page) {
  const wheel = page.locator("#spinner");
  await expect(wheel).toBeVisible();
  const initial = await wheel.evaluate((el) => getComputedStyle(el).rotate);
  await expect.poll(() => wheel.evaluate((el) => getComputedStyle(el).rotate)).not.toBe(initial);
  const centres: { x: number; y: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const sample: SpinnerSample = await page.evaluate(() => {
      const frame = document.querySelector<HTMLImageElement>("#card .frame");
      const spinner = document.querySelector<HTMLElement>("#spinner");
      if (!frame || !spinner) throw new Error("missing frame or spinner");
      const width = frame.naturalWidth;
      const height = frame.naturalHeight;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2d context");
      ctx.drawImage(frame, 0, 0, width, height);
      const pixels = ctx.getImageData(0, 0, width, height).data;
      // The opening is the frame's one flat fill colour (#2b241d).
      const fill = [0x2b, 0x24, 0x1d];
      const isOpening = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        return fill.every((c, n) => Math.abs((pixels[i + n] ?? 0) - c) <= 4) && (pixels[i + 3] ?? 0) > 240;
      };
      const x = Math.floor(width / 2);
      const y = Math.floor(height / 3);
      let left = x;
      let right = x;
      let top = y;
      let bottom = y;
      while (left > 0 && isOpening(left - 1, y)) left--;
      while (right < width - 1 && isOpening(right + 1, y)) right++;
      while (top > 0 && isOpening(x, top - 1)) top--;
      while (bottom < height - 1 && isOpening(x, bottom + 1)) bottom++;
      // Screen pixels per frame pixel, and per layout pixel (the card may be zoomed on phones).
      const rect = frame.getBoundingClientRect();
      const scale = rect.width / width;
      const zoom = rect.width / frame.offsetWidth;
      const spans = [...spinner.querySelectorAll<HTMLElement>("span")];
      return {
        dots: spans.map((span) => {
          const r = span.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }),
        dot: (spans[0]?.offsetWidth ?? 0) * zoom,
        opening: {
          left: rect.x + left * scale,
          right: rect.x + (right + 1) * scale,
          top: rect.y + top * scale,
          bottom: rect.y + (bottom + 1) * scale,
        },
      };
    });
    expect(sample.dots).toHaveLength(5);
    const cx = sample.dots.reduce((sum, d) => sum + d.x, 0) / 5;
    const cy = sample.dots.reduce((sum, d) => sum + d.y, 0) / 5;
    centres.push({ x: cx, y: cy });
    const radius = Math.hypot((sample.dots[0]?.x ?? 0) - cx, (sample.dots[0]?.y ?? 0) - cy);
    const angles = sample.dots.map((d) => (Math.atan2(d.y - cy, d.x - cx) * 180) / Math.PI);
    sample.dots.forEach((d, n) => {
      expect(Math.abs(Math.hypot(d.x - cx, d.y - cy) - radius)).toBeLessThanOrEqual(0.5);
      const next = sample.dots[(n + 1) % 5] ?? d;
      // Neighbours on the wheel: 72° apart, and further apart than a dot is wide.
      const turn = ((((angles[(n + 1) % 5] ?? 0) - (angles[n] ?? 0)) % 360) + 360) % 360;
      expect(Math.abs(turn - 72)).toBeLessThanOrEqual(1);
      expect(Math.hypot(next.x - d.x, next.y - d.y)).toBeGreaterThan(sample.dot);
    });
    const { opening: o } = sample;
    expect(Math.abs(cx - (o.left + o.right) / 2)).toBeLessThan(1.5);
    expect(Math.abs(cy - (o.top + o.bottom) / 2)).toBeLessThan(1.5);
    const outer = radius + sample.dot / 2;
    expect(
      Math.min(cx - outer - o.left, o.right - cx - outer, cy - outer - o.top, o.bottom - cy - outer),
    ).toBeGreaterThan(0);
    await page.waitForTimeout(120);
  }
  // The ring turns about a fixed centre (within a pixel of rasterisation jitter).
  for (const c of centres) {
    expect(Math.abs(c.x - (centres[0]?.x ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs(c.y - (centres[0]?.y ?? 0))).toBeLessThanOrEqual(1);
  }
}

/**
 * Choose an edition with the picker, by touch on touch layouts.
 * @param page - The page.
 * @param name - Edition name.
 */
export async function chooseEdition(page: Page, name: string) {
  const touch = await page.evaluate(() => document.documentElement.classList.contains("touch-layout"));
  await page.locator("#EditionBox")[touch ? "tap" : "click"]();
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const option = page.getByRole("option", { name: new RegExp(`^${escaped}( \\(\\d{4}\\))?$`) });
  await option[touch ? "tap" : "click"]();
  await expect(page.locator("#edition-dialog")).toBeHidden();
}

/** Load the page and select the fixture edition. */
export async function ready(page: Page) {
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  await chooseEdition(page, "Limited Edition Alpha");
  await expect(play).toBeEnabled();
  // Text is held back until the fonts load; wait for it to show.
  await expect(page.locator("html")).not.toHaveClass(/fonts-wait/);
}
