import type { Card, CardPack, Edition, Ranking } from "../types.ts";
import { isCorrect } from "./match.ts";
import { Deck, RoundTimer } from "./round.ts";
import { type GameState, StateMachine } from "./state.ts";
import { Stats } from "./stats.ts";

/**
 * How the game talks to the page. Every call reflects the current state; none of them load anything.
 * @typeParam Img - A decoded image, as returned by {@link GameLoaders.image}.
 */
export interface GameView<Img> {
  /** The state changed. */
  state(state: GameState): void;
  /** A new edition is ready: its pack has loaded and its frame image is decoded. */
  edition(edition: Edition, pack: CardPack, frame: Img): void;
  /** The clue artwork for `card` is decoded; show this image (not a fresh copy of the URL). */
  clue(card: Card, art: Img): void;
  /** The round ended; show the answer at once. */
  answer(card: Card, correct: boolean): void;
  /** The full card image for the revealed card is decoded; show this image. */
  fullCard(card: Card, image: Img): void;
  /** Time left in the round, 1 → 0. */
  tick(fraction: number): void;
  /** The score changed. */
  score(stats: Stats): void;
  /** The round just earned the first rank since the last reset. */
  rankEarned(rank: Ranking, stats: Stats): void;
}

/**
 * Network work the game waits on. Each must reject promptly when `signal` aborts.
 * @typeParam Img - A decoded image.
 */
export interface GameLoaders<Img> {
  /** Fetch an edition's card pack. */
  pack(edition: Edition, signal: AbortSignal): Promise<CardPack>;
  /** Load and decode an image (frame, artwork or full card). */
  image(url: string, timeoutMs: number, signal: AbortSignal): Promise<Img>;
  /** URL of an edition's blank frame. */
  frameUrl(edition: Edition): string;
}

/** Options for {@link GameController}. */
export interface GameOptions<Img> {
  editions: readonly Edition[];
  rankings: ConstructorParameters<typeof Stats>[0];
  loaders: GameLoaders<Img>;
  view: GameView<Img>;
  /** Round length. */
  roundMs?: number;
  /** Give up on an edition (pack and frame) after this long. */
  editionTimeoutMs?: number;
  /** Give up on a card image after this long. */
  imageTimeoutMs?: number;
  /** Randomness for dealing; injectable for tests. */
  random?: () => number;
}

/**
 * The game's rules and loading, with no DOM. Async work captures the state machine's token and
 * drops its result if anything has happened since, so a slow load can never overwrite newer state.
 * The decoded images it loads are handed to the view, so what was checked is what is shown.
 * @typeParam Img - A decoded image.
 */
export class GameController<Img> {
  readonly stats: Stats;
  private readonly machine: StateMachine;
  private readonly timer: RoundTimer;
  private readonly opts: Required<Omit<GameOptions<Img>, "random">> & { random: () => number };
  private loads = new AbortController();
  private upcoming?: { card: Card; loads: AbortController; art: Promise<Img | undefined> };
  /** Pause reasons in force; re-applied when a round's clock starts. */
  private readonly held = new Set<string>();
  private current: { edition?: Edition; pack?: CardPack; deck?: Deck<Card>; card?: Card } = {};

  /** @param options - Editions, loaders, view and timings. */
  constructor(options: GameOptions<Img>) {
    this.opts = {
      roundMs: 12_000,
      editionTimeoutMs: 15_000,
      imageTimeoutMs: 12_000,
      random: Math.random,
      ...options,
    };
    this.stats = new Stats(options.rankings);
    this.machine = new StateMachine((state) => this.onState(state));
    this.timer = new RoundTimer(this.opts.roundMs, {
      onTick: (fraction) => this.opts.view.tick(fraction),
      onExpire: () => this.reveal(false),
    });
  }

  /** @returns The current state. */
  get state(): GameState {
    return this.machine.state;
  }

  /** @returns The selected edition, if any. */
  get edition(): Edition | undefined {
    return this.current.edition;
  }

  /** @returns The card in play or just revealed, if any. */
  get card(): Card | undefined {
    return this.current.card;
  }

  /** @returns Whether the round clock is paused. */
  get isPaused(): boolean {
    return this.timer.isPaused;
  }

  /**
   * Pause or resume the round clock for a named reason (hidden page, open dialog).
   * The clock runs only when no reason holds it.
   * @param reason - Why.
   * @param paused - Hold (true) or release (false).
   */
  hold(reason: string, paused: boolean): void {
    if (paused) {
      this.held.add(reason);
      this.timer.pause(reason);
    } else {
      this.held.delete(reason);
      this.timer.resume(reason);
    }
  }

