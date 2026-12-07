import { expect, test } from "vitest";

import {
  changedWording,
  fileValuesWording,
  personLabel,
  removeFromRoleLabel,
  removePersonLabel,
} from "./detail-wording.ts";

test("names a person by what they did", () => {
  const story = { name: "Author A", role: "story" } as const;

  expect([personLabel(story), removePersonLabel(story)]).toEqual([
    "Story · Author A",
    "Remove Story · Author A",
  ]);
});

test("says which role a person is removed from", () => {
  const roles = ["story", "art", "storyAndArt", null] as const;

  const removed = roles.map((role) =>
    removeFromRoleLabel({ name: "Author C", role }),
  );

  expect(removed).toEqual([
    "Remove Author C as story",
    "Remove Author C as art",
    "Remove Author C as story and art",
    "Remove Author C",
  ]);
});

test("names a person the files give no role by name alone", () => {
  const unsaid = { name: "Author B", role: null };

  expect([personLabel(unsaid), removePersonLabel(unsaid)]).toEqual([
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
