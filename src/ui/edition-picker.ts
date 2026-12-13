import type { Edition } from "../types.ts";
import { type EditionGroup, groupEditions, matchesFilter, releaseYear } from "./edition-groups.ts";

/** Id of the "Random edition" option. */
const RANDOM = "random";
/** Rows moved by Page Up / Page Down. */
const PAGE = 8;
/** Type-ahead: letters typed within this many milliseconds build one prefix. */
const TYPE_AHEAD_MS = 600;

/** Elements making up the picker. */
export interface PickerElements {
  /** The button showing the current edition; opens the picker. */
  trigger: HTMLButtonElement;
  /** Where the trigger shows the current edition's name. */
  triggerName: HTMLElement;
  /** Where the trigger shows the current edition's symbol. */
  triggerIcon: HTMLElement;
  dialog: HTMLDialogElement;
  /** Filter box (shown only with a hardware keyboard layout). */
  filter: HTMLInputElement;
  /** "Jump to group" chips (shown only on touch layouts). */
  jump: HTMLElement;
  /** The `role="listbox"`. */
  list: HTMLElement;
  /** A `role="status"` region that says when the filter matches nothing. */
  empty: HTMLElement;
}

/** What the picker tells its owner. */
export interface PickerEvents {
  /** The picker opened (the round clock should wait). */
  onOpen(): void;
  /** The picker closed. */
  onClose(): void;
  /** The player chose an edition other than the current one. */
  onChoose(id: string): void;
}

/** The edition picker's controls. */
export interface EditionPicker {
  /** @param id - Show this edition as the current one. */
  setCurrent(id: string): void;
  /** @param on - Allow opening the picker. */
  setEnabled(on: boolean): void;
  /** Open the picker (no-op while disabled). */
  open(): void;
}

/**
 * The MTG-styled edition picker: a trigger button and a modal dialog holding a listbox of
 * editions grouped by set type. Hardware keyboards get a filter box, arrows, Home/End and
 * Enter; touch layouts get "jump to group" chips instead of a text box, so no system keyboard
 * opens. Letters typed on the list jump to the next edition starting with them.
 * @param el - The picker's elements.
 * @param editions - Playable editions.
 * @param iconUrl - URL of an edition's set symbol, if it has one.
 * @param events - Callbacks.
 * @returns The picker's controls.
 */
