import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packPath } from "../../src/data/paths.ts";
import { validatePack } from "../../src/data/validate.ts";
import { answerKey, fold } from "../../src/game/match.ts";
import type { CardPack, Edition, Ranking } from "../../src/types.ts";
import { BOTTOM, LETTERS, SYMBOLS } from "../../src/ui/keys.ts";

const dataDir = path.resolve(import.meta.dirname, "../../src/data");
const read = <T>(file: string) => JSON.parse(readFileSync(path.join(dataDir, file), "utf8")) as T;
const editions = read<Edition[]>("editions.json");
const playable = editions.filter((e) => e.playable);
const packs = new Map(editions.map((e) => [e.id, read<CardPack>(packPath(e))]));

/** Characters the on-screen keyboard can type. */
const typeable = new Set([...LETTERS, ...SYMBOLS, ...BOTTOM.filter((k) => k.length === 1)].join(""));

describe("card data", () => {
  it("keeps the 137 playable editions from the legacy manifest", () => {
    expect(editions).toHaveLength(185);
    expect(playable).toHaveLength(137);
    expect(playable.reduce((n, e) => n + e.cardCount, 0)).toBe(29763);
  });

  it("matches the pre-migration data card for card (fixture taken from commit 8779617)", () => {
    // Independent of the migration script: built straight from the legacy public/cards files.
    const legacy = JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "../fixtures/legacy-pack-counts.json"), "utf8"),
    ) as Record<string, { playable: boolean; count: number; idsSha256: string }>;
    const now = Object.fromEntries(
      editions.map((e) => {
        const ids = (packs.get(e.id) as CardPack).cards.map((c) => c.scryfallId).sort();
        const idsSha256 = createHash("sha256").update(ids.join("\n")).digest("hex").slice(0, 16);
        return [e.name, { playable: e.playable, count: e.cardCount, idsSha256 }];
      }),
    );
    expect(now).toEqual(legacy);
    for (const e of editions) expect((packs.get(e.id) as CardPack).cards).toHaveLength(e.cardCount);
  });

  it("has exactly one pack file per edition, and only playable packs are bundled", () => {
    const list = (dir: string) => readdirSync(path.join(dataDir, dir)).sort();
    expect(list("cards")).toEqual(playable.map((e) => `${e.id}.json`).sort());
    expect(list("excluded")).toEqual(
      editions
        .filter((e) => !e.playable)
        .map((e) => `${e.id}.json`)
        .sort(),
    );
  });

  it("validates every edition (playable packs need Scryfall images)", () => {
    const problems = editions.flatMap((e) =>
      validatePack(e, packs.get(e.id) as CardPack, { requireImages: true }),
    );
    expect(problems).toEqual([]);
  });

  it("lets every playable card be named with the on-screen keyboard", () => {
    const unreachable: string[] = [];
    for (const e of playable) {
      for (const card of (packs.get(e.id) as CardPack).cards) {
        const key = answerKey(card.name);
        // Names with letters/digits are compared by key; others (e.g. "_____") by their folded text.
        const needed = key || fold(card.name.trim());
        if (!needed || [...needed].some((ch) => !typeable.has(ch))) unreachable.push(`${e.id}: ${card.name}`);
      }
    }
    expect(unreachable).toEqual([]);
  });

  it("has a well-formed rankings table with a zero floor", () => {
    const rankings = read<Ranking[]>("rankings.json");
    expect(rankings.length).toBeGreaterThan(0);
    for (const r of rankings) {
      expect(typeof r.Name).toBe("string");
      expect(typeof r.Description).toBe("string");
      expect(r.MinScore).toBeGreaterThanOrEqual(0);
      expect(r.MinScore).toBeLessThanOrEqual(100);
    }
    expect(rankings.some((r) => r.MinScore === 0)).toBe(true);
  });
});
