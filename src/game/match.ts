import type { Card } from "../types.ts";

/** Layouts whose halves are separate, equally named spells (accept either half). */
const SPLIT_LAYOUTS = new Set(["split", "fuse", "aftermath"]);

/**
 * Fold a string for comparison: strip accents, expand ligatures, unify quotes, lower-case.
 * Punctuation and spacing are kept; see {@link answerKey} for the strict comparison key.
 * @param text - Raw text.
 * @returns Folded text.
 */
export function fold(text: string): string {
  return text
    .replace(/[Ææ]/g, "ae")
    .replace(/[Œœ]/g, "oe")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, "-")
    .toLowerCase();
}

/**
 * The comparison key for an answer: folded, then only letters and digits.
 * "Lim-Dûl's Vault", "lim dul's vault" and "limdulsvault" all give "limdulsvault".
 * @param text - A guess or a card name.
 * @returns The key; empty when the text has no letters or digits (e.g. "_____").
 */
export function answerKey(text: string): string {
  return fold(text).replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * The names a player may type for a card.
 * Split/fuse/aftermath cards accept the full name or either half. Other multi-part names
 * (flip, transform, modal DFC, adventure, meld) accept the full name or the front face only,
 * because a back face can be a different card elsewhere in the same set.
 * @param card - Card with name and optional Scryfall layout.
 * @returns Accepted names, full name first.
 */
export function acceptedNames(card: Pick<Card, "name" | "layout">): string[] {
  const parts = card.name.split(" // ").map((p) => p.trim());
  if (parts.length < 2) return [card.name];
  const [front] = parts as [string, ...string[]];
  if (card.layout && SPLIT_LAYOUTS.has(card.layout)) return [card.name, ...parts];
  return [card.name, front];
}

/**
 * The name offered as a suggestion: one that {@link isCorrect} accepts.
 * Split cards show their full name; other multi-part cards show only the front face, so
 * autocomplete can't hand out a back-face name that typing it would not score.
 * @param card - Card with name and optional Scryfall layout.
 * @returns Name to suggest.
 */
export function suggestionName(card: Pick<Card, "name" | "layout">): string {
  if (!card.name.includes(" // ") || (card.layout && SPLIT_LAYOUTS.has(card.layout))) return card.name;
  return acceptedNames(card)[1] ?? card.name;
}

/**
 * Whether a guess names the card.
 * Compares {@link answerKey}s; names with no letters or digits (Unhinged's "_____")
 * fall back to an exact comparison of the trimmed text. An empty guess never matches.
 * @param guess - What the player typed.
 * @param card - The card in play.
 * @returns True if the guess is correct.
 */
export function isCorrect(guess: string, card: Pick<Card, "name" | "layout">): boolean {
  const trimmed = guess.trim();
  if (!trimmed) return false;
  const key = answerKey(trimmed);
  return acceptedNames(card).some((name) => {
    const nameKey = answerKey(name);
    return nameKey ? nameKey === key : fold(name.trim()) === fold(trimmed);
  });
}

/** Minimum typed characters before suggestions appear. */
export const SUGGEST_MIN_CHARS = 2;
/** Maximum suggestions shown. */
export const SUGGEST_LIMIT = 8;

/** A name prepared for repeated suggestion lookups. */
interface Indexed {
  name: string;
  folded: string;
  words: string[];
  compact: string;
}

/** Ranks card names against what the player has typed so far. */
export class Suggester {
  private readonly entries: Indexed[];

  /** @param names - Card names in the current edition. */
  constructor(names: readonly string[]) {
    this.entries = names.map((name) => {
      const folded = fold(name);
      return {
        name,
        folded,
        words: folded.split(/[^\p{L}\p{N}']+/u).filter(Boolean),
        compact: answerKey(name),
      };
    });
  }

  /**
   * Suggestions for a partial guess, best first: name prefix, then word prefix, then substring.
   * Ties go to the shorter name, then alphabetical order.
   * @param query - Text typed so far.
   * @returns Up to {@link SUGGEST_LIMIT} card names; empty below {@link SUGGEST_MIN_CHARS} characters.
   */
  suggest(query: string): string[] {
    const q = fold(query).trim();
    if (q.length < SUGGEST_MIN_CHARS) return [];
    const qCompact = answerKey(q);
    const scored: { name: string; score: number }[] = [];
    for (const e of this.entries) {
      let score: number;
      if (e.folded.startsWith(q) || (qCompact && e.compact.startsWith(qCompact))) score = 0;
      else if (e.words.some((w) => w.startsWith(q))) score = 1;
      else if (e.folded.includes(q) || (qCompact.length >= 3 && e.compact.includes(qCompact))) score = 2;
      else continue;
      scored.push({ name: e.name, score });
    }
    scored.sort((a, b) => a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
    return scored.slice(0, SUGGEST_LIMIT).map((s) => s.name);
  }
}
