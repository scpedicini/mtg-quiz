import type { CardPack, Edition, Ranking } from "../types.ts";
import editionsJson from "./editions.json";
import rankingsJson from "./rankings.json";

/** Every edition, playable or not, sorted by name. */
export const allEditions = editionsJson as Edition[];

/** Editions offered to the player. */
export const editions: Edition[] = allEditions.filter((e) => e.playable);

/** Player ranks. */
export const rankings = rankingsJson as Ranking[];

// Each pack is emitted as its own hashed, minified JSON file and fetched only when chosen.
const packUrls = import.meta.glob<string>("./cards/*.json", {
  query: "?url",
  import: "default",
  eager: true,
});
const frameUrls = import.meta.glob<string>("../assets/frames/*.svg", {
  query: "?url",
  import: "default",
  eager: true,
});

/**
 * @param id - Edition id.
 * @returns The edition, or undefined.
 */
export function findEdition(id: string): Edition | undefined {
  return editions.find((e) => e.id === id);
}

/**
 * Download an edition's cards.
 * @param edition - Edition to load.
 * @param signal - Abort signal (timeouts, newer requests).
 * @returns The pack.
 */
export async function loadPack(edition: Edition, signal?: AbortSignal): Promise<CardPack> {
  const url = packUrls[`./cards/${edition.id}.json`];
  if (!url) throw new Error(`No pack file for ${edition.id}`);
  const init: RequestInit = signal ? { signal } : {};
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Pack ${edition.id} returned ${res.status}`);
  const pack = (await res.json()) as CardPack;
  if (!Array.isArray(pack.cards) || pack.cards.length === 0) throw new Error(`Pack ${edition.id} is empty`);
  return pack;
}

/**
 * @param blank - Frame file name from the manifest.
 * @returns The bundled URL of the blank frame image.
 */
export function frameUrl(blank: string): string {
  const url = frameUrls[`../assets/frames/${blank}`];
  if (!url) throw new Error(`Unknown frame ${blank}`);
  return url;
}

const setIconUrls = import.meta.glob<string>("../assets/set-icons/*.svg", {
  query: "?url",
  import: "default",
  eager: true,
});

/**
 * @param edition - An edition.
 * @returns The bundled URL of its set symbol, or undefined if it has none.
 */
export function setIconUrl(edition: Edition): string | undefined {
  return edition.set ? setIconUrls[`../assets/set-icons/${edition.set.icon}`] : undefined;
}