  /** The action button: Play, Give Up, Next Card, Try Again or Retry, depending on state. */
  action(): void {
    switch (this.machine.state) {
      case "ready":
      case "revealed":
      case "cardError":
        void this.nextCard();
        break;
      case "guessing":
        this.reveal(false);
        break;
      case "editionError":
        if (this.current.edition) void this.selectEdition(this.current.edition.id);
        break;
      default:
        break;
    }
  }

  /**
   * The player's text changed; a correct guess ends the round.
   * @param text - Current guess.
   */
  guess(text: string): void {
    const card = this.current.card;
    if (this.machine.state === "guessing" && card && isCorrect(text, card)) this.reveal(true);
  }

  /**
   * Load an edition. A newer call wins over an older one; an unfinished round is abandoned unscored.
   * @param id - Edition id.
   */
  async selectEdition(id: string): Promise<void> {
    const edition = this.opts.editions.find((e) => e.id === id);
    if (!edition) return;
    this.upcoming?.loads.abort();
    this.upcoming = undefined;
    const controller = this.freshLoads();
    this.current = { edition };
    this.machine.go("loadingEdition");
    const token = this.machine.token;
    // One controller covers replacement and the timeout (AbortSignal.any needs Safari 17.4+).
    const timeout = setTimeout(
      () => controller.abort(new Error("Edition load timed out")),
      this.opts.editionTimeoutMs,
    );
    try {
      const { signal } = controller;
      const [pack, frame] = await Promise.all([
        this.opts.loaders.pack(edition, signal),
        this.opts.loaders.image(this.opts.loaders.frameUrl(edition), this.opts.editionTimeoutMs, signal),
      ]);
      if (!this.machine.isCurrent(token)) return;
      this.current.pack = pack;
      this.current.deck = new Deck(pack.cards, this.opts.random);
      this.opts.view.edition(edition, pack, frame);
      this.machine.go("ready");
    } catch {
      // Stop whichever download is still running (e.g. the pack, when the frame failed first).
      controller.abort();
      if (this.machine.isCurrent(token)) this.machine.go("editionError");
    } finally {
      clearTimeout(timeout);
    }
  }

  /** Deal the next card and load its artwork. */
  async nextCard(): Promise<void> {
    const { deck } = this.current;
    if (!deck) return;
    const upcoming = this.upcoming;
    this.upcoming = undefined;
    const { signal } = this.freshLoads(upcoming?.loads);
    const card = upcoming?.card ?? deck.next();
    this.current.card = card;
    this.machine.go("loadingCard");
    const token = this.machine.token;
    try {
      if (!card.artCrop) throw new Error(`${card.name} has no artwork URI`);
      // Promote an in-flight download too. A failed speculative request gets a normal retry.
      const cached = upcoming ? await upcoming.art : undefined;
      if (!this.machine.isCurrent(token)) return;
      const art = cached ?? (await this.opts.loaders.image(card.artCrop, this.opts.imageTimeoutMs, signal));
      if (!this.machine.isCurrent(token)) return;
      this.opts.view.clue(card, art);
      this.machine.go("guessing");
      this.preload(deck);
    } catch {
      if (this.machine.isCurrent(token)) this.machine.go("cardError");
    }
  }

  /**
   * End the round, show the answer, then load the full card.
   * @param correct - Whether the player named the card.
   */
  reveal(correct: boolean): void {
    const card = this.current.card;
    if (this.machine.state !== "guessing" || !card) return;
    this.stats.record(correct);
    this.machine.go("revealed");
    const token = this.machine.token;
    this.opts.view.answer(card, correct);
    this.opts.view.score(this.stats);
    // Saved totals already distinguish a new eight-card run from continuous play.
    if (this.stats.answered === this.stats.gradeAfter) {
      const rank = this.stats.rank;
      if (rank) this.opts.view.rankEarned(rank, this.stats);
    }
    if (!card.image) return;
    this.opts.loaders
      .image(card.image, this.opts.imageTimeoutMs, this.loads.signal)
      .then((image) => {
        if (this.machine.isCurrent(token)) this.opts.view.fullCard(card, image);
      })
      // The answer and the next round stay available if the reveal image is offline.
      .catch(() => {});
  }

  private preload(deck: Deck<Card>): void {
    if (!this.current.pack || this.current.pack.cards.length < 2) return;
    const card = deck.next();
    const loads = new AbortController();
    const art = card.artCrop
      ? this.opts.loaders.image(card.artCrop, this.opts.imageTimeoutMs, loads.signal).catch(() => undefined)
      : Promise.resolve(undefined);
    this.upcoming = { card, loads, art };
  }

  private freshLoads(next = new AbortController()): AbortController {
    this.loads.abort();
    this.loads = next;
    return this.loads;
  }

  private onState(state: GameState) {
    if (state !== "guessing") this.timer.stop();
    this.opts.view.state(state);
    if (state === "guessing") {
      this.timer.start();
      for (const reason of this.held) this.timer.pause(reason);
    }
  }
}
