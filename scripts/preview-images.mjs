import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

// Render from the game's own assets. No remote requests or system fonts.
async function data(file, mime) {
  return `data:${mime};base64,${(await readFile(file)).toString("base64")}`;
}
const banner = await data("src/assets/banner-image.jpg", "image/jpeg");
const icon = await data("public/favicon.svg", "image/svg+xml");
const title = await data("src/assets/satans.woff2", "font/woff2");
const label = await data("src/assets/fonts/cinzel-latin-700-normal.woff2", "font/woff2");
const text = await data("src/assets/fonts/crimson-pro-latin-400-normal.woff2", "font/woff2");
await mkdir("tmp", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const size of [180, 192, 256]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>body{margin:0;background:${size === 180 ? "#10162a" : "transparent"}}img{width:100%;display:block}</style><img src="${icon}">`,
    );
    await page.screenshot({
      path:
        size === 256
          ? "tmp/icon-256.png"
          : size === 180
            ? "public/apple-touch-icon.png"
            : "public/favicon-192x192.png",
      omitBackground: true,
    });
  }
  execFileSync("magick", [
    "tmp/icon-256.png",
    "-define",
    "icon:auto-resize=256,64,48,32,16",
    "public/favicon.ico",
  ]);
  for (const height of [630, 600]) {
    await page.setViewportSize({ width: 1200, height });
    await page.setContent(`<style>
      @font-face{font-family:Title;src:url(${title})}
      @font-face{font-family:Label;src:url(${label})}
      @font-face{font-family:Text;src:url(${text})}
      body{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;
        background:radial-gradient(ellipse at center,#101a32e8 5%,#10182be0 43%,#0c102060),url(${banner}) center/cover;
        color:#fff9e9;text-shadow:0 3px 10px #050714}
      img{width:108px;filter:drop-shadow(0 4px 10px #0c1020)}
      header{display:flex;align-items:center;gap:24px;font:34px Label;letter-spacing:6px;color:#ffdb8e;margin:26px 0 8px}
      header:before,header:after{content:'';width:130px;height:2px;background:linear-gradient(90deg,transparent,#e8b95d)}
      header:after{transform:rotate(180deg)}
      h1{font:108px/1.2 Title;margin:0}
      p{font:39px Text;margin:22px 0 0}
    </style><img src="${icon}"><header>MTG Quiz</header><h1>Name That Card!</h1><p>How well do you know your Mana Flare from your Mana Clash?</p>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `public/mtg-quiz-1200x${height}.jpg`, quality: 91 });
  }
} finally {
  await browser.close();
}
