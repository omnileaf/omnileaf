import { expect, test } from "vitest";

import { labelKey } from "./label-key.ts";

test("joins spellings that differ by width, case or runs of space", () => {
  expect(labelKey(" Ｓｅａ \t Shore ")).toBe(labelKey("sea shore"));
});

test("folds letters whose lowercase alone keeps them apart", () => {
  expect(labelKey("Straße")).toBe(labelKey("STRASSE"));
  expect(labelKey("STRAẞE")).toBe(labelKey("strasse"));
  expect(labelKey("λόγοσ")).toBe(labelKey("ΛΌΓΟΣ"));
});

test("keeps the dotless i apart from the dotted one", () => {
  expect(labelKey("sınıf")).not.toBe(labelKey("sinif"));
});
