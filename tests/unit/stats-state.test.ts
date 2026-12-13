import { describe, expect, it, vi } from "vitest";
import { canTransition, StateMachine } from "../../src/game/state.ts";
import { Stats } from "../../src/game/stats.ts";

const ranks = [
  { MinScore: 0, Name: "Chimney Imp", Description: "" },
  { MinScore: 90, Name: "Planeswalker", Description: "" },
  { MinScore: 60, Name: "Prodigal Sorcerer", Description: "" },
];

describe("Stats", () => {
  it("withholds a rank until enough rounds are played", () => {
    const stats = new Stats(ranks, 3);
    expect(stats.accuracy).toBeNull();
    stats.record(true);
    stats.record(true);
    expect(stats.rank).toBeNull();
    expect(stats.roundsUntilRank).toBe(1);
    stats.record(false);
    expect(stats.accuracy).toBe(67);
    expect(stats.rank?.Name).toBe("Prodigal Sorcerer");
  });
  it("finds ranks regardless of their order in the data", () => {
    const stats = new Stats(ranks, 1);
    stats.record(true);
    expect(stats.rank?.Name).toBe("Planeswalker");
    const low = new Stats(ranks, 1);
    low.record(false);
    expect(low.rank?.Name).toBe("Chimney Imp");
  });
});

describe("StateMachine", () => {
  it("allows the normal round cycle", () => {
    const seen: string[] = [];
    const m = new StateMachine((s) => seen.push(s));
    for (const s of [
      "loadingEdition",
      "ready",
      "loadingCard",
      "guessing",
      "revealed",
      "loadingCard",
    ] as const) {
      m.go(s);
    }
    expect(seen).toEqual(["loadingEdition", "ready", "loadingCard", "guessing", "revealed", "loadingCard"]);
  });
  it("rejects illegal transitions", () => {
    const m = new StateMachine(vi.fn());
    expect(() => m.go("guessing")).toThrow(/Illegal/);
    expect(canTransition("loadingCard", "revealed")).toBe(false);
    expect(canTransition("guessing", "loadingEdition")).toBe(true);
  });
  it("invalidates tokens on every transition", () => {
    const m = new StateMachine(vi.fn());
    m.go("loadingEdition");
    const stale = m.token;
    m.go("loadingEdition");
    expect(m.isCurrent(stale)).toBe(false);
    expect(m.isCurrent(m.token)).toBe(true);
  });
});

describe("browser scores", () => {
  function storage(raw: string | null = null) {
    return {
      getItem: () => raw,
      setItem: (_key: string, data: string) => {
        raw = data;
      },
      removeItem: () => {
        raw = null;
      },
    };
  }

  it("restores counts, recalculates the rank and respects resets from another tab", () => {
    const store = storage();
    const first = new Stats(ranks, 1);
    first.connect(() => store);
    first.record(true);
    const next = new Stats(ranks, 1);
    next.connect(() => store);
    expect(next.rank?.Name).toBe("Planeswalker");
    next.record(false);
    expect(next.accuracy).toBe(50);
    first.reset();
    next.record(false);
    expect([next.answered, next.correct]).toEqual([1, 0]);
    next.reset();
    expect(store.getItem()).toBeNull();
    expect(next.rank).toBeNull();
  });

  it.each([
    "{",
    "null",
    '{"answered":-1,"correct":0}',
    '{"answered":1,"correct":2}',
    '{"answered":1.5,"correct":1}',
    '{"answered":8,"correct":"8"}',
  ])("recovers from an invalid entry %s", (bad) => {
    const store = storage(bad);
    const score = new Stats(ranks);
    score.connect(() => store);
    expect(score.answered).toBe(0);
    score.record(true);
    expect(JSON.parse(store.getItem() ?? "null")).toEqual({ answered: 1, correct: 1 });
  });

  it("keeps a session tally if storage is disabled or full", () => {
    const blocked = () => {
      throw new Error("denied");
    };
    for (const get of [
      blocked,
      () => ({ ...storage(), setItem: blocked }),
      () => ({ ...storage(), getItem: blocked }),
    ]) {
      const score = new Stats(ranks);
      score.connect(get);
      score.record(true);
      score.record(false);
      expect(score.accuracy).toBe(50);
    }
  });
});
