/** Every state the game can be in. */
export type GameState =
  | "idle"
  | "loadingEdition"
  | "editionError"
  | "ready"
  | "loadingCard"
  | "cardError"
  | "guessing"
  | "revealed";

/** Legal transitions; anything else is a programming error. */
const transitions: Record<GameState, readonly GameState[]> = {
  idle: ["loadingEdition"],
  loadingEdition: ["ready", "editionError", "loadingEdition"],
  editionError: ["loadingEdition"],
  ready: ["loadingCard", "loadingEdition"],
  loadingCard: ["guessing", "cardError", "loadingEdition"],
  cardError: ["loadingCard", "loadingEdition"],
  guessing: ["revealed", "loadingEdition"],
  revealed: ["loadingCard", "loadingEdition"],
};

/**
 * @param from - Current state.
 * @param to - Requested state.
 * @returns Whether the transition is allowed.
 */
export function canTransition(from: GameState, to: GameState): boolean {
  return transitions[from].includes(to);
}

/**
 * Holds the current state and a generation token. Async work captures the token when it starts
 * and drops its result if the token has moved on, so a slow edition or image load can never
 * overwrite newer state.
 */
export class StateMachine {
  private current: GameState = "idle";
  private generation = 0;

  /** @param onChange - Called after every successful transition. */
  constructor(private readonly onChange: (state: GameState, previous: GameState) => void) {}

  /** @returns The current state. */
  get state(): GameState {
    return this.current;
  }

  /** @returns The current token; changes on every transition. */
  get token(): number {
    return this.generation;
  }

  /**
   * @param token - A token captured earlier.
   * @returns Whether no transition has happened since.
   */
  isCurrent(token: number): boolean {
    return token === this.generation;
  }

  /**
   * Move to a new state.
   * @param to - Target state.
   * @throws If the transition is not allowed.
   */
  go(to: GameState): void {
    const from = this.current;
    if (!canTransition(from, to)) throw new Error(`Illegal transition ${from} → ${to}`);
    this.current = to;
    this.generation++;
    this.onChange(to, from);
  }
}
