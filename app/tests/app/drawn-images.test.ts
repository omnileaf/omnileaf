import { expect, test } from "vitest";

import { brokenImages } from "../visual/drawn-images.ts";

test("names an image that finished loading without a picture", () => {
  expect(
    brokenImages([
      { src: "omni://cover/1", complete: true, naturalWidth: 400 },
      { src: "omni://cover/2", complete: true, naturalWidth: 0 },
    ]),
  ).toEqual(["omni://cover/2"]);
});

test("leaves an image still loading to the wait for drawing", () => {
  expect(
    brokenImages([{ src: "omni://cover/3", complete: false, naturalWidth: 0 }]),
  ).toEqual([]);
});
