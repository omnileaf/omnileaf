import { expect, test } from "vitest";

import type { SeriesPerson } from "#lib/ipc/bindings.ts";

import { personChips, withoutChip, withPersonAdded } from "./person-chips.ts";

const BOTH: SeriesPerson = { name: "Author A", roles: ["penciller", "writer"] };
const INKS_AND_COLOURS: SeriesPerson = {
  name: "Author K",
  roles: ["inker", "colourist"],
};
const UNSAID: SeriesPerson = { name: "Author N", roles: [] };

test("gives each person a chip per role, in the edit list's role order", () => {
  expect(personChips([BOTH, UNSAID, INKS_AND_COLOURS])).toEqual([
    { at: 0, name: "Author A", word: "story" },
    { at: 0, name: "Author A", word: "art" },
    { at: 1, name: "Author N", word: null },
    { at: 2, name: "Author K", word: "art" },
    { at: 2, name: "Author K", word: "colours" },
  ]);
});

test("gives a penciller who also inks one Art chip", () => {
  expect(
    personChips([{ name: "Author C", roles: ["penciller", "inker"] }]),
  ).toEqual([{ at: 0, name: "Author C", word: "art" }]);
});

test("removes only the chip's role and keeps the person under the rest", () => {
  expect(
    withoutChip([BOTH, INKS_AND_COLOURS], {
      at: 1,
      name: "Author K",
      word: "art",
    }),
  ).toEqual([BOTH, { name: "Author K", roles: ["colourist"] }]);
});

test("removes every stored role a word stands for", () => {
  expect(
    withoutChip(
      [{ name: "Author C", roles: ["penciller", "inker", "letterer"] }],
      { at: 0, name: "Author C", word: "art" },
    ),
  ).toEqual([{ name: "Author C", roles: ["letterer"] }]);
});

test("removes a person whose last role goes", () => {
  expect(
    withoutChip([UNSAID, { name: "Author H", roles: ["writer"] }], {
      at: 1,
      name: "Author H",
      word: "story",
    }),
  ).toEqual([UNSAID]);
});

test("removes a person the files give no role", () => {
  expect(
    withoutChip([UNSAID, BOTH], { at: 0, name: "Author N", word: null }),
  ).toEqual([BOTH]);
});

test.each([
  ["story", "writer"],
  ["art", "penciller"],
  ["colours", "colourist"],
  ["letters", "letterer"],
  ["cover", "coverArtist"],
  ["editing", "editor"],
  ["translation", "translator"],
] as const)("stores a person added for %s as a %s", (word, role) => {
  expect(withPersonAdded([BOTH], "Author K", word)).toEqual([
    BOTH,
    { name: "Author K", roles: [role] },
  ]);
});

test("adds another role to a person already listed, not a second person", () => {
  expect(withPersonAdded([BOTH, UNSAID], "Author N", "letters")).toEqual([
    BOTH,
    { name: "Author N", roles: ["letterer"] },
  ]);
});

test("matches a listed person by their name without its outer spaces", () => {
  expect(withPersonAdded([BOTH], " Author A ", "editing")).toEqual([
    { name: "Author A", roles: ["penciller", "writer", "editor"] },
  ]);
});

test("changes nothing for a person already listed in that role", () => {
  const people = [INKS_AND_COLOURS];

  expect(withPersonAdded(people, "Author K", "art")).toBe(people);
});

test("changes nothing for a name of only spaces", () => {
  const people = [BOTH];

  expect(withPersonAdded(people, "  ", "story")).toBe(people);
});

test("reads tabs and line breaks in a typed name as spaces, as saving does", () => {
  expect([
    withPersonAdded([BOTH], "Author\tA", "editing"),
    withPersonAdded([], " Author\r\nZ ", "story"),
  ]).toEqual([
    [{ name: "Author A", roles: ["penciller", "writer", "editor"] }],
    [{ name: "Author  Z", roles: ["writer"] }],
  ]);
});
