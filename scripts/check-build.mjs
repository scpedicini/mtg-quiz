import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.env.BUILD_DIR || "dist";
const site = new URL(process.env.SITE_URL || "https://mtg-quiz.specr.net");
const html = readFileSync(join(root, "index.html"), "utf8");
const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) =>
  statSync(join(root, f)).isFile(),
);
const assets = files.filter((file) => file.startsWith("assets/"));
const editions = JSON.parse(readFileSync("src/data/editions.json", "utf8")).filter((e) => e.playable);
const packs = assets.filter((file) => file.endsWith(".json"));
const byId = new Map(
  packs.map((file) => [file.slice("assets/".length).replace(/-[\w-]{8}\.json$/, ""), file]),
);
assert.equal(packs.length, editions.length, "Missing or extra card packs");
for (const edition of editions) {
  const pack = byId.get(edition.id);
  assert(pack, `Missing pack for ${edition.id}`);
  const data = JSON.parse(readFileSync(join(root, pack), "utf8"));
  assert.equal(data.edition, edition.name);
  assert.equal(data.cards.length, edition.cardCount);
}
const expected = new Set([
  "index.html",
  "favicon.svg",
  "favicon.ico",
  "apple-touch-icon.png",
  "favicon-192x192.png",
  "mtg-quiz-1200x600.jpg",
  "mtg-quiz-1200x630.jpg",
  "fonts/OFL-Cinzel.txt",
  "fonts/OFL-Crimson-Pro.txt",
]);
for (const file of expected) assert(files.includes(file), `Missing static file: ${file}`);
for (const file of files) {
  if (file.startsWith("assets/"))
    assert.match(file, /^assets\/[^/]+-[\w-]{8}\.(?:avif|webp|jpg|svg|woff2|json|css|js)$/);
  else assert(expected.has(file), `Unexpected file: ${file}`);
}
assert(html.includes(`rel="canonical" href="${site.href}"`));
const links = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
  .map((m) => new URL(m[1], site))
  .filter((u) => u.origin === site.origin && u.pathname !== "/");
assert(links.some((u) => u.pathname.endsWith(".js")) && links.some((u) => u.pathname.endsWith(".css")));
for (const link of links) assert(files.includes(link.pathname.slice(1)), `Missing file: ${link.pathname}`);
for (const [property, height] of [
  ["og:image", 630],
  ["twitter:image", 600],
]) {
  const name = `mtg-quiz-1200x${height}.jpg`;
  assert(html.includes(`"${property}" content="${site.href}${name}"`));
  assert(files.includes(name) && statSync(join(root, name)).size < 5_000_000);
}
console.log(`Checked ${files.length} files including ${packs.length} editions and both social previews.`);
