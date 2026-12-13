/**
 * Enrich the card data from Scryfall: image URIs, layouts, set metadata and set icons.
 * Manual and online; never part of `pnpm build`.
 *
 * - Cards are looked up in batches of 75 through /cards/collection (about 400 requests for all
 *   playable editions), 550 ms apart (Scryfall limits /cards/collection to 2 requests per second),
 *   with responses cached in tmp/scryfall-cache/ so a re-run is cheap.
 * - Image URIs are kept exactly as Scryfall returns them; nothing is hand-built.
 * - Results are staged in tmp/ (same filesystem as src/), validated, then swapped in with renames.
 *   If any swap fails, the ones already done are rolled back, so src/data is old or new, never mixed.
 *
 * Usage: node scripts/update-data.ts [--refresh]   (--refresh ignores the cache)
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { validatePack } from "../src/data/validate.ts";
import type { Card, CardPack, Edition } from "../src/types.ts";

const root = path.resolve(import.meta.dirname, "..");
const dataDir = path.join(root, "src/data");
const iconDir = path.join(root, "src/assets/set-icons");
const cacheDir = path.join(root, "tmp/scryfall-cache");
const refresh = process.argv.includes("--refresh");

// Scryfall asks API clients to identify themselves. /cards/collection allows 2 requests per second.
const headers = { "User-Agent": "MTGQuiz-data-update/2.0", Accept: "application/json;q=0.9,*/*;q=0.8" };
const DELAY_MS = 550;

