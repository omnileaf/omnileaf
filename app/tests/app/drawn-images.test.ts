import { expect, test } from "vitest";

import { brokenImages } from "../visual/drawn-images.ts";

test("names an image that finished loading without a picture", () => {
  expect(
    brokenImages([
      { src: "/covers/1.png", complete: true, naturalWidth: 400 },
      { src: "/covers/2.png", complete: true, naturalWidth: 0 },
    ]),
  ).toEqual(["/covers/2.png"]);
});

test("leaves an image still loading to the wait for drawing", () => {
  expect(
    brokenImages([{ src: "/covers/3.png", complete: false, naturalWidth: 0 }]),
  ).toEqual([]);
});
