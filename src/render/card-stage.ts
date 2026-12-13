import type { Card, Edition } from "../types.ts";
import { artRect, type Fraction, openingRect, toFraction, windowClip, zoomToWindow } from "./geometry.ts";

/**
 * Phones (and short landscape screens) show the artwork alone while guessing. Only touch layouts:
 * a narrow desktop window keeps the framed card, like any other desktop window.
 */
export const ART_FIRST_QUERY = "(max-width: 767px), (orientation: landscape) and (max-height: 600px)";

/** Easing for the reveal (fast start, gentle landing). */
const EASE = "cubic-bezier(.2,.8,.2,1)";
/** Corner radius of the art window while zoomed, in screen pixels. */
const WINDOW_RADIUS = 6;
/** Space kept around the zoomed art window for its border, in screen pixels. */
const WINDOW_MARGIN = 6;
/** The whole card as a window. */
/** Width over height of the card box before any frame has loaded (matches `--card-ratio` in CSS). */
const DEFAULT_RATIO = 223 / 310;
const FULL: Fraction = { x: 0, y: 0, width: 1, height: 1 };

/** Elements making up the card stage. */
export interface StageElements {
  /** Fixed-size box that sizes and centres the card (a size container). */
  stage: HTMLElement;
  /** The card: every layer below shares its coordinate system. */
  card: HTMLElement;
  /** The visual layers (`role="img"`); its accessible name says what is shown. */
  face: HTMLElement;
  frame: HTMLImageElement;
  art: HTMLImageElement;
  full: HTMLImageElement;
  spinner: HTMLElement;
  /** Link to the revealed card, a sibling of the face (not inside the image). */
  link: HTMLAnchorElement;
}

/**
 * Shows the card as layered images in one coordinate system: the blank frame, the clue art in
 * its window, and the full card on top. On phones the card is zoomed and clipped to its art
 * window while guessing, then pulls back on reveal; elsewhere the full card fades in.
 * Only transform, clip-path and opacity change, so nothing around the stage moves.
 *
 * Images come in already decoded (the same objects the game waited for) and are swapped into
 * their layer, so a round never starts with a picture that failed to load a second time.
 */
export class CardStage {
  private art: Fraction = { x: 0, y: 0, width: 1, height: 1 };
  /** Whether the full card is showing (the stage is no longer zoomed). */
  private open = false;
  private readonly artFirst: MediaQueryList;

  /** @param el - The stage elements. */
  constructor(private readonly el: StageElements) {
    this.artFirst = matchMedia(ART_FIRST_QUERY);
    const relayout = () => {
      this.finish();
      this.applyZoom();
    };
    new ResizeObserver(relayout).observe(el.stage);
    // Before any edition has loaded there is no frame: centre the spinner in the empty card.
    const side = 0.3;
    const tall = side * DEFAULT_RATIO;
    place(el.spinner, { x: (1 - side) / 2, y: (1 - tall) / 2, width: side, height: tall });
    this.artFirst.addEventListener("change", relayout);
    this.setLabel("Mystery card artwork");
  }

  /**
   * Switch to an edition's frame.
   * Proportions come from the decoded frame, so a manifest size that is a pixel off can't skew
   * the art window or the spinner.
   * @param edition - The edition.
   * @param frame - Its decoded blank frame.
   */
  setEdition(edition: Edition, frame: HTMLImageElement): void {
    const size = {
      width: frame.naturalWidth || edition.frame.width,
      height: frame.naturalHeight || edition.frame.height,
    };
    this.art = toFraction(artRect(edition), size);
    this.el.stage.style.setProperty("--card-aspect", `${size.width} / ${size.height}`);
    this.el.stage.style.setProperty("--card-ratio", String(size.width / size.height));
    this.el.frame = this.swap(this.el.frame, frame, "frame");
    this.el.frame.hidden = false;
    place(this.el.art, this.art);
    const opening = openingRect(edition);
    const spinnerPx = Math.min(99, opening.height * 0.65);
    place(this.el.spinner, {
      x: (opening.x + (opening.width - spinnerPx) / 2) / size.width,
      y: (opening.y + (opening.height - spinnerPx) / 2) / size.height,
      width: spinnerPx / size.width,
      height: spinnerPx / size.height,
    });
    this.clear();
  }

  /** Back to the empty frame (zoomed to the art window on phones). */
  clear(): void {
    this.finish();
    this.open = false;
    this.el.frame.style.opacity = "";
    this.el.art.style.opacity = "";
    this.el.art.hidden = true;
    this.el.full.hidden = true;
    this.el.link.hidden = true;
    this.el.link.removeAttribute("href");
    this.el.link.removeAttribute("aria-label");
    this.setLabel("Mystery card artwork");
    this.applyZoom();
  }

