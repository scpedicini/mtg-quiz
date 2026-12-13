import type { Edition } from "../types.ts";

/** A heading in the edition picker and the editions under it. */
export interface EditionGroup {
  /** Stable id, used for element ids and the jump chips. */
  id: string;
  /** Heading text. */
  label: string;
  /** Short chip text. */
  short: string;
  editions: Edition[];
}

/** Picker groups, in display order, with the Scryfall set types each one holds. */
const GROUPS: { id: string; label: string; short: string; types: string[] }[] = [
  { id: "expansion", label: "Expansions", short: "Expansions", types: ["expansion"] },
  { id: "core", label: "Core Sets", short: "Core", types: ["core"] },
  { id: "masters", label: "Masters Sets", short: "Masters", types: ["masters"] },
  { id: "commander", label: "Commander", short: "Commander", types: ["commander"] },
  { id: "other", label: "Specials, Starters and Un-sets", short: "Other", types: [] },
];

/**
 * @param edition - An edition.
 * @returns Its release year, or an empty string when unknown.
 */
export function releaseYear(edition: Edition): string {
  return edition.set?.releasedAt.slice(0, 4) ?? "";
}

/**
 * Group editions for the picker: by set type, newest first within each group.
 * Set types not named in a group fall into the last one, so no edition is ever left out.
 * @param editions - Playable editions.
 * @returns Non-empty groups in display order.
 */
export function groupEditions(editions: readonly Edition[]): EditionGroup[] {
  const fallback = GROUPS[GROUPS.length - 1];
  const byId = new Map(GROUPS.map((g) => [g.id, [] as Edition[]]));
  for (const edition of editions) {
    const type = edition.set?.type ?? "";
    const group = GROUPS.find((g) => g.types.includes(type)) ?? fallback;
    if (group) byId.get(group.id)?.push(edition);
  }
  const newestFirst = (a: Edition, b: Edition) =>
    (b.set?.releasedAt ?? "").localeCompare(a.set?.releasedAt ?? "") || a.name.localeCompare(b.name);
  return GROUPS.map(({ id, label, short }) => ({
    id,
    label,
    short,
    editions: (byId.get(id) ?? []).sort(newestFirst),
  })).filter((g) => g.editions.length > 0);
}

/**
 * Fold text for matching: lower case, accents removed ("Æther" matches "aether").
 * @param text - Any text.
 * @returns The folded text.
 */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/gi, "ae")
    .toLowerCase();
}

/**
 * Whether an edition matches the picker's filter text (name, set code or year).
 * @param edition - The edition.
 * @param query - What the player typed.
 * @returns True when every word of the query is found.
 */
export function matchesFilter(edition: Edition, query: string): boolean {
  const haystack = fold(`${edition.name} ${edition.set?.code ?? ""} ${releaseYear(edition)}`);
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
