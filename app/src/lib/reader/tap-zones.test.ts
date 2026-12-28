import { expect, test } from "vitest";

import { RIGHT_HAND_ZONES, swapTapZone } from "./tap-zone-mapping.ts";
import { lShapeBottomFor, type TapZone, tapZonesFor } from "./tap-zones.ts";

const LEFT_TO_RIGHT = { left: "previous", right: "next" } as const;
const RIGHT_TO_LEFT = { left: "next", right: "previous" } as const;

function placeOf(zone: TapZone | undefined): string {
  return zone?.kind === "turn" ? zone.place : "";
}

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
  ).map(placeOf);

  expect(top).toContain("col-span-3");
  expect(left).toContain("row-span-2");
  expect(right).toContain("row-span-2");
  expect(bottom).not.toContain("col-span-3");
});

test("stretches the bottom zone across the width when it says so", () => {
  const zones = tapZonesFor("lShape", LEFT_TO_RIGHT, "acrossTheWidth");

  expect(placeOf(zones.at(-1))).toContain("col-span-3");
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

test.each([
  ["leftHand", ["next", "controls", "previous"]],
  ["rightHand", ["previous", "controls", "next"]],
] as const)(
  "keeps the %s preset in physical order in either reading direction",
  (preset, actions) => {
    for (const sides of [LEFT_TO_RIGHT, RIGHT_TO_LEFT]) {
      expect(
        tapZonesFor(preset, sides, "acrossTheWidth").map((zone) =>
          zone.kind === "turn" ? zone.turn : zone.kind,
        ),
      ).toEqual(actions);
    }
  },
);

test("swaps the two affected actions, leaving the third in place", () => {
  const swapped = swapTapZone(RIGHT_HAND_ZONES, "left", "controls");

  expect(swapped).toEqual({
    left: "controls",
    middle: "previous",
    right: "next",
  });
  expect(swapTapZone(swapped, "left", "controls")).toBe(swapped);
  expect(swapTapZone(swapped, "middle", "controls")).toEqual(RIGHT_HAND_ZONES);
});
