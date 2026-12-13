import { Suggester } from "../game/match.ts";

/** Controls returned by {@link createSuggestions}. */
export interface Suggestions {
  /** Replace the candidate names (on edition change). */
  setNames(names: readonly string[]): void;
  /** Turn suggestions on for a round, or off (also clears them). */
  setEnabled(enabled: boolean): void;
  /** Remove any shown suggestions. */
  clear(): void;
}

/**
 * Card-name suggestions in a fixed-height strip above the keyboard (replaces typeahead.js).
 * Chips commit on `click`, so a swipe across the strip doesn't pick a name; `pointerdown` and
 * `mousedown` are cancelled only so the field keeps focus. On a hardware keyboard, Tab
 * completes to the top suggestion when that changes the text, and otherwise moves focus on.
 * @param input - The guess field.
 * @param container - Element that holds the suggestion chips.
 * @param isTouch - Whether the touch layout is active (Tab completion is desktop only).
 * @returns Controls.
 */
export function createSuggestions(
  input: HTMLInputElement,
  container: HTMLElement,
  isTouch: () => boolean,
): Suggestions {
  let suggester = new Suggester([]);
  let enabled = false;
  let current: string[] = [];
  const list = document.createElement("div");
  list.className = "suggestion-list";
  container.replaceChildren(list);

  function render(names: string[]) {
    current = names;
    list.replaceChildren(
      ...names.map((name) => {
        const button = document.createElement("button");
        button.type = "button";
        button.tabIndex = -1;
        button.className = "suggestion";
        button.textContent = name;
        button.dataset.name = name;
        return button;
      }),
    );
    container.scrollLeft = 0;
  }

  function choose(name: string) {
    input.value = name;
    input.setSelectionRange(name.length, name.length);
    render([]);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  input.addEventListener("input", () => {
    if (!enabled) return;
    const names = suggester.suggest(input.value);
    // Don't offer the exact text that is already typed.
    render(names.length === 1 && names[0] === input.value ? [] : names);
  });

  input.addEventListener("keydown", (event) => {
    const [top] = current;
    if (!enabled || isTouch() || event.key !== "Tab" || event.shiftKey || !top || top === input.value) return;
    event.preventDefault();
    choose(top);
  });

  // Keep focus (and the desktop caret) in the field while a chip is pressed.
  const keepFocus = (event: Event) => {
    if ((event.target as Element).closest("button[data-name]")) event.preventDefault();
  };
  container.addEventListener("pointerdown", keepFocus);
  container.addEventListener("mousedown", keepFocus);
  container.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-name]");
    if (enabled && button) choose(button.dataset.name ?? "");
  });

  render([]);
  return {
    setNames(names) {
      suggester = new Suggester(names);
      render([]);
    },
    setEnabled(value) {
      enabled = value;
      if (!value) render([]);
    },
    clear() {
      render([]);
    },
  };
}