export function createEditionPicker(
  el: PickerElements,
  editions: readonly Edition[],
  iconUrl: (edition: Edition) => string | undefined,
  events: PickerEvents,
): EditionPicker {
  const groups = groupEditions(editions);
  const byId = new Map(editions.map((e) => [e.id, e]));
  let current = "";
  let enabled = false;
  let active: HTMLElement | null = null;
  let typed = "";
  let typedAt = 0;

  const random = option(RANDOM, "Random edition", "", undefined);
  random.classList.add("random");
  el.list.append(random);
  for (const group of groups) el.list.append(groupElement(group));
  for (const group of groups) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip";
    chip.textContent = group.short;
    chip.addEventListener("click", () => {
      const box = el.list.querySelector(`#edition-group-${group.id}`)?.parentElement;
      if (!box) return;
      el.list.scrollTop = box.offsetTop - el.list.offsetTop;
      setActive(box.querySelector<HTMLElement>("[role=option]:not([hidden])"), false);
      // Arrows and Enter carry on from the group just jumped to.
      el.list.focus({ preventScroll: true });
    });
    el.jump.append(chip);
  }
  function updateChipEdges() {
    const { scrollLeft, scrollWidth, clientWidth } = el.jump;
    el.jump.classList.toggle("more-left", scrollLeft > 1);
    el.jump.classList.toggle("more-right", scrollLeft + clientWidth < scrollWidth - 1);
  }
  el.jump.addEventListener("scroll", updateChipEdges);
  new ResizeObserver(updateChipEdges).observe(el.jump);

  /** Build one option row. */
  function option(id: string, name: string, year: string, icon: string | undefined): HTMLElement {
    const row = document.createElement("div");
    row.id = `edition-option-${id}`;
    row.className = "option";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", "false");
    row.dataset.id = id;
    row.setAttribute("aria-label", year ? `${name} (${year})` : name);
    const symbol = document.createElement("span");
    symbol.className = "set-icon";
    symbol.setAttribute("aria-hidden", "true");
    if (icon) symbol.style.setProperty("--icon", `url("${icon}")`);
    const label = document.createElement("span");
    label.className = "option-name";
    label.textContent = name;
    row.append(symbol, label);
    if (year) {
      const when = document.createElement("span");
      when.className = "option-year";
      when.textContent = year;
      row.append(when);
    }
    return row;
  }

  /** Build one group: a heading and its options. */
  function groupElement(group: EditionGroup): HTMLElement {
    const box = document.createElement("div");
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", `edition-group-${group.id}`);
    const heading = document.createElement("div");
    heading.id = `edition-group-${group.id}`;
    heading.className = "group-heading";
    heading.setAttribute("role", "presentation");
    heading.textContent = group.label;
    box.append(heading);
    for (const e of group.editions) box.append(option(e.id, e.name, releaseYear(e), iconUrl(e)));
    return box;
  }

  /** @returns Options the player can currently see (the filter hides the rest). */
  function visibleOptions(): HTMLElement[] {
    return [...el.list.querySelectorAll<HTMLElement>("[role=option]")].filter((o) => !o.hidden);
  }

  /** @returns The control that has focus while the picker is open. */
  function focusTarget(): HTMLElement {
    return el.filter.offsetParent !== null ? el.filter : el.list;
  }

  /**
   * Mark an option as the active one (the keyboard's position in the list).
   * @param row - The option, or null for none.
   * @param scroll - Bring it into view.
   */
  function setActive(row: HTMLElement | null, scroll = true) {
    active?.classList.remove("active");
    active = row;
    el.filter.removeAttribute("aria-activedescendant");
    el.list.removeAttribute("aria-activedescendant");
    if (row) {
      row.classList.add("active");
      // Both can hold focus (Tab moves between them), so both point at the active option.
      el.list.setAttribute("aria-activedescendant", row.id);
      el.filter.setAttribute("aria-activedescendant", row.id);
      if (scroll) row.scrollIntoView({ block: "nearest" });
    }
  }

  /** @param delta - Move the active option by this many rows (clamped to the list). */
  function move(delta: number) {
    const rows = visibleOptions();
    if (rows.length === 0) return;
    const at = active ? rows.indexOf(active) : -1;
    const next =
      at < 0 ? (delta > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + delta));
    setActive(rows[next] ?? null);
  }

  /** Show only the options matching the filter text. */
  function applyFilter() {
    const query = el.filter.value.trim();
    random.hidden = query !== "";
    for (const box of el.list.querySelectorAll<HTMLElement>("[role=group]")) {
      let any = false;
      for (const row of box.querySelectorAll<HTMLElement>("[role=option]")) {
        const edition = byId.get(row.dataset.id ?? "");
        row.hidden = !!edition && !matchesFilter(edition, query);
        any ||= !row.hidden;
      }
      box.hidden = !any;
    }
    const rows = visibleOptions();
    // A status region: screen readers hear why the list went empty.
    el.empty.textContent = rows.length > 0 ? "" : "No editions match.";
    if (!active || active.hidden) setActive(rows[0] ?? null);
    // The list changed under the active row: keep it in view.
    else active.scrollIntoView({ block: "nearest" });
  }

  /** @param letter - A typed letter: jump to the next edition whose name starts with the prefix. */
  function typeAhead(letter: string) {
    const now = performance.now();
    typed = now - typedAt < TYPE_AHEAD_MS ? typed + letter : letter;
    typedAt = now;
    const rows = visibleOptions().filter((r) => r.dataset.id !== RANDOM);
    const start = active ? rows.indexOf(active) + (typed.length === 1 ? 1 : 0) : 0;
    const name = (r: HTMLElement) => (byId.get(r.dataset.id ?? "")?.name ?? "").toLowerCase();
    const ordered = [...rows.slice(Math.max(0, start)), ...rows.slice(0, Math.max(0, start))];
    const hit = ordered.find((r) => name(r).startsWith(typed));
    if (hit) setActive(hit);
  }

  /** @param id - The chosen option's id: close, then report a change. */
  function choose(id: string) {
    let chosen = id;
    if (id === RANDOM) {
      const others = editions.filter((e) => e.id !== current);
      chosen = others[Math.floor(Math.random() * others.length)]?.id ?? current;
    }
    el.dialog.close();
    if (chosen !== current) events.onChoose(chosen);
  }

  /** Anchor the popup under the trigger on wide layouts (touch layouts use a bottom sheet). */
  function position() {
    const { style } = el.dialog;
    if (document.documentElement.classList.contains("touch-layout")) {
      style.removeProperty("left");
      style.removeProperty("top");
      style.removeProperty("max-height");
      style.removeProperty("width");
      return;
    }
    const r = el.trigger.getBoundingClientRect();
    const margin = 12;
    const width = Math.min(r.width, innerWidth - 2 * margin);
    style.width = `${width}px`;
    style.left = `${Math.max(margin, Math.min(r.left, innerWidth - width - margin))}px`;
    // The trigger may be scrolled out of view (opened from the keyboard): stay on screen.
    const top = Math.max(margin, r.bottom + 6);
    const room = innerHeight - top - margin;
    // Not enough room below (a short window): use the whole height instead.
    const fits = room >= 280;
    style.top = `${fits ? top : margin}px`;
    style.maxHeight = `${fits ? room : innerHeight - 2 * margin}px`;
  }

  el.trigger.addEventListener("click", () => open());
  el.filter.addEventListener("input", applyFilter);
  el.list.addEventListener("click", (event) => {
    const row = (event.target as Element).closest<HTMLElement>("[role=option]");
    if (row?.dataset.id) choose(row.dataset.id);
  });
  // A click on the backdrop (outside the panel) closes the picker. Clicks on the backdrop and
  // on the dialog's own padding both target the dialog, so check where the pointer was, at both
  // ends of the gesture: a drag that starts inside (selecting filter text) is not a dismissal.
  const outside = (event: MouseEvent) => {
    const r = el.dialog.getBoundingClientRect();
    return (
      event.target === el.dialog &&
      (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
    );
  };
  let pressedOutside = false;
  // mousedown, not pointerdown: taps send it too, and some engines skip pointer events here.
  el.dialog.addEventListener("mousedown", (event) => {
    pressedOutside = outside(event);
  });
  el.dialog.addEventListener("click", (event) => {
    if (pressedOutside && outside(event)) el.dialog.close();
    pressedOutside = false;
  });
  // Keep the popup, and the active row, on screen when the window changes size.
  addEventListener("resize", () => {
    if (!el.dialog.open) return;
    position();
    active?.scrollIntoView({ block: "nearest" });
  });
  el.dialog.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    // Escape clears a filter first (the same in every browser, from any control), then closes.
    if (event.key === "Escape" && el.filter.value) {
      event.preventDefault();
      el.filter.value = "";
      applyFilter();
      return;
    }
    const onList = event.target === el.list;
    const onFilter = event.target === el.filter;
    if (!onList && !onFilter) return;
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(1),
      ArrowUp: () => move(-1),
      PageDown: () => move(PAGE),
      PageUp: () => move(-PAGE),
      Enter: () => {
        if (active?.dataset.id) choose(active.dataset.id);
      },
    };
    if (onList) {
      keys.Home = () => move(-Infinity);
      keys.End = () => move(Infinity);
    }
    const action = keys[event.key];
    if (action) {
      event.preventDefault();
      action();
    } else if (onList && event.key.length === 1) {
      // Space is part of a name ("limited edition a"), not a scroll.
      event.preventDefault();
      typeAhead(event.key.toLowerCase());
    }
  });
  el.dialog.addEventListener("close", () => {
    // A close event queued before a quick reopen must not release the new hold.
    if (el.dialog.open) return;
    el.trigger.setAttribute("aria-expanded", "false");
    document.documentElement.classList.remove("picker-open");
    el.trigger.focus({ preventScroll: true });
    events.onClose();
  });

  /** Open the picker with the current edition selected and in view. */
  function open() {
    if (!enabled || el.dialog.open) return;
    el.filter.value = "";
    applyFilter();
    position();
    events.onOpen();
    // The page behind stays put: scrolling it would carry the game out of view mid-round.
    document.documentElement.classList.add("picker-open");
    el.dialog.showModal();
    el.trigger.setAttribute("aria-expanded", "true");
    const selected = el.list.querySelector<HTMLElement>("[aria-selected=true]");
    focusTarget().focus({ preventScroll: true });
    setActive(selected, false);
    if (selected) {
      // Leave room for the sticky group name and start at a whole row.
      const group = selected.parentElement;
      const heading = group?.querySelector<HTMLElement>(".group-heading");
      el.list.scrollTop = selected.offsetTop - el.list.offsetTop - (heading?.offsetHeight ?? 0);
    }
  }

  return {
    setCurrent(id) {
      current = id;
      const edition = byId.get(id);
      el.triggerName.textContent = edition?.name ?? "";
      const icon = edition ? iconUrl(edition) : undefined;
      if (icon) el.triggerIcon.style.setProperty("--icon", `url("${icon}")`);
      else el.triggerIcon.style.removeProperty("--icon");
      for (const row of el.list.querySelectorAll<HTMLElement>("[role=option]")) {
        row.setAttribute("aria-selected", String(row.dataset.id === id));
      }
    },
    setEnabled(on) {
      // aria-disabled rather than disabled, so the trigger keeps focus while an edition loads.
      enabled = on;
      el.trigger.setAttribute("aria-disabled", String(!on));
      if (!on && el.dialog.open) el.dialog.close();
    },
    open,
  };
}