interface ScryfallImages {
  art_crop?: string;
  large?: string;
}
interface ScryfallCard {
  id: string;
  name: string;
  set: string;
  layout: string;
  image_uris?: ScryfallImages;
  card_faces?: { image_uris?: ScryfallImages }[];
}
interface ScryfallSet {
  code: string;
  name: string;
  released_at?: string;
  set_type: string;
  icon_svg_uri: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Read a Retry-After header.
 * @param value - Header value: delay in seconds, or an HTTP date.
 * @returns Delay in milliseconds (0 when absent or unparseable).
 */
function retryAfterMs(value: string | null): number {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
}

let lastRequest = 0;

/** Fetch JSON from Scryfall politely, retrying on 429/5xx, with an on-disk cache. */
async function scryfall<T>(url: string, body?: unknown): Promise<T> {
  const key = createHash("sha1")
    .update(url + JSON.stringify(body ?? null))
    .digest("hex");
  const cached = path.join(cacheDir, `${key}.json`);
  if (!refresh && existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8")) as T;
  for (let attempt = 1; ; attempt++) {
    const wait = lastRequest + DELAY_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    const init: RequestInit = { headers: { ...headers } };
    if (body !== undefined) {
      init.method = "POST";
      init.body = JSON.stringify(body);
      init.headers = { ...headers, "Content-Type": "application/json" };
    }
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    if (res.ok) {
      const json = (await res.json()) as T;
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cached, JSON.stringify(json));
      return json;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      // Repeated 429s can get a client blocked, so back off hard: at least a full minute.
      // Whatever the status, never retry sooner than the server's Retry-After.
      const local = res.status === 429 ? 60_000 : 2000 * attempt;
      const backoff = Math.max(local, retryAfterMs(res.headers.get("retry-after")));
      console.warn(`  ${res.status}; waiting ${Math.round(backoff / 1000)} s`);
      await sleep(backoff);
      continue;
    }
    throw new Error(`${res.status} ${res.statusText} for ${url}`);
  }
}

/** Pick the images Scryfall shows for the card: top-level, else the front face. */
function imagesOf(card: ScryfallCard): ScryfallImages | undefined {
  return card.image_uris ?? card.card_faces?.[0]?.image_uris;
}

/**
 * Move staged files over their targets with renames, keeping backups until every move succeeds.
 * On failure, restores every target already replaced and rethrows.
 * @param staging - Staging directory (on the same filesystem as the targets).
 * @param moves - [name inside staging, target path] pairs.
 */
function swapIn(staging: string, moves: [string, string][]) {
  const backups = path.join(staging, "backup");
  mkdirSync(backups);
  /** Each target touched so far: how its original was kept, and whether the new copy is in. */
  const touched: { target: string; backup: string; kept: "copy" | "moved" | "none"; installed: boolean }[] =
    [];
  try {
    moves.forEach(([name, target], i) => {
      const backup = path.join(backups, String(i));
      // A file is replaced in one atomic rename (the backup is a copy). A directory can't be
      // renamed over, so it is moved aside first; that leaves a sub-millisecond gap.
      const kept = !existsSync(target) ? "none" : statSync(target).isFile() ? "copy" : "moved";
      if (kept === "copy") copyFileSync(target, backup);
      else if (kept === "moved") renameSync(target, backup);
      const entry: (typeof touched)[number] = { target, backup, kept, installed: false };
      touched.push(entry);
      renameSync(path.join(staging, name), target);
      entry.installed = true;
    });
  } catch (error) {
    const failures: string[] = [];
    for (const { target, backup, kept, installed } of touched.reverse()) {
      try {
        if (kept === "copy") {
          // The original is untouched unless the new file went in; rename the copy back over it.
          if (installed) renameSync(backup, target);
        } else {
          if (installed) rmSync(target, { recursive: true, force: true });
          if (kept === "moved") renameSync(backup, target);
        }
      } catch (rollbackError) {
        failures.push(`${target}: ${(rollbackError as Error).message}`);
      }
    }
    console.error(
      failures.length
        ? `Swap failed and rollback was incomplete:\n${failures.join("\n")}\nBackups are in ${backups}; or run: git checkout src/data src/assets/set-icons`
        : `Swap failed; src/data restored. Staging kept at ${staging}`,
    );
    throw error;
  }
}

async function main() {
  const editions = JSON.parse(readFileSync(path.join(dataDir, "editions.json"), "utf8")) as Edition[];
  const playable = editions.filter((e) => e.playable);
  const packs = new Map<string, CardPack>();
  for (const e of playable) {
    packs.set(
      e.id,
      JSON.parse(readFileSync(path.join(dataDir, "cards", `${e.id}.json`), "utf8")) as CardPack,
    );
  }

  const ids = [...new Set([...packs.values()].flatMap((p) => p.cards.map((c) => c.scryfallId)))];
  console.log(`Looking up ${ids.length} cards in ${Math.ceil(ids.length / 75)} batches…`);
  const found = new Map<string, ScryfallCard>();
  const notFound: string[] = [];
  for (let i = 0; i < ids.length; i += 75) {
    const batch = ids.slice(i, i + 75);
    const res = await scryfall<{ data: ScryfallCard[]; not_found: { id: string }[] }>(
      "https://api.scryfall.com/cards/collection",
      { identifiers: batch.map((id) => ({ id })) },
    );
    for (const card of res.data) found.set(card.id, card);
    notFound.push(...res.not_found.map((n) => n.id));
    if ((i / 75) % 50 === 0) console.log(`  ${Math.min(i + 75, ids.length)}/${ids.length}`);
  }

  const sets = new Map(
    (await scryfall<{ data: ScryfallSet[] }>("https://api.scryfall.com/sets")).data.map((s) => [s.code, s]),
  );

  mkdirSync(path.join(root, "tmp"), { recursive: true });
  const staging = mkdtempSync(path.join(root, "tmp", "data-staging-"));
  mkdirSync(path.join(staging, "cards"));
  const problems: string[] = [];
  const icons = new Map<string, string>();

  for (const edition of editions) {
    const pack = packs.get(edition.id);
    if (!pack) continue;
    const setCounts = new Map<string, number>();
    for (const card of pack.cards as Card[]) {
      const sc = found.get(card.scryfallId);
      if (!sc) {
        problems.push(`${edition.id}: "${card.name}" (${card.scryfallId}) not found on Scryfall`);
        continue;
      }
      // Always take Scryfall's current values; a missing URI fails validation below
      // instead of silently keeping a stale one.
      const images = imagesOf(sc);
      card.artCrop = images?.art_crop;
      card.image = images?.large;
      card.layout = sc.layout;
      setCounts.set(sc.set, (setCounts.get(sc.set) ?? 0) + 1);
    }
    const code = [...setCounts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const set = code ? sets.get(code) : undefined;
    if (set) {
      const icon = path.basename(new URL(set.icon_svg_uri).pathname);
      icons.set(icon, set.icon_svg_uri);
      edition.set = { code: set.code, releasedAt: set.released_at ?? "", type: set.set_type, icon };
    } else {
      problems.push(`${edition.id}: no Scryfall set found`);
    }
    problems.push(...validatePack(edition, pack, { requireImages: true }));
    writeFileSync(path.join(staging, "cards", `${edition.id}.json`), `${JSON.stringify(pack, null, 1)}\n`);
  }

  if (notFound.length) console.warn(`Not found on Scryfall: ${notFound.join(", ")}`);
  if (problems.length) {
    console.error(`Validation failed; src/data left unchanged.\n${problems.slice(0, 50).join("\n")}`);
    rmSync(staging, { recursive: true, force: true });
    process.exit(1);
  }

  mkdirSync(path.join(staging, "icons"));
  for (const [file, url] of icons) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    writeFileSync(path.join(staging, "icons", file), await res.text());
    await sleep(DELAY_MS);
  }

  writeFileSync(path.join(staging, "editions.json"), `${JSON.stringify(editions, null, 2)}\n`);
  swapIn(staging, [
    ["cards", path.join(dataDir, "cards")],
    ["editions.json", path.join(dataDir, "editions.json")],
    ["icons", iconDir],
  ]);
  rmSync(staging, { recursive: true, force: true });
  console.log(`Updated ${packs.size} packs and ${icons.size} set icons.`);
}

await main();
