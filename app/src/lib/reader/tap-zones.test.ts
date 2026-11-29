import { expect, test } from "vitest";

import { lShapeBottomFor, tapZonesFor } from "./tap-zones.ts";

const LEFT_TO_RIGHT = { left: "previous", right: "next" } as const;
const RIGHT_TO_LEFT = { left: "next", right: "previous" } as const;

test("turns from both sides around the controls with edge zones", () => {
  expect(
    tapZonesFor("edges", LEFT_TO_RIGHT, "acrossTheWidth").map((zone) =>
      zone.kind === "turn" ? zone.turn : zone.kind,
    ),
  ).toEqual(["previous", "controls", "next"]);
});

test("turns back from the top and the reading-order side, on from the bottom and the other, with an L shape", () => {
  expect(
    tapZonesFor("lShape", RIGHT_TO_LEFT, "acrossTheWidth").map((zone) =>
      zone.kind === "turn" ? zone.turn : zone.kind,
    ),
  ).toEqual(["previous", "next", "controls", "previous", "next"]);
});

test("runs the side columns to the bottom and keeps the bottom zone under the middle when it says so", () => {
  const [top, left, , right, bottom] = tapZonesFor(
    "lShape",
    LEFT_TO_RIGHT,
    "underTheMiddle",
  );

  expect(top).toMatchObject({ place: expect.stringContaining("col-span-3") });
  expect(left).toMatchObject({ place: expect.stringContaining("row-span-2") });
  expect(right).toMatchObject({ place: expect.stringContaining("row-span-2") });
  expect(bottom).toMatchObject({
    turn: "next",
    place: expect.not.stringContaining("col-span-3"),
  });
});

test("stretches the bottom zone across the width when it says so", () => {
  const bottom = tapZonesFor("lShape", LEFT_TO_RIGHT, "acrossTheWidth").at(-1);

  expect(bottom).toMatchObject({
    place: expect.stringContaining("col-span-3"),
  });
});

test("keeps the L shape's bottom zone under the middle only on an Android phone", () => {
  expect(lShapeBottomFor("android", "compact")).toBe("underTheMiddle");
  expect(lShapeBottomFor("android", "medium")).toBe("acrossTheWidth");
  expect(lShapeBottomFor("ios", "compact")).toBe("acrossTheWidth");
  expect(lShapeBottomFor("windows", "expanded")).toBe("acrossTheWidth");
});

test("leaves only the controls with zones off", () => {
  expect(tapZonesFor("off", LEFT_TO_RIGHT, "underTheMiddle")).toEqual([
    { kind: "controls" },
  ]);
});
