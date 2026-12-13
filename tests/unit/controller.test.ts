import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameController, type GameView } from "../../src/game/controller.ts";
import type { Card, CardPack, Edition, Ranking } from "../../src/types.ts";

/** A promise the test settles by hand; it rejects if `signal` aborts first. */
function pending<T>(signal?: AbortSignal) {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  signal?.addEventListener("abort", () => reject(signal.reason));
  return { promise, resolve, reject };
}

const edition = (id: string): Edition => ({
  id,
  name: id,
  playable: true,
  cardCount: 1,
  frame: { blank: "BlankCard-Smaller.svg", width: 223, height: 310 },
  art: null,
});
const card = (name: string): Card => ({
  name,
  scryfallId: `${name}-id`,
  artCrop: `https://art/${name}`,
  image: `https://full/${name}`,
});
const packs: Record<string, CardPack> = {
  alpha: { edition: "alpha", cards: [card("Air Elemental")] },
  beta: { edition: "beta", cards: [card("Black Lotus")] },
};
const rankings: Ranking[] = [{ MinScore: 0, Name: "Chimney Imp", Description: "" }];

/**
 * A game whose every load waits until the test releases it.
 * @param ignoreAbort - Loaders that finish even after being aborted (a cached response, say).
 */
function setup(ignoreAbort = false) {
  const loads = {
    packs: new Map<string, ReturnType<typeof pending<CardPack>>>(),
    images: new Map<string, ReturnType<typeof pending<unknown>>>(),
  };
  const view = {
    state: vi.fn(),
    edition: vi.fn(),
    clue: vi.fn(),
    answer: vi.fn(),
    fullCard: vi.fn(),
    tick: vi.fn(),
    score: vi.fn(),
    rankEarned: vi.fn(),
  } satisfies GameView<unknown>;
  const game = new GameController({
    editions: [edition("alpha"), edition("beta")],
    rankings,
    view,
    roundMs: 12_000,
    editionTimeoutMs: 15_000,
    loaders: {
      pack(e, signal) {
        const p = pending<CardPack>(ignoreAbort ? undefined : signal);
        loads.packs.set(e.id, p);
        return p.promise;
      },
      image(url, _timeout, signal) {
        const p = pending<unknown>(ignoreAbort ? undefined : signal);
        loads.images.set(url, p);
        return p.promise;
      },
      frameUrl: () => "frame.png",
    },
  });
  /** Let queued promise callbacks run. */
  const flush = () => vi.advanceTimersByTimeAsync(0);
  /** Load an edition completely. */
  async function load(id: string) {
    const done = game.selectEdition(id);
    loads.images.get("frame.png")?.resolve(undefined);
    loads.packs.get(id)?.resolve(packs[id] as CardPack);
    await done;
  }
  /** Deal a card and release its art. */
  async function deal() {
    game.action();
    await flush();
    const art = game.card?.artCrop ?? "";
    loads.images.get(art)?.resolve(`decoded ${art}`);
    await flush();
  }
  return { game, view, loads, flush, load, deal };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("GameController", () => {
  it("announces the eighth answer once, even if the full card never loads, and re-arms on reset", async () => {
    const { game, view, load, deal } = setup();
    await load("alpha");
    for (let round = 1; round <= 10; round++) {
      await deal();
      game.reveal(false);
      expect(view.rankEarned).toHaveBeenCalledTimes(round < 8 ? 0 : 1);
    }
    expect(view.rankEarned).toHaveBeenCalledWith(rankings[0], game.stats);
    game.stats.reset();
    for (let round = 1; round <= 8; round++) {
      await deal();
      game.guess("Air Elemental");
      expect(view.rankEarned).toHaveBeenCalledTimes(round < 8 ? 1 : 2);
    }
  });

  it("ignores an older edition that finishes loading after a newer one", async () => {
    // The old loads ignore the abort and succeed late: only the state token can stop them.
    const { game, view, loads, flush, load } = setup(true);
    const first = game.selectEdition("alpha");
    const alphaPack = loads.packs.get("alpha");
    const alphaFrame = loads.images.get("frame.png");
    await load("beta");
    expect(game.state).toBe("ready");
    alphaPack?.resolve(packs.alpha as CardPack);
    alphaFrame?.resolve(undefined);
    await first;
    await flush();
    expect(view.edition).toHaveBeenCalledTimes(1);
    expect(view.edition.mock.calls[0]?.[0].id).toBe("beta");
    expect(game.edition?.id).toBe("beta");
  });

  it("ignores clue art that arrives after the edition changed", async () => {
    const { game, view, loads, flush, load } = setup(true);
    await load("alpha");
    game.action();
    await flush();
    const art = loads.images.get("https://art/Air Elemental");
    await load("beta");
    art?.resolve(undefined);
    await flush();
    expect(view.clue).not.toHaveBeenCalled();
    expect(game.state).toBe("ready");
  });

  it("ignores a full-card image that arrives after the next round started", async () => {
    const { game, view, loads, flush, load, deal } = setup(true);
    await load("alpha");
    await deal();
    game.reveal(false);
    const full = loads.images.get("https://full/Air Elemental");
    game.action();
    await flush();
    full?.resolve(undefined);
    await flush();
    expect(view.fullCard).not.toHaveBeenCalled();
    expect(game.state).toBe("loadingCard");
  });

  it("shows the full card once it loads", async () => {
    const { game, view, loads, flush, load, deal } = setup();
    await load("alpha");
    await deal();
    game.guess("air elemental");
    expect(game.state).toBe("revealed");
    expect(view.answer).toHaveBeenCalledWith(expect.objectContaining({ name: "Air Elemental" }), true);
    loads.images.get("https://full/Air Elemental")?.resolve("decoded https://full/Air Elemental");
    await flush();
    expect(view.fullCard).toHaveBeenCalledTimes(1);
    // The view gets the very image the game waited for, not a URL to load again.
    expect(view.clue.mock.calls[0]?.[1]).toBe("decoded https://art/Air Elemental");
    expect(view.fullCard.mock.calls[0]?.[1]).toBe("decoded https://full/Air Elemental");
    expect(game.stats.correct).toBe(1);
  });

  it("doesn't score a round abandoned by changing edition", async () => {
    const { game, load, deal } = setup();
    await load("alpha");
    await deal();
    expect(game.state).toBe("guessing");
    await load("beta");
    expect(game.stats.answered).toBe(0);
  });

  it("starts a round paused when the page was hidden while the art loaded", async () => {
    const { game, view, loads, flush, load } = setup();
    await load("alpha");
    game.action();
    await flush();
    game.hold("hidden", true);
    loads.images.get("https://art/Air Elemental")?.resolve(undefined);
    await flush();
    expect(game.state).toBe("guessing");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(game.state).toBe("guessing");
    game.hold("hidden", false);
    await vi.advanceTimersByTimeAsync(12_100);
    expect(game.state).toBe("revealed");
    expect(view.answer).toHaveBeenCalledWith(expect.anything(), false);
  });

  it("gives up on an edition that takes too long", async () => {
    const { game, flush } = setup();
    const done = game.selectEdition("alpha");
    await vi.advanceTimersByTimeAsync(15_000);
    await done;
    await flush();
    expect(game.state).toBe("editionError");
  });
});

describe("artwork preloading", () => {
  async function start() {
    const fixture = setup();
    const { game, loads, deal } = fixture;
    const loaded = game.selectEdition("alpha");
    loads.packs.get("alpha")?.resolve({ edition: "alpha", cards: [card("A"), card("B")] });
    loads.images.get("frame.png")?.resolve("frame");
    await loaded;
    await deal();
    const other = game.card?.name === "A" ? "B" : "A";
    const url = `https://art/${other}`;
    const request = loads.images.get(url);
    if (!request) throw Error("missing preload");
    return { ...fixture, request, other, url };
  }

  it("promotes an in-flight request without starting the clock or showing it early", async () => {
    const { game, view, request, other, flush } = await start();
    expect(game.card?.name).not.toBe(other);
    game.reveal(false);
    game.action();
    expect(game.state).toBe("loadingCard");
    request.resolve("prepared image");
    await flush();
    expect(game.state).toBe("guessing");
    expect(game.card?.name).toBe(other);
    expect(view.clue).toHaveBeenLastCalledWith(game.card, "prepared image");
  });
  it("retries failed preloads on demand without skipping or scoring the card", async () => {
    const { game, request, loads, url, flush, other } = await start();
    request.reject(Error("offline"));
    await flush();
    expect(game.state).toBe("guessing");
    game.reveal(false);
    game.action();
    await flush();
    expect(loads.images.get(url)).not.toBe(request);
    loads.images.get(url)?.resolve("retry");
    await flush();
    expect(game.state).toBe("guessing");
    expect(game.card?.name).toBe(other);
    expect(game.stats.answered).toBe(1);
  });
  it("cancels a speculative load on an edition change", async () => {
    const { load, request, game, deal } = await start();
    await load("beta");
    await expect(request.promise).rejects.toBeDefined();
    await deal();
    expect(game.card?.name).toBe("Black Lotus");
    expect(game.stats.answered).toBe(0);
  });
});
