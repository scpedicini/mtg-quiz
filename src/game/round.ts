/**
 * Deals cards in random order without repeats until every card has been shown,
 * then reshuffles. The last card of one cycle is never the first of the next.
 */
export class Deck<T> {
  private order: number[] = [];
  private last = -1;

  /**
   * @param items - Cards to deal.
   * @param random - Source of randomness in [0, 1); injectable for tests.
   */
  constructor(
    private readonly items: readonly T[],
    private readonly random: () => number = Math.random,
  ) {
    if (items.length === 0) throw new Error("Deck needs at least one item");
  }

  /** @returns The next card. */
  next(): T {
    if (this.order.length === 0) this.shuffle();
    const index = this.order.pop() as number;
    this.last = index;
    return this.items[index] as T;
  }

  /** @returns Cards left before the deck reshuffles. */
  get remaining(): number {
    return this.order.length;
  }

  private shuffle() {
    const order = this.items.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [order[i], order[j]] = [order[j] as number, order[i] as number];
    }
    // order is consumed from the end; avoid dealing the previous card twice in a row.
    if (order.length > 1 && order[order.length - 1] === this.last) {
      [order[0], order[order.length - 1]] = [order[order.length - 1] as number, order[0] as number];
    }
    this.order = order;
  }
}

/** Callbacks for {@link RoundTimer}. */
export interface TimerEvents {
  /** Called about every tick with the remaining fraction (1 → 0). */
  onTick: (fraction: number, remainingMs: number) => void;
  /** Called once when time runs out. */
  onExpire: () => void;
}

/**
 * A pausable countdown. Time is measured with `performance.now()`, so Vitest fake timers
 * and Playwright's `page.clock` can drive it.
 */
export class RoundTimer {
  private remaining = 0;
  private startedAt = 0;
  private handle: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private pauses = new Set<string>();

  /**
   * @param durationMs - Length of a round.
   * @param events - Tick and expiry callbacks.
   * @param tickMs - How often to report progress.
   */
  constructor(
    private readonly durationMs: number,
    private readonly events: TimerEvents,
    private readonly tickMs = 100,
  ) {}

  /** Start a fresh countdown (cancels any running one and clears pauses). */
  start(): void {
    this.stop();
    this.remaining = this.durationMs;
    this.pauses.clear();
    this.running = true;
    this.resumeClock();
  }

  /** Cancel without firing `onExpire`. */
  stop(): void {
    this.running = false;
    this.pauses.clear();
    if (this.handle !== undefined) clearTimeout(this.handle);
    this.handle = undefined;
  }

  /**
   * Pause for a named reason (e.g. "hidden", "dialog"). The clock resumes when every reason is released.
   * @param reason - Pause reason.
   */
  pause(reason: string): void {
    if (!this.running) return;
    if (this.pauses.size === 0) this.freeze();
    this.pauses.add(reason);
  }

  /** @param reason - The reason given to {@link pause}. */
  resume(reason: string): void {
    if (!this.running || !this.pauses.delete(reason) || this.pauses.size > 0) return;
    this.resumeClock();
  }

  /** @returns Whether a countdown is in progress (paused or not). */
  get isRunning(): boolean {
    return this.running;
  }

  /** @returns Whether the countdown is currently paused. */
  get isPaused(): boolean {
    return this.pauses.size > 0;
  }

  private freeze() {
    this.remaining = Math.max(0, this.remaining - (performance.now() - this.startedAt));
    if (this.handle !== undefined) clearTimeout(this.handle);
    this.handle = undefined;
  }

  private resumeClock() {
    this.startedAt = performance.now();
    this.tick();
  }

  private tick = () => {
    if (!this.running || this.pauses.size > 0) return;
    const left = Math.max(0, this.remaining - (performance.now() - this.startedAt));
    this.events.onTick(left / this.durationMs, left);
    if (left <= 0) {
      this.running = false;
      this.handle = undefined;
      this.events.onExpire();
      return;
    }
    this.handle = setTimeout(this.tick, Math.min(this.tickMs, left));
  };
}
