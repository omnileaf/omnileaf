import { afterEach, expect, test } from "vitest";

import { getLocale, overwriteGetLocale } from "#lib/paraglide/runtime.js";

import { joinedList } from "./joined-list";

const appLocale = getLocale;

afterEach(() => {
  overwriteGetLocale(appLocale);
});

test.each(["en", "en-XA"] as const)(
  "joins the last of three in %s with and, and no comma before it",
  (locale) => {
    overwriteGetLocale(() => locale);

    expect(joinedList(["Unread", "Japanese", "Quick reads"])).toBe(
      "Unread, Japanese and Quick reads",
    );
  },
);

test("joins two with and alone", () => {
  overwriteGetLocale(() => "en");

  expect(joinedList(["Unread", "Japanese"])).toBe("Unread and Japanese");
});

test("leaves one as it is", () => {
  overwriteGetLocale(() => "en");

  expect(joinedList(["Unread"])).toBe("Unread");
});
