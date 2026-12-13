/**
 * One-off, offline migration of the legacy data (public/js/editions.js + public/cards/*.json)
 * into src/data/editions.json and src/data/cards/<id>.json. Card content is carried over
 * unchanged; only the shape and field names change.
 *
 * Usage: node scripts/migrate-legacy-data.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import type { Card, CardPack, Edition, Frame } from "../src/types.ts";
import { slugify } from "../src/data/slug.ts";

const root = path.resolve(import.meta.dirname, "..");
const legacyCards = path.join(root, "public/cards");

interface LegacyEdition {
  Edition: string;
  Filename: string;
  Disabled?: boolean;
  isMissingScryfallIds?: boolean;
}
interface LegacyPack {
  Edition: string;
  Blank?: string;
  OffsetX1?: number;
  OffsetY1?: number;
  OffsetX2?: number;
  OffsetY2?: number;
  Cards: { Name: string; MultiverseId?: number; ScryfallId?: string; isBadCard?: boolean }[];
}

/** Real decoded sizes of the shipped blank frames (the legacy Width/Height fields can be off by one). */
const frameSizes: Record<string, { width: number; height: number }> = {
  "BlankCard-Smaller.png": { width: 223, height: 310 },
  "SmallCardTransparency.png": { width: 223, height: 311 },
  "SmallCardNoTransparency.png": { width: 223, height: 310 },
  "LargeCard.png": { width: 265, height: 370 },
};

function frameFor(blank: string): Frame {
  const size = frameSizes[blank];
  if (!size) throw new Error(`Unknown blank frame ${blank}`);
  return { blank, ...size };
}

const legacy = runInNewContext(
  `${readFileSync(path.join(root, "public/js/editions.js"), "utf8")}; AvailableEditions`,
) as LegacyEdition[];

const editions: Edition[] = [];
const seen = new Set<string>();

function migrate(file: string, name: string, playable: boolean, excludedReason?: string) {
  const pack = JSON.parse(readFileSync(path.join(legacyCards, file), "utf8")) as LegacyPack;
  const id = slugify(name);
  if (seen.has(id)) throw new Error(`Duplicate edition id ${id}`);
  seen.add(id);
  const cards: Card[] = pack.Cards.map((c) => {
    const card: Card = { name: c.Name, scryfallId: c.ScryfallId ?? "" };
    if (c.MultiverseId) card.multiverseId = c.MultiverseId;
    if (c.isBadCard) card.isBadCard = true;
    return card;
  });
  const out: CardPack = { edition: name, cards };
  writeFileSync(path.join(root, "src/data/cards", `${id}.json`), `${JSON.stringify(out, null, 1)}\n`);
  const hasArt = pack.OffsetX1 !== undefined && pack.OffsetY1 !== undefined;
  const edition: Edition = {
    id,
    name,
    playable,
    cardCount: cards.length,
    frame: frameFor(pack.Blank ?? "BlankCard-Smaller.png"),
    art: hasArt
      ? { x1: pack.OffsetX1 ?? 0, y1: pack.OffsetY1 ?? 0, x2: pack.OffsetX2 ?? 0, y2: pack.OffsetY2 ?? 0 }
      : null,
  };
  if (excludedReason) edition.excludedReason = excludedReason;
  editions.push(edition);
}

for (const e of legacy) {
  const reason = e.Disabled
    ? "Disabled in the legacy manifest"
    : e.isMissingScryfallIds
      ? "Cards are missing Scryfall ids"
      : undefined;
  migrate(e.Filename, e.Edition, !reason, reason);
}

const listed = new Set(legacy.map((e) => e.Filename));
for (const file of readdirSync(legacyCards)) {
  if (file === "rankings.json" || listed.has(file)) continue;
  const pack = JSON.parse(readFileSync(path.join(legacyCards, file), "utf8")) as LegacyPack;
  migrate(file, pack.Edition, false, "Not listed in the legacy manifest");
}

editions.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(path.join(root, "src/data/editions.json"), `${JSON.stringify(editions, null, 2)}\n`);
const rankings = readFileSync(path.join(legacyCards, "rankings.json"), "utf8");
writeFileSync(path.join(root, "src/data/rankings.json"), rankings);
console.log(`Migrated ${editions.length} editions (${editions.filter((e) => e.playable).length} playable).`);
