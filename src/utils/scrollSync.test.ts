import { describe, expect, it } from "vitest";
import { alignRows, mapScroll, normalizeAnchors } from "./scrollSync";

const anchors = [
  { editor: 100, preview: 200 },
  { editor: 300, preview: 300 },
];
const end = { editor: 500, preview: 900 };

describe("scroll mapping", () => {
  it("drops anchors that do not advance in both panes", () => {
    expect(
      normalizeAnchors([
        { editor: 10, preview: 10 },
        { editor: 20, preview: 10 },
        { editor: 5, preview: 40 },
        { editor: 30, preview: 50 },
      ]),
    ).toEqual([
      { editor: 10, preview: 10 },
      { editor: 30, preview: 50 },
    ]);
  });

  it("interpolates between anchors and pins both ends", () => {
    expect(mapScroll(anchors, 0, "editor", end)).toBe(0);
    expect(mapScroll(anchors, 50, "editor", end)).toBe(100);
    expect(mapScroll(anchors, 200, "editor", end)).toBe(250);
    expect(mapScroll(anchors, 400, "editor", end)).toBe(600);
    expect(mapScroll(anchors, 9999, "editor", end)).toBe(900);
    expect(mapScroll([], 250, "editor", end)).toBe(450);
  });

  it("round-trips", () => {
    for (const offset of [20, 150, 299, 420]) {
      const preview = mapScroll(anchors, offset, "editor", end);
      expect(mapScroll(anchors, preview, "preview", end)).toBeCloseTo(offset);
    }
  });
});

describe("row alignment", () => {
  it("pads whichever pane's section is shorter", () => {
    const rows = [
      { editor: 20, preview: 50 },
      { editor: 220, preview: 150 },
    ];
    const pads = alignRows(rows, 200);
    expect(pads).toEqual([
      { aligned: true, editor: 30, preview: 0 },
      { aligned: true, editor: 0, preview: 100 },
    ]);
  });

  it("leaves very uneven sections alone without affecting later ones", () => {
    const pads = alignRows(
      [
        { editor: 100, preview: 700 },
        { editor: 200, preview: 810 },
      ],
      200,
    );
    expect(pads).toEqual([
      { aligned: false, editor: 0, preview: 0 },
      { aligned: true, editor: 10, preview: 0 },
    ]);
  });
});
