import { expect, test } from "vitest";

import { fittedTo } from "./page-fit.ts";
import {
  turnedPageSize,
  turnedPlace,
  turnArtworkPoint,
  turnPageClockwise,
  type PageRotation,
  unturnedBox,
} from "./page-rotation.ts";

test("uses the rotated intrinsic dimensions for original size", () => {
  const page = { width: 120, height: 180 };
  const space = { width: 240, height: 300 };

  expect(fittedTo(turnedPageSize(page, 90), space, "original")).toEqual({
    width: 180,
    height: 120,
  });
  expect(fittedTo(turnedPageSize(page, 270), space, "width")).toEqual({
    width: 240,
    height: 160,
  });
});

test("wraps clockwise rotation after four turns", () => {
  const turns = [90, 180, 270, 0];
  let rotation: PageRotation = 0;

  for (const expected of turns) {
    rotation = turnPageClockwise(rotation);
    expect(rotation).toBe(expected);
  }
});

test("maps a source point between artwork orientations", () => {
  expect(turnArtworkPoint({ x: 0.25, y: 0.75 }, 0, 90)).toEqual({
    x: 0.25,
    y: 0.25,
  });
  expect(turnArtworkPoint({ x: 0.25, y: 0.75 }, 270, 0)).toEqual({
    x: 0.25,
    y: 0.25,
  });
  expect(turnArtworkPoint({ x: 0.25, y: 0.75 }, 180, 0)).toEqual({
    x: 0.75,
    y: 0.25,
  });
});

test("places an image by its centre so its rotated picture fills the frame", () => {
  const frame = { image: { width: 1000, height: 700 }, left: -500, top: 0 };

  expect(unturnedBox(frame, 0)).toEqual({
    width: 1000,
    height: 700,
    left: -500,
    top: 0,
  });
  expect(unturnedBox(frame, 180)).toEqual({
    width: 1000,
    height: 700,
    left: 0,
    top: 350,
  });
  expect(unturnedBox(frame, 90)).toEqual({
    width: 700,
    height: 1000,
    left: 0,
    top: 350,
  });
});

test("keeps a scrolled place on the same point of a page once it is upright", () => {
  const place = {
    kind: "spread",
    page: 4,
    shareAcross: 0.25,
    shareDown: 0.5,
  } as const;

  expect(turnedPlace(place, 90, 0)).toEqual({
    ...place,
    shareAcross: 0.5,
    shareDown: 0.75,
  });
  expect(turnedPlace(place, 270, 270)).toEqual(place);
});
