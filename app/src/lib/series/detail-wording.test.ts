import { expect, test } from "vitest";

import {
  changedWording,
  chipLabel,
  fileValuesWording,
  removeChipLabel,
  removeFromRoleLabel,
} from "./detail-wording.ts";

test("names a chip by its role, then the person", () => {
  const chip = { at: 0, name: "Author D", word: "colours" } as const;

  expect([chipLabel(chip), removeChipLabel(chip)]).toEqual([
    "Colours · Author D",
    "Remove Colours · Author D",
  ]);
});

test("says which role a person is removed from", () => {
  const words = [
    "story",
    "art",
    "colours",
    "letters",
    "cover",
    "editing",
    "translation",
    null,
  ] as const;

  const removed = words.map((word) =>
    removeFromRoleLabel({ at: 0, name: "Author C", word }),
  );

  expect(removed).toEqual([
    "Remove Author C as story",
    "Remove Author C as art",
    "Remove Author C as colours",
    "Remove Author C as letters",
    "Remove Author C as cover",
    "Remove Author C as editing",
    "Remove Author C as translation",
    "Remove Author C",
  ]);
});

test("names a person the files give no role by name alone", () => {
  const unsaid = { at: 0, name: "Author B", word: null };

  expect([chipLabel(unsaid), removeChipLabel(unsaid)]).toEqual([
    "Author B",
    "Remove Author B",
  ]);
});

test("lists the file's values one after another", () => {
  expect(fileValuesWording(["Seinen", "Sea"])).toBe(
    "From the file: Seinen, Sea",
  );
});

test("says what changed in one line", () => {
  expect([
    changedWording(["title"]),
    changedWording(["title", "tags"]),
    changedWording(["people", "summary", "adultMark"]),
  ]).toEqual([
    "Title changed",
    "Title and tags changed",
    "People, summary and the 18+ mark changed",
  ]);
});
