import { expect, test } from "vitest";

import { cardVolumeIn } from "./sd-card.ts";

test("reads a mounted card's volume from Android's listing", () => {
  expect(cardVolumeIn("public:7,289 mounted 6BE3-0AFC\n")).toEqual({
    id: "public:7,289",
    state: "mounted",
    uuid: "6BE3-0AFC",
  });
});

test("reads no volume while Android lists none", () => {
  expect(cardVolumeIn("")).toBeUndefined();
});
