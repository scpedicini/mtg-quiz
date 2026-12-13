/** Names longer than this show in a smaller font (on two lines if needed) when revealed. */
const LONG_NAME = 26;

/** Controls returned by {@link createGuessField}. */
export interface GuessField {
  /** @returns The current guess text. */
  readonly value: string;
  /** Replace the text without counting it as player input. */
  set(value: string): void;
  /** Text shown while the field is empty. */
  placeholder(text: string): void;
  /** Show the blinking caret on the touch display (a round is in progress). */
  typing(active: boolean): void;
  /** Show the round's answer in the field, or clear the result. */
  result(answer: { name: string; correct: boolean } | null): void;
}

/**
 * The guess field. The `<input>` holds the value. With a hardware keyboard it's a normal text
 * field. On touch it's hidden, and a read-only display mirrors it: never focused, so the system
 * keyboard never opens. At the end of a round the display shows the answer in every mode.
 * @param field - Wrapper element (carries the result state).
 * @param input - The real text input.
 * @param display - The read-only display (`role="textbox"`, `aria-readonly="true"`).
 * @returns Controls.
 */
export function createGuessField(
  field: HTMLElement,
  input: HTMLInputElement,
  display: HTMLElement,
): GuessField {
  const text = display.querySelector<HTMLElement>(".guess-text") ?? display;
  let shown: { name: string; correct: boolean } | null = null;

  function sync() {
    const value = shown ? shown.name : input.value;
    const empty = value === "";
    text.textContent = empty ? input.placeholder : value;
    display.classList.toggle("empty", empty);
    if (empty) display.setAttribute("aria-placeholder", input.placeholder);
    else display.removeAttribute("aria-placeholder");
    // Like a text input, keep the newest letters in view while typing.
    if (!shown) text.scrollLeft = text.scrollWidth;
  }

  input.addEventListener("input", sync);
  // A tap on the display does nothing but (elsewhere) switch to touch mode: it mustn't move focus.
  for (const name of ["pointerdown", "mousedown"] as const) {
    display.addEventListener(name, (event) => event.preventDefault());
  }
  sync();

  return {
    get value() {
      return input.value;
    },
    set(value) {
      input.value = value;
      sync();
    },
    placeholder(value) {
      input.placeholder = value;
      sync();
    },
    typing(active) {
      field.classList.toggle("typing", active);
    },
    result(answer) {
      shown = answer;
      if (answer) field.dataset.result = answer.correct ? "correct" : "wrong";
      else delete field.dataset.result;
      field.classList.toggle("long", !!answer && answer.name.length > LONG_NAME);
      sync();
      // A shorter answer that still wraps past the field (a narrow field) gets the smaller size too.
      if (answer && display.scrollHeight > display.clientHeight + 1) field.classList.add("long");
      // An answer that doesn't fit scrolls, so keyboard users must be able to reach it.
      if (answer && display.scrollHeight > display.clientHeight + 1) display.tabIndex = 0;
      else display.removeAttribute("tabindex");
    },
  };
}
