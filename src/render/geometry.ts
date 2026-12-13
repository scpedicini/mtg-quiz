import type { Edition } from "../types.ts";

/** A rectangle in a blank frame's native pixels. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** White openings in the shipped blank frames, in native pixels (used to place the spinner). */
const blankOpenings: Record<string, Rect> = {
  "BlankCard-Smaller.svg": { x: 27, y: 32, width: 169, height: 135 },
  "SmallCardNoTransparency.svg": { x: 20, y: 37, width: 183, height: 134 },
  "SmallCardTransparency.svg": { x: 17, y: 35, width: 189, height: 138 },
  "LargeCard.svg": { x: 21, y: 42, width: 223, height: 164 },
};

/** Clue crop used when an edition doesn't define one. */
const defaultArt: Rect = { x: 27, y: 31, width: 169, height: 136 };

/**
 * Where the clue art is drawn inside the frame. Edition offsets are inclusive pixel corners.
 * @param edition - Edition with optional art window.
 * @returns Art rectangle in frame pixels.
 */
export function artRect(edition: Pick<Edition, "art">): Rect {
  const a = edition.art;
  if (!a) return defaultArt;
  return { x: a.x1, y: a.y1, width: a.x2 - a.x1 + 1, height: a.y2 - a.y1 + 1 };
}

/**
 * The white opening of the edition's blank frame (falls back to the art rectangle).
 * @param edition - Edition with frame and art window.
 * @returns Opening rectangle in frame pixels.
 */
export function openingRect(edition: Pick<Edition, "art" | "frame">): Rect {
  return blankOpenings[edition.frame.blank] ?? artRect(edition);
}

/** A rectangle as fractions (0–1) of the card box. */
export interface Fraction {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Express a frame-pixel rectangle as fractions of the frame.
 * @param rect - Rectangle in frame pixels.
 * @param frame - Frame size in pixels.
 * @returns The rectangle as fractions of the frame.
 */
export function toFraction(rect: Rect, frame: { width: number; height: number }): Fraction {
  return {
    x: rect.x / frame.width,
    y: rect.y / frame.height,
    width: rect.width / frame.width,
    height: rect.height / frame.height,
  };
}

/** A `translate(x, y) scale(scale)` transform with origin at the card's top-left corner. */
export interface Zoom {
  x: number;
  y: number;
  scale: number;
}

/**
 * The transform that zooms a card so one window of it (the art) fills the stage, centred.
 * @param stage - Stage size in CSS pixels.
 * @param card - The card's untransformed box inside the stage, in CSS pixels.
 * @param window - The window to show, as fractions of the card.
 * @returns Translation (pixels) and scale.
 */
export function zoomToWindow(
  stage: { width: number; height: number },
  card: { x: number; y: number; width: number; height: number },
  window: Fraction,
): Zoom {
  const w = window.width * card.width;
  const h = window.height * card.height;
  if (w <= 0 || h <= 0 || stage.width <= 0 || stage.height <= 0) return { x: 0, y: 0, scale: 1 };
  const scale = Math.min(stage.width / w, stage.height / h);
  const cx = (window.x + window.width / 2) * card.width;
  const cy = (window.y + window.height / 2) * card.height;
  return {
    x: stage.width / 2 - card.x - scale * cx,
    y: stage.height / 2 - card.y - scale * cy,
    scale,
  };
}

/**
 * A `clip-path` that shows only one window of the card.
 * @param window - Window as fractions of the card.
 * @param radiusPx - Corner radius in the card's local pixels.
 * @returns CSS `inset()` value.
 */
export function windowClip(window: Fraction, radiusPx: number): string {
  const pct = (n: number) => `${+(n * 100).toFixed(4)}%`;
  const right = 1 - window.x - window.width;
  const bottom = 1 - window.y - window.height;
  return `inset(${pct(window.y)} ${pct(right)} ${pct(bottom)} ${pct(window.x)} round ${+radiusPx.toFixed(3)}px)`;
}
