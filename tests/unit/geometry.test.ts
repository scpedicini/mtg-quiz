import { describe, expect, it } from "vitest";
import { artRect, toFraction, windowClip, zoomToWindow } from "../../src/render/geometry.ts";

describe("art window geometry", () => {
  it("treats edition offsets as inclusive corners", () => {
    expect(artRect({ art: { x1: 10, y1: 20, x2: 109, y2: 99 } })).toEqual({
      x: 10,
      y: 20,
      width: 100,
      height: 80,
    });
  });

  it("expresses frame pixels as fractions of the frame", () => {
    expect(toFraction({ x: 22.3, y: 31, width: 111.5, height: 155 }, { width: 223, height: 310 })).toEqual({
      x: 0.1,
      y: 0.1,
      width: 0.5,
      height: 0.5,
    });
  });

  it("zooms the window to fill the stage, centred", () => {
    const stage = { width: 400, height: 600 };
    const card = { x: 50, y: 100, width: 300, height: 400 };
    const window = { x: 0.1, y: 0.1, width: 0.8, height: 0.4 };
    const zoom = zoomToWindow(stage, card, window);
    // The window is 240 × 160; width is the tighter fit.
    expect(zoom.scale).toBeCloseTo(400 / 240);
    const centreX = card.x + zoom.x + zoom.scale * (0.5 * card.width);
    const centreY = card.y + zoom.y + zoom.scale * (0.3 * card.height);
    expect(centreX).toBeCloseTo(200);
    expect(centreY).toBeCloseTo(300);
  });

  it("uses the height when the stage is short", () => {
    const zoom = zoomToWindow(
      { width: 800, height: 200 },
      { x: 0, y: 0, width: 300, height: 400 },
      {
        x: 0,
        y: 0,
        width: 1,
        height: 0.5,
      },
    );
    expect(zoom.scale).toBeCloseTo(1);
  });

  it("leaves an empty stage alone", () => {
    expect(
      zoomToWindow(
        { width: 0, height: 0 },
        { x: 0, y: 0, width: 300, height: 400 },
        toFraction({ x: 1, y: 1, width: 1, height: 1 }, { width: 2, height: 2 }),
      ),
    ).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("clips to the window with rounded corners", () => {
    expect(windowClip({ x: 0.1, y: 0.2, width: 0.8, height: 0.4 }, 3)).toBe(
      "inset(20% 10% 40% 10% round 3px)",
    );
    expect(windowClip({ x: 0, y: 0, width: 1, height: 1 }, 0)).toBe("inset(0% 0% 0% 0% round 0px)");
  });
});
