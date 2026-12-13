import { defineConfig } from "@playwright/test";

/** One emulated screen in the test matrix. */
interface Size {
  name: string;
  width: number;
  height: number;
  dpr: number;
  /** Emulate a phone or tablet: touch events, coarse pointer, no scrollbar. */
  mobile: boolean;
}

const sizes: Size[] = [
  { name: "short-phone", width: 320, height: 480, dpr: 2, mobile: true },
  { name: "small-phone", width: 320, height: 568, dpr: 2, mobile: true },
  { name: "iphone-se", width: 375, height: 667, dpr: 2, mobile: true },
  { name: "android", width: 360, height: 740, dpr: 3, mobile: true },
  { name: "iphone", width: 393, height: 852, dpr: 3, mobile: true },
  { name: "pixel8", width: 412, height: 915, dpr: 2.625, mobile: true },
  { name: "pixel8-chrome", width: 412, height: 800, dpr: 2.625, mobile: true },
  { name: "phone-landscape-small", width: 667, height: 375, dpr: 2, mobile: true },
  { name: "phone-landscape", width: 852, height: 393, dpr: 3, mobile: true },
  { name: "ipad", width: 820, height: 1180, dpr: 2, mobile: true },
  { name: "ipad-landscape", width: 1180, height: 820, dpr: 2, mobile: true },
  { name: "laptop", width: 1280, height: 720, dpr: 1, mobile: false },
  { name: "desktop", width: 1920, height: 1080, dpr: 1, mobile: false },
  { name: "4k", width: 3840, height: 2160, dpr: 1, mobile: false },
];

const engines = ["chromium", "firefox", "webkit"] as const;

const port = 8267;

/** Specs run on every screen size. */
const everywhere = ["**/guess-keyboard.spec.ts", "**/layout.spec.ts", "**/edition-picker.spec.ts"];

export default defineConfig({
  testDir: "tests/e2e",
  workers: 4,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `pnpm run build && pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    timeout: 180_000,
    reuseExistingServer: false,
  },
  projects: engines.flatMap((browserName) =>
    sizes.map((s) => ({
      name: `${browserName}-${s.name}`,
      metadata: { size: s.name },
      // The round journey, layout and picker checks run everywhere; the detailed specs at
      // iPhone size; hardware-keyboard robustness on desktop; axe on a phone, a tablet and desktop.
      testMatch:
        s.name === "iphone"
          ? "**/*.spec.ts"
          : [
              ...everywhere,
              ...(s.name === "desktop" ? ["**/robustness.spec.ts", "**/a11y.spec.ts"] : []),
              ...(s.name === "ipad" ? ["**/a11y.spec.ts"] : []),
            ],
      use: {
        browserName,
        viewport: { width: s.width, height: s.height },
        deviceScaleFactor: s.dpr,
        hasTouch: s.mobile,
        isMobile: s.mobile,
      },
    })),
  ),
});
