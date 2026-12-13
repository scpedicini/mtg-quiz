import type { Ranking } from "../types.ts";

const SCORE_KEY = "mtg-quiz:score:v1";
type ScoreStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Score and rank lookup. Only the counts are stored, so changes to rankings still apply. */
export class Stats {
  private readonly rankings: Ranking[];
  private storage?: ScoreStorage;
  answered = 0;
  correct = 0;

  /**
   * @param rankings - Ranks in any order; sorted here by descending MinScore.
   * @param gradeAfter - Rounds needed before a rank is shown.
   */
  constructor(
    rankings: readonly Ranking[],
    readonly gradeAfter = 8,
  ) {
    this.rankings = [...rankings].sort((a, b) => b.MinScore - a.MinScore);
  }

  /**
   * Restore this browser's score, falling back to in-memory play when storage is blocked.
   * @param getStorage - Accessor because even reading window.localStorage can throw.
   */
  connect(getStorage: () => ScoreStorage): void {
    try {
      this.storage = getStorage();
      this.restore();
    } catch {
      this.storage = undefined;
    }
  }

  private restore(): void {
    if (!this.storage) return;
    const raw = this.storage.getItem(SCORE_KEY);
    let saved: { answered: number; correct: number } | null = null;
    try {
      if (raw) saved = JSON.parse(raw);
    } catch {
      // A corrupt entry is replaced the next time a round is scored.
    }
    if (
      saved &&
      Number.isSafeInteger(saved.answered) &&
      Number.isSafeInteger(saved.correct) &&
      saved.correct >= 0 &&
      saved.correct <= saved.answered &&
      saved.answered < Number.MAX_SAFE_INTEGER
    ) {
      this.answered = saved.answered;
      this.correct = saved.correct;
    } else {
      this.correct = this.answered = 0;
    }
  }

  /** Clear the tally without touching the current round or other site data. */
  reset(): void {
    this.answered = this.correct = 0;
    try {
      this.storage?.removeItem(SCORE_KEY);
    } catch {
      this.storage = undefined;
    }
  }

  /** @param wasCorrect - Whether the round was answered correctly. */
  record(wasCorrect: boolean): void {
    // Another tab may have completed a round or reset the score since this one started.
    try {
      this.restore();
    } catch {
      this.storage = undefined;
    }
    this.answered++;
    if (wasCorrect) this.correct++;
    try {
      this.storage?.setItem(SCORE_KEY, JSON.stringify({ answered: this.answered, correct: this.correct }));
    } catch {
      this.storage = undefined;
    }
  }

  /** @returns Accuracy as a whole percentage, or `null` before any round. */
  get accuracy(): number | null {
    return this.answered ? Math.round((this.correct / this.answered) * 100) : null;
  }

  /** @returns Rounds still needed before a rank is assigned. */
  get roundsUntilRank(): number {
    return Math.max(0, this.gradeAfter - this.answered);
  }

  /** @returns The player's rank once enough rounds are played, else `null`. */
  get rank(): Ranking | null {
    const accuracy = this.accuracy;
    if (accuracy === null || this.roundsUntilRank > 0) return null;
    return (
      this.rankings.find((r) => accuracy >= r.MinScore) ?? this.rankings[this.rankings.length - 1] ?? null
    );
  }
}
