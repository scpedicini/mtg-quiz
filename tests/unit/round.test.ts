import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Deck, RoundTimer } from "../../src/game/round.ts";

describe("Deck", () => {
  it("deals every card once before repeating", () => {
    const deck = new Deck(["a", "b", "c", "d", "e"]);
    const first = Array.from({ length: 5 }, () => deck.next());
    expect(new Set(first).size).toBe(5);
    expect(deck.remaining).toBe(0);
    const second = Array.from({ length: 5 }, () => deck.next());
    expect(new Set(second).size).toBe(5);
  });
  it("never deals the same card twice in a row across a reshuffle", () => {
    for (let seed = 0; seed < 50; seed++) {
      let x = seed + 1;
      const random = () => {
        x = (x * 16807) % 2147483647;
        return x / 2147483647;
      };
      const deck = new Deck([1, 2, 3], random);
      let prev = deck.next();
      for (let i = 0; i < 30; i++) {
        const next = deck.next();
        expect(next).not.toBe(prev);
        prev = next;
      }
    }
  });
  it("rejects an empty deck", () => {
    expect(() => new Deck([])).toThrow();
  });
});

describe("RoundTimer", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
  afterEach(() => vi.useRealTimers());

  it("ticks down and expires once", () => {
    const onExpire = vi.fn();
    const ticks: number[] = [];
    const timer = new RoundTimer(1000, { onTick: (f) => ticks.push(f), onExpire }, 100);
    timer.start();
    vi.advanceTimersByTime(500);
    expect(ticks.at(-1)).toBeCloseTo(0.5, 1);
    vi.advanceTimersByTime(600);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(ticks.at(-1)).toBe(0);
    expect(timer.isRunning).toBe(false);
  });

  it("does not count paused time, and needs every pause reason released", () => {
    const onExpire = vi.fn();
    const timer = new RoundTimer(1000, { onTick: () => {}, onExpire }, 50);
    timer.start();
    vi.advanceTimersByTime(400);
    timer.pause("hidden");
    timer.pause("dialog");
    vi.advanceTimersByTime(5000);
    expect(onExpire).not.toHaveBeenCalled();
    timer.resume("hidden");
    vi.advanceTimersByTime(5000);
    expect(onExpire).not.toHaveBeenCalled();
    timer.resume("dialog");
    vi.advanceTimersByTime(550);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("stop cancels without expiring", () => {
    const onExpire = vi.fn();
    const timer = new RoundTimer(1000, { onTick: () => {}, onExpire });
    timer.start();
    timer.stop();
    vi.advanceTimersByTime(5000);
    expect(onExpire).not.toHaveBeenCalled();
  });
});
