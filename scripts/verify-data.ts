/**
 * Validate every edition and pack in src/data (offline). Exit code 1 on any problem.
 * Usage: node scripts/verify-data.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { packPath } from "../src/data/paths.ts";
import { validatePack } from "../src/data/validate.ts";
import type { CardPack, Edition } from "../src/types.ts";

const dataDir = path.resolve(import.meta.dirname, "../src/data");
const editions = JSON.parse(readFileSync(path.join(dataDir, "editions.json"), "utf8")) as Edition[];
const problems = editions.flatMap((edition) => {
  const pack = JSON.parse(readFileSync(path.join(dataDir, packPath(edition)), "utf8")) as CardPack;
  return validatePack(edition, pack, { requireImages: true });
});
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${editions.length} editions OK (${editions.filter((e) => e.playable).length} playable).`);
