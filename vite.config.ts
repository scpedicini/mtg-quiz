import { defineConfig, type Plugin, searchForWorkspaceRoot } from "vite";

/**
 * Card packs are imported with `?url` so each edition downloads on demand from a hashed URL.
 * Vite copies such assets verbatim; strip their whitespace in the build.
 * @returns A build-only plugin that minifies emitted `.json` assets.
 */
function minifyJsonAssets(): Plugin {
  return {
    name: "minify-json-assets",
    apply: "build",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === "asset" && file.fileName.endsWith(".json")) {
          const text = typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
          file.source = JSON.stringify(JSON.parse(text));
        }
      }
    },
  };
}

export default defineConfig({
  // Keep local previews and staged releases portable.
  base: "./",
  plugins: [minifyJsonAssets()],
  server: {
    port: 8266,
    strictPort: true,
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd())],
      // Vite's defaults plus local-only folders that must never be reachable from a phone on the LAN.
      deny: [
        ".env",
        ".env.*",
        ".npmrc",
        ".yarnrc.yml",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        "**/.git/**",
        "**/private/**",
        "**/scraper/**",
        "**/tmp/**",
        "**/unused/**",
      ],
    },
  },
  preview: { port: 8267, strictPort: true },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    // Card packs, frames and set icons stay separate cacheable files (each is fetched only
    // when needed), never inlined into the script as data: URLs.
    assetsInlineLimit: (file) =>
      file.endsWith(".json") || /[\\/](frames|set-icons)[\\/]/.test(file) ? false : undefined,
  },
});
