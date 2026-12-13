import { describe, expect, it } from "vitest";
import {
  acceptedNames,
  answerKey,
  isCorrect,
  SUGGEST_LIMIT,
  Suggester,
  suggestionName,
} from "../../src/game/match.ts";

/** A card with an optional Scryfall layout. */
const card = (name: string, layout?: string) => (layout ? { name, layout } : { name });

describe("answerKey", () => {
  it("ignores accents, ligatures, punctuation, spacing and case", () => {
    expect(answerKey("Lim-Dûl's Vault")).toBe("limdulsvault");
    expect(answerKey("lim dul s vault")).toBe("limdulsvault");
    expect(answerKey("Æther Vial")).toBe(answerKey("aether vial"));
    expect(answerKey("Urza’s Saga")).toBe(answerKey("Urza's Saga"));
  });
  it("is empty for names without letters or digits", () => {
    expect(answerKey("_____")).toBe("");
  });
});

describe("isCorrect", () => {
  it("accepts accent- and punctuation-free spellings", () => {
    expect(isCorrect("lim dul's vault", card("Lim-Dûl's Vault"))).toBe(true);
    expect(isCorrect("AETHERFLUX RESERVOIR", card("Aetherflux Reservoir"))).toBe(true);
    expect(isCorrect("  Air Elemental ", card("Air Elemental"))).toBe(true);
  });
  it("rejects other names and empty guesses", () => {
    expect(isCorrect("Air Elementa", card("Air Elemental"))).toBe(false);
    expect(isCorrect("", card("Air Elemental"))).toBe(false);
    expect(isCorrect("   ", card("_____"))).toBe(false);
  });
  it("compares punctuation-only names exactly", () => {
    expect(isCorrect("_____", card("_____"))).toBe(true);
    expect(isCorrect("____", card("_____"))).toBe(false);
  });
  it("accepts either half of split cards", () => {
    const fireIce = card("Fire // Ice", "split");
    expect(isCorrect("Fire // Ice", fireIce)).toBe(true);
    expect(isCorrect("fire ice", fireIce)).toBe(true);
    expect(isCorrect("Fire", fireIce)).toBe(true);
    expect(isCorrect("Ice", fireIce)).toBe(true);
  });
  it("accepts only the front face of double-faced cards", () => {
    const bruna = card("Bruna, the Fading Light // Brisela, Voice of Nightmares", "meld");
    expect(isCorrect("Bruna, the Fading Light", bruna)).toBe(true);
    expect(isCorrect("Brisela, Voice of Nightmares", bruna)).toBe(false);
    expect(acceptedNames(card("Delver of Secrets // Insectile Aberration", "transform"))).toEqual([
      "Delver of Secrets // Insectile Aberration",
      "Delver of Secrets",
    ]);
  });
  it("treats an unknown layout like a double-faced card", () => {
    expect(isCorrect("Night", card("Night // Day"))).toBe(true);
    expect(isCorrect("Day", card("Night // Day"))).toBe(false);
  });
});

describe("suggestionName", () => {
  it("suggests only names that score", () => {
    const delver = card("Delver of Secrets // Insectile Aberration", "transform");
    expect(suggestionName(delver)).toBe("Delver of Secrets");
    expect(isCorrect(suggestionName(delver), delver)).toBe(true);
    expect(suggestionName(card("Fire // Ice", "split"))).toBe("Fire // Ice");
    expect(suggestionName(card("Night // Day"))).toBe("Night");
    expect(suggestionName(card("Air Elemental"))).toBe("Air Elemental");
  });
});

describe("Suggester", () => {
  const names = [
    "Air Elemental",
    "Fire Elemental",
    "Earth Elemental",
    "Airship",
    "Lim-Dûl's Vault",
    "Mahamoti Djinn",
  ];
  const s = new Suggester(names);
  it("needs two characters", () => {
    expect(s.suggest("a")).toEqual([]);
    expect(s.suggest("ai")).toEqual(["Airship", "Air Elemental"]);
  });
  it("ranks name prefix, then word prefix, then substring", () => {
    expect(s.suggest("ele")).toEqual(["Air Elemental", "Fire Elemental", "Earth Elemental"]);
    expect(s.suggest("hip")).toEqual(["Airship"]);
  });
  it("matches without accents or punctuation", () => {
    expect(s.suggest("lim dul")).toEqual(["Lim-Dûl's Vault"]);
    expect(s.suggest("limdul")).toEqual(["Lim-Dûl's Vault"]);
  });
  it("returns at most the limit", () => {
    const many = new Suggester(Array.from({ length: 20 }, (_, i) => `Card ${i}`));
    expect(many.suggest("card")).toHaveLength(SUGGEST_LIMIT);
  });
});
