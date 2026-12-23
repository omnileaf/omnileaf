import { expect, test } from "vitest";

import {
  firstSelection,
  isEmpty,
  moveCorner,
  nearestCorner,
  pagePoint,
  selectionBetween,
} from "./panel-selection.ts";

const PAGE = { width: 1000, height: 200 };
const SELECTION = { left: 50, top: 10, right: 100, bottom: 90 };

test("answers whole pixels of the page wherever and however large it is drawn", () => {
  const drawn = [
    new DOMRect(10, 20, 500, 100),
    new DOMRect(-300, 4, 4000, 800),
  ];

  const points = drawn.map((box) =>
    pagePoint(box, PAGE, {
      x: box.left + box.width / 4,
      y: box.top + box.height / 2,
    }),
  );

  expect(points).toEqual([
    { x: 250, y: 100 },
    { x: 250, y: 100 },
  ]);
});

test("keeps a point past the page on its edge", () => {
  const point = pagePoint(new DOMRect(10, 20, 500, 100), PAGE, {
    x: -10,
    y: 900,
  });

  expect(point).toEqual({ x: 0, y: PAGE.height });
});

test("starts from the part of the page shown, or a little inside the whole page", () => {
  const half = { x: 500, y: 0, width: 500, height: 200 };

  expect(firstSelection(PAGE, half)).toEqual({
    left: 500,
    top: 0,
    right: 1000,
    bottom: 200,
  });
  expect(firstSelection(PAGE)).toEqual({
    left: 125,
    top: 25,
    right: 875,
    bottom: 175,
  });
});

test("never lets a corner cross the one opposite or leave the page", () => {
  const crossed = moveCorner(
    SELECTION,
    { corner: "topLeft", to: { x: 700, y: 700 } },
    PAGE,
  );
  const outside = moveCorner(
    SELECTION,
    { corner: "bottomRight", to: { x: 5000, y: 5000 } },
    PAGE,
  );

  expect(crossed).toEqual({ ...SELECTION, left: 99, top: 89 });
  expect(outside).toEqual({ ...SELECTION, right: 1000, bottom: 200 });
});

test("draws a selection in any direction, empty until it has both a width and a height", () => {
  const up = selectionBetween({ x: 9, y: 8 }, { x: 2, y: 3 });
  const flat = selectionBetween({ x: 9, y: 8 }, { x: 2, y: 8 });

  expect(up).toEqual({ left: 2, top: 3, right: 9, bottom: 8 });
  expect([isEmpty(up), isEmpty(flat)]).toEqual([false, true]);
});

test("finds the corner nearest to a point", () => {
  const corners = [
    { x: 0, y: 0 },
    { x: 900, y: 0 },
    { x: 60, y: 80 },
    { x: 99, y: 89 },
  ].map((point) => nearestCorner(SELECTION, point));

  expect(corners).toEqual(["topLeft", "topRight", "bottomLeft", "bottomRight"]);
});
