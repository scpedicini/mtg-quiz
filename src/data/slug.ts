/**
 * Turn an edition name into a URL- and file-safe id.
 * @param name - Display name, e.g. "Urza's Saga" or "Magic The Gathering—Conspiracy".
 * @returns Lower-case ASCII slug, e.g. "urzas-saga".
 */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
