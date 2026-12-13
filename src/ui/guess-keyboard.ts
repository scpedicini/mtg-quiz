import { BOTTOM, LETTERS, SYMBOLS } from "./keys.ts";

const touchPointer = matchMedia("(any-pointer: coarse)");

/** @returns Whether the device reports a touchscreen (a guess; see the KB keyboard doc). */
export function hasTouchInput(): boolean {
  return touchPointer.matches || navigator.maxTouchPoints > 0;
}

/** Controls returned by {@link createGuessKeyboard}. */
export interface GuessKeyboard {
  /** Enable typing (a round is in progress) or disable it. */
  setEnabled(enabled: boolean): void;
  /** Whether touch typing (on-screen keys, read-only display) is active. */
  readonly touchMode: boolean;
}

/** Elements that keep every key typed into them. */
const TEXT_TARGETS = "select, input, textarea, dialog, [contenteditable]";
/** Elements Space activates (so it isn't typed). */
const SPACE_TARGETS = "button, a[href], summary";

/**
 * Connect the on-screen keys to the guess input.
 * Keys type on `pointerdown` per finger (overlapping two-thumb taps send no `click`), and
 * keyboard/assistive activation arrives as a pointer-less `click`.
 *
 * Touch mode: keys edit at the end of the text and nothing is focused, so the system keyboard
 * stays closed. The first hardware key switches to the real input (focused, with that character
 * typed once); a finger tap on the field or a trigger switches back.
 * @param input - The guess input (the value lives here in both modes).
 * @param keyboard - Empty container for the keys.
 * @param triggers - Controls whose finger taps switch to touch mode (the field, the action button).
 * @param onModeChange - Called after the mode changes.
 * @returns Controls for the current round.
 */
export function createGuessKeyboard(
  input: HTMLInputElement,
  keyboard: HTMLElement,
  triggers: HTMLElement[] = [],
  onModeChange: (touch: boolean) => void = () => {},
): GuessKeyboard {
  let symbolMode = false;
  let enabled = false;
  let touchMode = hasTouchInput();
  let repeatTimer: ReturnType<typeof setTimeout> | undefined;
  const root = document.documentElement;

  const stopRepeat = () => clearTimeout(repeatTimer);

  function setMode(touch: boolean) {
    const changed = touch !== touchMode;
    touchMode = touch;
    stopRepeat();
    if (touch) root.classList.add("touch-layout");
    root.classList.toggle("hardware-input", !touch);
    input.readOnly = !enabled;
    if (touch && document.activeElement === input) input.blur();
    if (changed) onModeChange(touch);
  }

  touchPointer.addEventListener("change", () => {
    root.classList.toggle("touch-layout", hasTouchInput());
    setMode(hasTouchInput());
  });
  // A hybrid device may report a mouse even when a finger starts the round.
  for (const control of triggers) {
    control.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch" || event.pointerType === "pen") setMode(true);
    });
  }

  // A hardware key while touch typing: switch to the real input and type that key once.
  document.addEventListener("keydown", (event) => {
    if (!enabled || !touchMode || event.defaultPrevented) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229) return;
    if (event.key !== "Backspace" && [...event.key].length !== 1) return;
    const target = event.target as Element | null;
    if (target?.closest?.(TEXT_TARGETS)) return;
    if (event.key === " " && target?.closest?.(SPACE_TARGETS)) return;
    event.preventDefault();
    setMode(false);
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
    edit(event.key);
  });

  function render() {
    const rows = [...(symbolMode ? SYMBOLS : LETTERS), BOTTOM];
    keyboard.replaceChildren();
    for (const keys of rows) {
      const row = document.createElement("div");
      row.className = "key-row";
      for (const key of typeof keys === "string" ? [...keys] : keys) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.key = key;
        button.disabled = !enabled;
        if (key === "layer") {
          button.textContent = symbolMode ? "ABC" : "123";
          button.setAttribute("aria-label", symbolMode ? "Show letters" : "Show numbers and symbols");
        } else if (key === "Backspace") {
          button.textContent = "⌫";
          button.setAttribute("aria-label", "Backspace");
        } else if (key === " ") {
          button.textContent = "Space";
        } else {
          button.textContent = key.toUpperCase();
        }
        row.append(button);
      }
      keyboard.append(row);
    }
  }

  /** @param key - Character(s) to insert at the caret, or "Backspace". */
  function edit(key: string) {
    let start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    if (key === "Backspace" && start === end) start = Math.max(0, start - 1);
    input.setRangeText(key === "Backspace" ? "" : key, start, end, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function press(button: HTMLButtonElement) {
    const key = button.dataset.key ?? "";
    if (key === "layer") {
      const keepFocus = document.activeElement === button;
      symbolMode = !symbolMode;
      render();
      if (keepFocus)
        keyboard.querySelector<HTMLButtonElement>('[data-key="layer"]')?.focus({ preventScroll: true });
    } else {
      if (touchMode) {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      } else {
        input.focus({ preventScroll: true });
      }
      edit(key);
    }
  }

  keyboard.addEventListener("pointerdown", (event) => {
    const button = (event.target as Element).closest("button");
    if (!enabled || !button || event.button !== 0) return;
    event.preventDefault();
    stopRepeat();
    press(button);
    if (button.dataset.key === "Backspace") {
      const repeat = () => {
        if (!enabled || !input.value) return;
        edit("Backspace");
        repeatTimer = setTimeout(repeat, 75);
      };
      repeatTimer = setTimeout(repeat, 450);
    }
  });
  // WebKit synthesizes mouse focus after touchend even when pointerdown was cancelled.
  for (const name of ["touchstart", "touchmove"] as const) {
    keyboard.addEventListener(name, (event) => event.preventDefault(), { passive: false });
  }
  keyboard.addEventListener("mousedown", (event) => event.preventDefault());
  keyboard.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    // Hardware-keyboard and screen-reader activation: a click with no pointer.
    if (enabled && button && event.detail === 0 && !(event as PointerEvent).pointerType) press(button);
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture", "blur", "resize"] as const) {
    window.addEventListener(name, stopRepeat);
  }
  input.addEventListener("blur", stopRepeat);
  keyboard.addEventListener("contextmenu", (event) => event.preventDefault());

  render();
  setMode(touchMode);
  return {
    setEnabled(active: boolean) {
      enabled = active;
      if (!active && symbolMode) {
        symbolMode = false;
        render();
      }
      for (const button of keyboard.querySelectorAll("button")) button.disabled = !enabled;
      setMode(touchMode);
    },
    get touchMode() {
      return touchMode;
    },
  };
}
