import { describe, expect, it } from "vitest";
import { editions } from "../../src/data/editions.ts";
import type { Edition } from "../../src/types.ts";
import { fold, groupEditions, matchesFilter, releaseYear } from "../../src/ui/edition-groups.ts";

/** A minimal edition of the given set type and release date. */
const edition = (name: string, type: string, releasedAt: string): Edition => ({
  id: name.toLowerCase().replace(/\W+/g, "-"),
  name,
  playable: true,
  cardCount: 1,
  frame: { blank: "LargeCard.svg", width: 265, height: 370 },
  art: null,
  set: { code: name.slice(0, 3).toLowerCase(), releasedAt, type, icon: "x.svg" },
});

describe("groupEditions", () => {
  it("groups by set type, newest first, and drops empty groups", () => {
    const groups = groupEditions([
      edition("Alpha", "core", "1993-08-05"),
      edition("Zendikar", "expansion", "2009-10-02"),
      edition("Unglued", "funny", "1998-08-11"),
      edition("Tenth", "core", "2007-07-13"),
    ]);
    expect(groups.map((g) => g.id)).toEqual(["expansion", "core", "other"]);
    expect(groups[1]?.editions.map((e) => e.name)).toEqual(["Tenth", "Alpha"]);
  });

  it("puts every playable edition in exactly one group", () => {
    const grouped = groupEditions(editions).flatMap((g) => g.editions.map((e) => e.id));
    expect(grouped).toHaveLength(editions.length);
    expect(new Set(grouped).size).toBe(editions.length);
  });
});

describe("matchesFilter", () => {
  const aer = edition("Aether Revolt", "expansion", "2017-01-20");

  it("matches name, set code and year, word by word, ignoring case and accents", () => {
    expect(matchesFilter(aer, "revolt")).toBe(true);
    expect(matchesFilter(aer, "AET 2017")).toBe(true);
    expect(matchesFilter(aer, "Æther")).toBe(true);
    expect(matchesFilter(aer, "aether 2016")).toBe(false);
    expect(matchesFilter(aer, "  ")).toBe(true);
  });

  it("folds accents and ligatures", () => {
    expect(fold("Æther Révolte")).toBe("aether revolte");
  });

  it("reads the release year", () => {
    expect(releaseYear(aer)).toBe("2017");
  });
});
