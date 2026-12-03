import { afterEach, expect, test } from "vitest";

import { getLocale, overwriteGetLocale } from "#lib/paraglide/runtime.js";

import { unitList } from "./unit-list";

const appLocale = getLocale;

afterEach(() => {
  overwriteGetLocale(appLocale);
});

test.each(["en", "en-XA"] as const)(
  "lists units in %s with commas alone",
  (locale) => {
    overwriteGetLocale(() => locale);

    expect(unitList().format(["Japanese", "Sea", "Quick reads"])).toBe(
      "Japanese, Sea, Quick reads",
    );
  },
);

test("parts the list into its names and the commas between them", () => {
  overwriteGetLocale(() => "en");

  expect(
    unitList()
      .formatToParts(["Author A", "Author B"])
      .map(({ type }) => type),
  ).toEqual(["element", "literal", "element"]);
});
