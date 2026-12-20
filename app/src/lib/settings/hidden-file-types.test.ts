import { afterEach, expect, test } from "vitest";

import { getLocale, overwriteGetLocale } from "#lib/paraglide/runtime.js";

import { hiddenTypesSummary } from "./hidden-file-types";

const appLocale = getLocale;

afterEach(() => {
  overwriteGetLocale(appLocale);
});

test("names two hidden types as the problem screen does, joined with and", () => {
  overwriteGetLocale(() => "en");

  expect(hiddenTypesSummary(["cbr", "rar"])).toBe("CBR and RAR");
});

test("names one hidden type alone", () => {
  overwriteGetLocale(() => "en");

  expect(hiddenTypesSummary(["cbr"])).toBe("CBR");
});

test("says nothing while no type is hidden", () => {
  expect(hiddenTypesSummary([])).toBeUndefined();
});
