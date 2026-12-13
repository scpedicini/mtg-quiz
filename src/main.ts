import { editions, frameUrl, loadPack, rankings, setIconUrl } from "./data/editions.ts";
import { GameController, type GameView } from "./game/controller.ts";
import { suggestionName } from "./game/match.ts";
import type { GameState } from "./game/state.ts";
import { logger } from "./logger.ts";
import { CardStage } from "./render/card-stage.ts";
import { loadImage } from "./render/images.ts";
import { createEditionPicker } from "./ui/edition-picker.ts";
import { createGuessField } from "./ui/guess-field.ts";
import { createGuessKeyboard } from "./ui/guess-keyboard.ts";
import { createSuggestions } from "./ui/suggestions.ts";

/**
 * @param selector - CSS selector that must match.
 * @returns The element.
 */
function $<T extends HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
}

const ui = {
  infoButton: $<HTMLButtonElement>("#info-btn"),
  info: $<HTMLElement>("#info"),
  infoDialog: $<HTMLDialogElement>("#info-dialog"),
  rankDialog: $<HTMLDialogElement>("#rank-dialog"),
  again: $<HTMLButtonElement>("#play-again"),
  forever: $<HTMLButtonElement>("#play-forever"),
  timer: $<HTMLElement>("#timer-bar"),
  field: $<HTMLElement>("#field"),
  input: $<HTMLInputElement>("#UserInput"),
  display: $<HTMLElement>("#guess-display"),
  action: $<HTMLButtonElement>("#ActionBtn"),
  status: $<HTMLElement>("#round-status"),
  suggestions: $<HTMLElement>("#suggestions"),
  keyboard: $<HTMLElement>("#guess-keyboard"),
  rankHeader: $<HTMLElement>("#ranking-header"),
  rankTitle: $<HTMLElement>("#ranking-position"),
  rankText: $<HTMLElement>("#ranking-desc"),
  reset: $<HTMLButtonElement>("#reset-score"),
};

const stage = new CardStage({
  stage: $("#card-stage"),
  card: $("#card"),
  face: $("#card-face"),
  frame: $<HTMLImageElement>("#card .frame"),
  art: $<HTMLImageElement>("#card .art"),
  full: $<HTMLImageElement>("#card .full"),
  spinner: $("#spinner"),
  link: $<HTMLAnchorElement>("#card-link"),
});
const field = createGuessField(ui.field, ui.input, ui.display);
const keyboard = createGuessKeyboard(
  ui.input,
  ui.keyboard,
  [ui.field, ui.action, ui.again, ui.forever],
  () => {
    updatePrompt();
    field.typing(game.state === "guessing" && keyboard.touchMode);
  },
);
const suggestions = createSuggestions(ui.input, ui.suggestions, () => keyboard.touchMode);
const picker = createEditionPicker(
  {
    trigger: $<HTMLButtonElement>("#EditionBox"),
    triggerName: $("#edition-name"),
    triggerIcon: $("#edition-icon"),
    dialog: $<HTMLDialogElement>("#edition-dialog"),
    filter: $<HTMLInputElement>("#edition-filter"),
    jump: $(".picker-jump"),
    list: $("#edition-list"),
    empty: $(".picker-empty"),
  },
  editions,
  setIconUrl,
  {
    // The round clock waits while the picker is open; choosing another edition abandons the round.
    onOpen: () => game.hold("picker", true),
    onClose: () => game.hold("picker", false),
    onChoose(id) {
      picker.setCurrent(id);
      void game.selectEdition(id);
    },
  },
);

/** The button keeps the label of what it will do next; while loading it is just disabled. */
const actionLabels: Record<GameState, string> = {
  idle: "Play",
  loadingEdition: "Play",
  editionError: "Retry",
  ready: "Play",
  loadingCard: "Give Up",
  cardError: "Try Again",
  guessing: "Give Up",
  revealed: "Next Card",
};

/** Placeholder text for the current state and input mode. */
function updatePrompt() {
  const prompts: Partial<Record<GameState, string>> = {
    loadingEdition: "Loading edition…",
    editionError: "Edition unavailable",
    ready: "Press Play",
    loadingCard: "Loading artwork…",
    cardError: "Artwork unavailable",
    guessing: "Name this card",
  };
  const prompt = prompts[game.state];
  if (prompt !== undefined) field.placeholder(prompt);
}

/** Seconds per round, for the timer's accessible value. */
const ROUND_SECONDS = 12;

/** Seconds left when the timer starts to pulse. */
const URGENT_SECONDS = 3;

/**
 * Set the timer bar. The accessible value changes once per second, not on every tick.
 * @param fraction - Share of the round left (1 = full).
 * @param level - Colour band.
 */
function setTimer(fraction: number, level: "full" | "ok" | "warn" | "low") {
  ui.timer.style.transform = `scaleX(${fraction})`;
  ui.timer.dataset.level = level;
  ui.timer.toggleAttribute("data-urgent", level !== "full" && fraction * ROUND_SECONDS <= URGENT_SECONDS);
  const seconds = String(Math.ceil(fraction * ROUND_SECONDS));
  if (ui.timer.getAttribute("aria-valuenow") !== seconds) {
    ui.timer.setAttribute("aria-valuenow", seconds);
    ui.timer.setAttribute("aria-valuetext", `${seconds} seconds`);
  }
}

