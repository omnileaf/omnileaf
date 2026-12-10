import { expect, test } from "vitest";

import type { CreditRole, SeriesPerson } from "#lib/ipc/bindings.ts";

import {
  changedWording,
  fileValuesWording,
  personLabel,
  removeFromRoleLabel,
  removePersonLabel,
} from "./detail-wording.ts";

test("names a person by what they did", () => {
  const story: SeriesPerson = { name: "Author A", roles: ["writer"] };

  expect([personLabel(story), removePersonLabel(story)]).toEqual([
    "Story · Author A",
    "Remove Story · Author A",
  ]);
});

test("says which role a person is removed from", () => {
  const roles: CreditRole[][] = [
    ["writer"],
    ["penciller"],
    ["writer", "penciller"],
    [],
  ];

  const removed = roles.map((credited) =>
    removeFromRoleLabel({ name: "Author C", roles: credited }),
  );

  expect(removed).toEqual([
    "Remove Author C as story",
    "Remove Author C as art",
    "Remove Author C as story and art",
    "Remove Author C",
  ]);
});

test("names a person the files give no role by name alone", () => {
  const unsaid = { name: "Author B", roles: [] };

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
