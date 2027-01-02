import { expect, test } from "vitest";

import {
  cropArea,
  firstSelection,
  isEmpty,
  moveCorner,
  nearestCorner,
  pagePoint,
  selectionBetween,
  unturnedShare,
} from "./panel-selection.ts";
import { turnedPageSize } from "./page-rotation.ts";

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

test("finds a selection on a turned page in the page's own pixels", () => {
  const page = { width: 1001, height: 700 };
  const turned = { width: 700, height: 1001 };
  const own = { pageWidth: 1001, pageHeight: 700 };
  const drawn = { left: 10, top: 20, right: 110, bottom: 61 };

  expect(cropArea(drawn, page, 0)).toEqual({
    ...own,
    turn: "upright",
    x: 10,
    y: 20,
    width: 100,
    height: 41,
  });
  expect(cropArea(drawn, turned, 90)).toEqual({
    ...own,
    turn: "quarter",
    x: 20,
    y: 590,
    width: 41,
    height: 100,
  });
  expect(cropArea(drawn, page, 180)).toEqual({
    ...own,
    turn: "half",
    x: 891,
    y: 639,
    width: 100,
    height: 41,
  });
  expect(cropArea(drawn, turned, 270)).toEqual({
    ...own,
    turn: "threeQuarters",
    x: 940,
    y: 10,
    width: 41,
    height: 100,
  });
});

const QUARTERS = [0, 90, 180, 270] as const;

test("a pixel on any edge of a turned page is found on the edge of the page it is drawn from", () => {
  const page = { width: 5, height: 3 };
  const corners = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 2 },
    { x: 0, y: 2 },
  ];

  for (const [quarters, rotation] of QUARTERS.entries()) {
    const shown = turnedPageSize(page, rotation);
    const [right, bottom] = [shown.width, shown.height];
    const seen = [
      { left: 0, top: 0, right: 1, bottom: 1 },
      { left: right - 1, top: 0, right, bottom: 1 },
      { left: right - 1, top: bottom - 1, right, bottom },
      { left: 0, top: bottom - 1, right: 1, bottom },
    ].map((corner) => cropArea(corner, shown, rotation));
    const wanted = corners.map(
      (_, index) => corners[(index - quarters + 4) % 4],
    );

    expect(seen.map(({ x, y }) => ({ x, y }))).toEqual(wanted);
    expect(seen.every(({ width, height }) => width * height === 1)).toBe(true);
    const everything = { left: 0, top: 0, right, bottom };
    expect(cropArea(everything, shown, rotation)).toMatchObject({
      x: 0,
      y: 0,
      ...page,
    });
  }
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

test.each([
  { rotation: 0, share: { x: 0.5, y: 0, width: 0.5, height: 1 } },
  { rotation: 180, share: { x: 0, y: 0, width: 0.5, height: 1 } },
] as const)(
  "tells which part of the page as its file has it the right half is, turned $rotation",
  ({ rotation, share }) => {
    const half = { x: 600, y: 0, width: 600, height: 800 };

    expect(unturnedShare(half, { width: 1200, height: 800 }, rotation)).toEqual(
      share,
    );
  },
);

test.each([
  { rotation: 90, share: { x: 0, y: 0, width: 1, height: 0.5 } },
  { rotation: 270, share: { x: 0, y: 0.5, width: 1, height: 0.5 } },
] as const)(
  "tells which part of an upright page the right half is once it lies turned $rotation",
  ({ rotation, share }) => {
    const half = { x: 900, y: 0, width: 900, height: 1200 };

    expect(
      unturnedShare(half, { width: 1800, height: 1200 }, rotation),
    ).toEqual(share);
  },
);
