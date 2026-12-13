import type { Edition } from "../types.ts";

/**
 * Where an edition's pack lives under src/data. Only playable packs sit in `cards/`, which the
 * app bundles; excluded packs are kept in `excluded/` for reference and never shipped.
 * @param edition - Manifest entry.
 * @returns Path relative to src/data.
 */
export function packPath(edition: Pick<Edition, "id" | "playable">): string {
  return `${edition.playable ? "cards" : "excluded"}/${edition.id}.json`;
}
