import { expect, test } from "vitest";

import { previewTransform } from "./reader-preview";

test("keeps the reader at its original size without a sheet or before layout", () => {
  expect(previewTransform(800, 0, 32)).toBeUndefined();
  expect(previewTransform(0, 432, 32)).toBeUndefined();
});

test.each([240, 381, 432, 592])(
  "fits the same viewport above a %i px sheet below the system bar",
  (height) => {
    const transform = new DOMMatrix(previewTransform(800, height, 32));
    expect(transform.transformPoint({ y: -400 }).y + 400).toBeCloseTo(32);
    expect(transform.transformPoint({ y: 400 }).y + 400).toBeCloseTo(
      800 - height,
    );
    expect(transform.a).toBeCloseTo(transform.d);
  },
);

test("never flips the page on a short display", () => {
  const transform = new DOMMatrix(previewTransform(150, 140, 30));
  expect(transform.a).toBe(0);
});