  /** @param visible - Show or hide the loading spinner in the frame's opening. */
  spinner(visible: boolean): void {
    this.el.spinner.hidden = !visible;
  }

  /** @param art - The decoded clue artwork. */
  clue(art: HTMLImageElement): void {
    this.el.art = this.swap(this.el.art, art, "art");
    place(this.el.art, this.art);
    this.el.art.hidden = false;
  }

  /**
   * The round ended: name the card for assistive tech and link it (the image may follow).
   * @param card - The revealed card.
   */
  answer(card: Card): void {
    this.setLabel(`Revealed card: ${card.name}`);
    this.el.link.href = `https://scryfall.com/card/${card.scryfallId}`;
    this.el.link.setAttribute("aria-label", `View ${card.name} on Scryfall`);
    this.el.link.hidden = false;
  }

  /**
   * Reveal one card at a fixed scale relative to its frame. On phones the opaque card
   * pulls back underneath the fading clue, so the blank frame never enters the crop.
   * @param image - The decoded full-card image.
   */
  reveal(image: HTMLImageElement): void {
    const from = this.zoomStyle();
    this.el.full = this.swap(this.el.full, image, "full");
    this.open = true;
    this.el.full.hidden = false;
    this.el.frame.style.opacity = "0";
    this.applyZoom();
    if (from) {
      const to = { transform: "translate(0px, 0px) scale(1)", clipPath: windowClip(FULL, 0) };
      this.el.card.animate([from, to], { duration: 650, easing: EASE });
      this.el.art.style.opacity = "0";
      this.el.art.animate(
        [
          { opacity: 1, zIndex: 1 },
          { opacity: 0, zIndex: 1 },
        ],
        { duration: 220, easing: "ease-out" },
      );
    } else {
      // Keep an opaque backing until the full image has covered it. Scaling the new image
      // independently would put two differently sized borders on screen during the fade.
      const timing = { duration: 350, easing: EASE };
      this.el.frame.animate([{ opacity: 1 }, { opacity: 1 }], timing);
      this.el.full.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    }
  }

  /** Jump any running reveal animation to its end. */
  finish(): void {
    for (const animation of this.el.stage.getAnimations({ subtree: true })) {
      if (animation instanceof CSSAnimation || animation instanceof CSSTransition) continue;
      animation.finish();
    }
  }

  private setLabel(text: string) {
    this.el.face.setAttribute("aria-label", text);
  }

  /** Put a decoded image in place of a layer, keeping the layer's place in the stack. */
  private swap(old: HTMLImageElement, next: HTMLImageElement, name: string): HTMLImageElement {
    if (old === next) return old;
    next.className = `layer ${name}`;
    next.alt = "";
    next.draggable = false;
    old.replaceWith(next);
    return next;
  }

  /** @returns The current zoom as keyframe values, or null when not zoomed. */
  private zoomStyle(): { transform: string; clipPath: string } | null {
    const touch = document.documentElement.classList.contains("touch-layout");
    if (this.open || !touch || !this.artFirst.matches) return null;
    const { stage, card } = this.el;
    const m = WINDOW_MARGIN;
    // Fit the window into the stage less a margin; shifting the card by the margin keeps it centred.
    const box = {
      x: card.offsetLeft - m,
      y: card.offsetTop - m,
      width: card.offsetWidth,
      height: card.offsetHeight,
    };
    const zoom = zoomToWindow(
      { width: stage.clientWidth - 2 * m, height: stage.clientHeight - 2 * m },
      box,
      this.art,
    );
    stage.style.setProperty("--window-w", `${this.art.width * card.offsetWidth * zoom.scale}px`);
    stage.style.setProperty("--window-h", `${this.art.height * card.offsetHeight * zoom.scale}px`);
    return {
      transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
      clipPath: windowClip(this.art, WINDOW_RADIUS / zoom.scale),
    };
  }

  private applyZoom() {
    const style = this.zoomStyle();
    this.el.card.style.transform = style?.transform ?? "";
    this.el.card.style.clipPath = style?.clipPath ?? "";
    this.el.stage.classList.toggle("zoomed", style !== null);
  }
}

/** Position an absolutely placed layer at fractions of the card. */
function place(el: HTMLElement, f: Fraction) {
  el.style.left = `${f.x * 100}%`;
  el.style.top = `${f.y * 100}%`;
  el.style.width = `${f.width * 100}%`;
  el.style.height = `${f.height * 100}%`;
}
