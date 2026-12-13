import type { CardPack, Edition } from "../types.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SCRYFALL_IMAGE = /^https:\/\/cards\.scryfall\.io\//;

/** Options for {@link validatePack}. */
export interface ValidateOptions {
  /** Require Scryfall image URIs on every card (true once `pnpm data:update` has run). */
  requireImages: boolean;
}

/**
 * Check one edition's manifest entry against its pack.
 * Non-playable editions only need a matching name; playable ones must be fully usable in a round.
 * @param edition - Manifest entry.
 * @param pack - Parsed pack file.
 * @param options - Validation strictness.
 * @returns Human-readable problems; empty when valid.
 */
export function validatePack(edition: Edition, pack: CardPack, options: ValidateOptions): string[] {
  const problems: string[] = [];
  const where = (msg: string) => problems.push(`${edition.id}: ${msg}`);
  if (pack.edition !== edition.name) where(`pack edition "${pack.edition}" != manifest "${edition.name}"`);
  if (pack.cards.length !== edition.cardCount) {
    where(`cardCount ${edition.cardCount} but pack has ${pack.cards.length}`);
  }
  if (!edition.playable) {
    if (!edition.excludedReason) where("non-playable edition has no excludedReason");
    return problems;
  }
  if (pack.cards.length === 0) where("playable edition has no cards");

  const { frame, art } = edition;
  if (art) {
    if (art.x1 < 0 || art.y1 < 0 || art.x2 >= frame.width || art.y2 >= frame.height) {
      where(`art window ${JSON.stringify(art)} outside ${frame.width}x${frame.height} frame`);
    }
    if (art.x2 <= art.x1 || art.y2 <= art.y1) where(`empty art window ${JSON.stringify(art)}`);
  }

  const names = new Set<string>();
  for (const card of pack.cards) {
    if (!card.name.trim()) where("card with empty name");
    if (names.has(card.name)) where(`duplicate card "${card.name}"`);
    names.add(card.name);
    if (!UUID.test(card.scryfallId)) where(`"${card.name}" has invalid scryfallId "${card.scryfallId}"`);
    if (options.requireImages) {
      if (!card.artCrop || !SCRYFALL_IMAGE.test(card.artCrop)) where(`"${card.name}" missing artCrop`);
      if (!card.image || !SCRYFALL_IMAGE.test(card.image)) where(`"${card.name}" missing image`);
      if (!card.layout) where(`"${card.name}" missing layout`);
    }
  }
  if (options.requireImages && !edition.set) where("missing set metadata");
  return problems;
}
