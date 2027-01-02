import { describe, expect, test } from "vitest";

import {
  centredOn,
  coverPlacement,
  drawnBehindFrame,
  firstPlacing,
  isSmall,
  movedBy,
  pinched,
  type Placing,
  wholeSize,
  zoomedTo,
  zoomOf,
} from "./cover-placing.ts";

const PAGE = { width: 1000, height: 1200 };
const SPREAD = { width: 2400, height: 1500 };
const STRIP = { width: 800, height: 6000 };
const MILLION = 1_000_000;

describe("where a picture starts", () => {
  test("fills the frame with the middle of a page a little wider than a cover", () => {
    const placing = firstPlacing(PAGE, { startsAt: "middle" });

    expect(placing).toEqual({ left: 100, top: 0, width: 800 });
  });

  test.each([
    { startsAt: "left", left: 0 },
    { startsAt: "right", left: 1400 },
    { startsAt: "middle", left: 700 },
  ] as const)("starts a double page at its $startsAt", ({ startsAt, left }) => {
    const placing = firstPlacing(SPREAD, { startsAt });

    expect(placing).toEqual({ left, top: 0, width: 1000 });
  });

  test("starts an ordinary page in the middle whichever side is read first", () => {
    const placings = (["left", "right"] as const).map((startsAt) =>
      firstPlacing(PAGE, { startsAt }),
    );

    expect(placings.map(({ left }) => left)).toEqual([100, 100]);
  });

  test("starts a strip at its top over its whole width", () => {
    const placing = firstPlacing(STRIP, { startsAt: "left" });

    expect(placing).toEqual({ left: 0, top: 0, width: 800 });
  });

  test("starts on the half of a split spread that is on screen", () => {
    const shown = { x: 0.5, y: 0, width: 0.5, height: 1 };

    const placing = firstPlacing(SPREAD, { startsAt: "left", shown });

    expect(placing).toEqual({ left: 1300, top: 0, width: 1000 });
  });
});

test.each([
  {
    name: "a page drawn smaller",
    whole: { width: 1200, height: 1800 },
    drawn: { width: 150, height: 225 },
    size: { width: 1200, height: 1800 },
  },
  {
    name: "a page its file says is turned",
    whole: { width: 1800, height: 1200 },
    drawn: { width: 1200, height: 1800 },
    size: { width: 1200, height: 1800 },
  },
  {
    name: "a turned page drawn smaller",
    whole: { width: 1800, height: 1200 },
    drawn: { width: 150, height: 225 },
    size: { width: 1200, height: 1800 },
  },
  {
    name: "a square page",
    whole: { width: 1001, height: 1000 },
    drawn: { width: 125, height: 125 },
    size: { width: 1001, height: 1000 },
  },
  {
    name: "a page of no known size",
    whole: undefined,
    drawn: { width: 800, height: 1200 },
    size: { width: 800, height: 1200 },
  },
])("takes the shape drawn and the size known of $name", (page) => {
  expect(wholeSize(page.drawn, page.whole)).toEqual(page.size);
});

describe("zooming", () => {
  const start = firstPlacing(PAGE, { startsAt: "middle" });

  test("keeps the middle of the frame where it is", () => {
    const placing = zoomedTo(start, PAGE, 200);

    expect(placing).toEqual({ left: 300, top: 300, width: 400 });
    expect(zoomOf(placing, PAGE)).toBe(200);
  });

  test.each([
    { asked: 40, given: 100 },
    { asked: 900, given: 400 },
  ])("holds $asked% at $given%", ({ asked, given }) => {
    expect(zoomOf(zoomedTo(start, PAGE, asked), PAGE)).toBe(given);
  });

  test("still fills the frame when it zooms out at the edge of the picture", () => {
    const corner = movedBy(zoomedTo(start, PAGE, 400), PAGE, {
      x: 5000,
      y: 5000,
    });

    const placing = zoomedTo(corner, PAGE, 100);

    expect(placing).toEqual({ left: 200, top: 0, width: 800 });
  });

  test("keeps what is between two fingers between them", () => {
    const placing = pinched(start, PAGE, {
      from: { middle: { x: 0.25, y: 0.5 }, apart: 0.2 },
      to: { middle: { x: 0.25, y: 0.5 }, apart: 0.4 },
    });

    const before = start.left + 0.25 * start.width;
    const after = placing.left + 0.25 * placing.width;
    expect(placing.width).toBe(400);
    expect(after).toBeCloseTo(before);
  });

  test("moves with two fingers that stay as far apart", () => {
    const zoomed = zoomedTo(start, PAGE, 200);

    const placing = pinched(zoomed, PAGE, {
      from: { middle: { x: 0.5, y: 0.5 }, apart: 0.3 },
      to: { middle: { x: 0.25, y: 0.5 }, apart: 0.3 },
    });

    expect(placing).toEqual({ left: 400, top: 300, width: 400 });
  });

  test("leaves the picture alone while two fingers lie on one spot", () => {
    const placing = pinched(start, PAGE, {
      from: { middle: { x: 0.5, y: 0.5 }, apart: 0 },
      to: { middle: { x: 0.5, y: 0.5 }, apart: 0.5 },
    });

    expect(placing).toEqual(start);
  });
});

