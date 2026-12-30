import { expect, test } from "vitest";

import { cn } from "#lib/components/cn.ts";

import { categoryTabsLook } from "./category-tabs-look.ts";

const LOOKS = [
  categoryTabsLook("android", "compact"),
  categoryTabsLook("ios", "compact"),
  categoryTabsLook("android", "expanded"),
  categoryTabsLook("linux", "compact"),
  categoryTabsLook("ios", "medium"),
];

test("keeps every class of every look through the class merge", () => {
  const classes = LOOKS.flatMap(({ sheet, ...tabs }) => [
    ...Object.values(tabs).filter((value) => typeof value === "string"),
    sheet.header,
    sheet.title,
    sheet.list,
    sheet.option,
    sheet.foot,
  ]);

  expect(classes.map((value) => cn(value))).toEqual(classes);
});

test("gives only Android's tabs no badge beside the sheet's title and Material icons", () => {
  expect(
    LOOKS.map(({ usesMaterialIcons, sheet }) => [
      usesMaterialIcons,
      sheet.hasBadge,
    ]),
  ).toEqual([
    [true, false],
    [false, true],
    [true, false],
    [false, true],
    [false, true],
  ]);
});

test("draws an iPad's tabs as the iPhone's capsules, with a round chevron for the rest", () => {
  const iphone = categoryTabsLook("ios", "compact");

  for (const width of ["medium", "expanded"] as const) {
    const ipad = categoryTabsLook("ios", width);
    expect([ipad.tab, ipad.chosenTab, ipad.otherTab]).toEqual([
      iphone.tab,
      iphone.chosenTab,
      iphone.otherTab,
    ]);
    expect(ipad.hasRoundMore).toBe(true);
    expect(categoryTabsLook("android", width).hasRoundMore).toBe(false);
  }
});