const view: GameView<HTMLImageElement> = {
  state(state) {
    logger.log(`State → ${state}`);
    const busy = state === "idle" || state === "loadingEdition" || state === "loadingCard";
    const guessing = state === "guessing";
    ui.action.textContent = actionLabels[state];
    ui.action.disabled = busy;
    // A slow edition can be superseded: the controller ignores the stale load.
    picker.setEnabled(state !== "idle");
    keyboard.setEnabled(guessing);
    suggestions.setEnabled(guessing);
    field.typing(guessing && keyboard.touchMode);
    if (state !== "revealed") field.result(null);
    if (!guessing) ui.timer.removeAttribute("data-urgent");
    if (state === "loadingEdition" || state === "loadingCard") field.set("");
    updatePrompt();

    switch (state) {
      case "loadingEdition":
        stage.clear();
        stage.spinner(true);
        ui.status.textContent = "Loading edition…";
        setTimer(1, "full");
        break;
      case "editionError":
        stage.spinner(false);
        ui.status.textContent = "Couldn’t load this edition. Try again.";
        break;
      case "ready":
        stage.spinner(false);
        ui.status.textContent = `${game.edition?.name ?? "Edition"} ready. Press Play.`;
        break;
      case "loadingCard":
        stage.clear();
        stage.spinner(true);
        ui.status.textContent = "";
        setTimer(1, "full");
        break;
      case "cardError":
        stage.spinner(false);
        ui.status.textContent = "Couldn’t load this card. Try another.";
        break;
      case "guessing":
        stage.spinner(false);
        ui.status.textContent = `New card. You have ${ROUND_SECONDS} seconds.`;
        if (!keyboard.touchMode) ui.input.focus({ preventScroll: true });
        break;
      case "revealed":
      case "idle":
        break;
    }
  },
  edition(edition, pack, frame) {
    stage.setEdition(edition, frame);
    suggestions.setNames(pack.cards.map(suggestionName));
  },
  clue(_card, art) {
    stage.clue(art);
  },
  answer(card, correct) {
    field.result({ name: card.name, correct });
    stage.answer(card);
    ui.status.textContent = `${correct ? "Correct!" : "Answer:"} ${card.name}`;
    ui.action.focus({ preventScroll: true });
  },
  fullCard(_card, image) {
    stage.reveal(image);
  },
  tick(fraction) {
    setTimer(fraction, fraction < 0.3 ? "low" : fraction < 0.5 ? "warn" : "ok");
  },
  rankEarned(rank, stats) {
    $("#earned-rank").textContent = rank.Name;
    $("#earned-description").textContent = rank.Description;
    $("#earned-accuracy").textContent = `${stats.accuracy}%`;
    $("#earned-tally").textContent = `${stats.correct}\u00a0of\u00a0${stats.answered} correct`;
    ui.rankDialog.showModal();
    ui.rankDialog.scrollTop = 0;
  },
  score(stats) {
    ui.reset.hidden = stats.answered === 0;
    const rank = stats.rank;
    if (rank) {
      ui.rankHeader.textContent = `Your Accuracy: ${stats.accuracy}% · ${stats.correct} of ${stats.answered} correct`;
      ui.rankTitle.textContent = rank.Name;
      ui.rankText.textContent = rank.Description;
    } else {
      ui.rankHeader.textContent = "Your Rank";
      ui.rankTitle.textContent = "Unknown";
      ui.rankText.textContent = `Play ${stats.roundsUntilRank} more round${stats.roundsUntilRank === 1 ? "" : "s"} to earn your first rank.`;
    }
  },
};

const game = new GameController<HTMLImageElement>({
  editions,
  rankings,
  roundMs: ROUND_SECONDS * 1000,
  view,
  loaders: {
    pack: loadPack,
    image: loadImage,
    frameUrl: (edition) => frameUrl(edition.frame.blank),
  },
});

/** On touch screens the info panel opens in a dialog; the round clock waits while it's open. */
function openInfo() {
  ui.infoDialog.querySelector(".dialog-body")?.append(ui.info);
  game.hold("dialog", true);
  ui.infoDialog.showModal();
}

function init() {
  game.stats.connect(() => window.localStorage);
  view.score(game.stats);
  ui.again.addEventListener("click", () => {
    ui.rankDialog.close();
    game.stats.reset();
    view.score(game.stats);
    ui.action.click();
  });
  ui.forever.addEventListener("click", () => {
    ui.rankDialog.close();
    ui.action.click();
  });
  ui.reset.addEventListener("click", () => {
    game.hold("reset", true);
    try {
      if (window.confirm("Reset your score and rank on this browser?")) {
        game.stats.reset();
        view.score(game.stats);
        ui.rankHeader.focus({ preventScroll: true });
      }
    } finally {
      game.hold("reset", false);
    }
  });
  ui.action.addEventListener("click", () => {
    stage.finish();
    game.action();
  });
  ui.input.addEventListener("input", () => game.guess(ui.input.value));
  document.addEventListener("keydown", (event) => {
    // Enter starts the next round from anywhere that isn't a control.
    const target = event.target as Element | null;
    if (
      event.key === "Enter" &&
      game.state === "revealed" &&
      !ui.rankDialog.open &&
      !target?.closest("button, select, a, dialog")
    ) {
      event.preventDefault();
      ui.action.click();
    }
  });
  ui.infoButton.addEventListener("click", openInfo);
  ui.infoDialog.addEventListener("close", () => {
    $(".app").append(ui.info);
    game.hold("dialog", false);
  });
  // Don't let a hidden tab or a switched-away app run the clock down.
  document.addEventListener("visibilitychange", () => game.hold("hidden", document.hidden));
  game.hold("hidden", document.hidden);

  const first = editions[Math.floor(Math.random() * editions.length)];
  if (!first) throw new Error("No playable editions");
  picker.setCurrent(first.id);
  void game.selectEdition(first.id);
}

init();