describe("moving", () => {
  const zoomed = zoomedTo(
    firstPlacing(PAGE, { startsAt: "middle" }),
    PAGE,
    200,
  );

  test("never uncovers the frame", () => {
    const corners = [
      movedBy(zoomed, PAGE, { x: -5000, y: -5000 }),
      movedBy(zoomed, PAGE, { x: 5000, y: 5000 }),
    ];

    expect(corners).toEqual([
      { left: 0, top: 0, width: 400 },
      { left: 600, top: 600, width: 400 },
    ]);
  });

  test("brings a spot to the middle of the frame", () => {
    const placing = centredOn(zoomed, PAGE, { x: 600, y: 700 });

    expect(placing).toEqual({ left: 400, top: 400, width: 400 });
  });
});

describe("the small-picture line", () => {
  test.each([
    { width: 400, isSmallPart: false },
    { width: 399, isSmallPart: true },
  ])("a part $width px wide: $isSmallPart", ({ width, isSmallPart }) => {
    expect(isSmall({ left: 0, top: 0, width })).toBe(isSmallPart);
  });
});

describe("what the library is told", () => {
  const isOnPage = (
    placing: Placing,
    size: { width: number; height: number },
  ): boolean => {
    const { left, top, width } = coverPlacement(placing, size);
    const right = left + width;
    const bottom = top + (width * 1.5 * size.width) / size.height;
    return (
      [left, top, width].every((part) => Number.isInteger(part)) &&
      width > 0 &&
      right <= MILLION &&
      bottom <= MILLION
    );
  };

  test("counts the part in millionths of the picture", () => {
    const placement = coverPlacement({ left: 100, top: 300, width: 400 }, PAGE);

    expect(placement).toEqual({ left: 100_000, top: 250_000, width: 400_000 });
  });

  test("stays on the picture after every move at odd sizes", () => {
    const sizes = [
      { width: 1, height: 1 },
      { width: 997, height: 1409 },
      { width: 3, height: 65_535 },
      { width: 65_535, height: 7 },
    ];
    const placings = sizes.flatMap((size) =>
      [100, 133, 250, 400].flatMap((zoom) => {
        const placing = zoomedTo(
          firstPlacing(size, { startsAt: "middle" }),
          size,
          zoom,
        );
        return [-1, 0, 1].map((way) => ({
          size,
          placing: movedBy(placing, size, { x: way * 1e6, y: way * 1e6 }),
        }));
      }),
    );

    const off = placings.filter(
      ({ size, placing }) => !isOnPage(placing, size),
    );

    expect(off).toEqual([]);
  });
});

test("draws the part placed exactly over the frame", () => {
  const size = { width: 2000, height: 1200 };
  const frame = document.createElement("div");
  const picture = document.createElement("div");
  frame.style.cssText = "position: relative; width: 200px; height: 300px";
  picture.style.cssText = `position: absolute; inset: 0 auto auto 0; max-inline-size: 100%; transform-origin: 0 0; ${drawnBehindFrame({ left: 500, top: 300, width: 400 }, size)}`;
  frame.append(picture);
  document.body.append(frame);

  const shown = picture.getBoundingClientRect();
  const over = frame.getBoundingClientRect();
  frame.remove();

  expect(shown.left - over.left).toBeCloseTo(-250, 2);
  expect(shown.top - over.top).toBeCloseTo(-150, 2);
  expect(shown.width).toBeCloseTo(1000, 2);
  expect(shown.height).toBeCloseTo(600, 2);
});
