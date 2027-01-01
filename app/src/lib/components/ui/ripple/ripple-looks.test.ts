import { expect, test } from "vitest";

import { coverTileLook } from "#lib/library/cover-tile.ts";
import { listRowLook } from "#lib/library/list-row-look.ts";
import { tabBarLook } from "#lib/navigation/tab-bar.ts";
import { TINTED } from "#lib/settings/setting-row-look.ts";

import {
  BUTTON_LOOKS,
  buttonClasses,
  variantClasses,
} from "../button/looks.ts";
import { ITEM_LOOKS } from "../item/looks.ts";
import { menuLook } from "../menu-look.ts";
import {
  RIPPLE,
  RIPPLE_IN_PART,
  RIPPLE_IN_SHAPE,
  RIPPLE_OVER,
} from "./press-ripple.ts";

const PRESSED_AT_ONCE = "android:max-medium:active:transition-none";

function classesOf(look: string): string[] {
  return look.split(/\s+/);
}

test.each([
  ["an Android button", variantClasses("primary", "regular", false, "android")],
  [
    "an Android icon button",
    variantClasses("plain", "regular", true, "android"),
  ],
  [
    "an Android phone's top bar control",
    buttonClasses("header-control", "android", { width: "compact" }),
  ],
  ["a list row", ITEM_LOOKS.row],
  ["a settings entry", ITEM_LOOKS["settings-section"]],
  ["an About row", ITEM_LOOKS["about-phone"]],
  ["a History row", ITEM_LOOKS["history-phone"]],
  ["an Android menu item", menuLook("android").item],
  ["an Android phone's library row", listRowLook("android", "compact").link],
  ["a settings row", TINTED],
])("ripples %s", (_, look) => {
  expect(classesOf(look)).toContain(RIPPLE);
});

test.each([
  ["a list row", ITEM_LOOKS.row],
  ["a settings entry", ITEM_LOOKS["settings-section"]],
  ["an About row", ITEM_LOOKS["about-phone"]],
  ["a History row", ITEM_LOOKS["history-phone"]],
  ["an Android phone's library row", listRowLook("android", "compact").link],
])("shows %s's pressed fill at once on an Android phone", (_, look) => {
  expect(classesOf(look)).toContain(PRESSED_AT_ONCE);
});

test("leaves a row that cannot be pressed still", () => {
  expect(classesOf(ITEM_LOOKS["row-static"])).not.toContain(RIPPLE);
});

test("draws a chosen menu item's pressed layer as a tint the ripple can sit on", () => {
  expect(menuLook("android").chosenItem).toContain(
    "data-highlighted:tint-native-row-pressed",
  );
  expect(menuLook("android").chosenItem).not.toContain("bg-linear");
});

test.each([
  ["a row's More button", BUTTON_LOOKS["row-action"]],
  ["a notice's close button", BUTTON_LOOKS.dismiss],
])("ripples %s within its smaller pressed shape, shown at once", (_, look) => {
  expect(classesOf(look)).toContain(RIPPLE_IN_SHAPE);
  expect(classesOf(look)).not.toContain(RIPPLE);
  expect(classesOf(look)).toContain(
    "android:max-medium:active:before:transition-none",
  );
});

test("ripples an Android library cover on its pressed layer, shown at once", () => {
  const tile = classesOf(coverTileLook("android").link);

  expect(tile).toContain(RIPPLE_OVER);
  expect(tile).toContain("max-medium:active:after:transition-none");
  expect(tile).toContain(
    "max-medium:not-data-press-ended:active:after:bg-native-row-pressed",
  );
});

test("ripples an Android tab inside its pill", () => {
  expect(classesOf(tabBarLook("android").tab)).toContain(RIPPLE_IN_PART);
});

test.each(["ios", "linux", "macos", "windows"] as const)(
  "leaves %s's covers and tabs without a ripple",
  (platform) => {
    expect([
      ...classesOf(coverTileLook(platform).link),
      ...classesOf(tabBarLook(platform).tab),
    ]).not.toEqual(expect.arrayContaining([expect.stringMatching(/^ripple/)]));
  },
);
